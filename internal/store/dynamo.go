package store

import (
	"context"
	"errors"
	"strconv"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/feature/dynamodb/attributevalue"
	"github.com/aws/aws-sdk-go-v2/service/dynamodb"
	"github.com/aws/aws-sdk-go-v2/service/dynamodb/types"
)

type Dynamo struct {
	C    *dynamodb.Client
	Name string
}

func s(v string) types.AttributeValue { return &types.AttributeValueMemberS{Value: v} }

func key(pk, sk string) map[string]types.AttributeValue {
	return map[string]types.AttributeValue{"pk": s(pk), "sk": s(sk)}
}

func (d *Dynamo) Get(ctx context.Context, pk, sk string, out any) (bool, error) {
	r, err := d.C.GetItem(ctx, &dynamodb.GetItemInput{TableName: &d.Name, Key: key(pk, sk), ConsistentRead: aws.Bool(true)})
	if err != nil {
		return false, err
	}
	if r.Item == nil {
		return false, nil
	}
	return true, attributevalue.UnmarshalMap(r.Item, out)
}

func (d *Dynamo) Put(ctx context.Context, item any, c Cond) error {
	av, err := attributevalue.MarshalMap(item)
	if err != nil {
		return err
	}
	in := &dynamodb.PutItemInput{TableName: &d.Name, Item: av}
	switch {
	case c.New:
		in.ConditionExpression = aws.String("attribute_not_exists(pk)")
	case c.Field != "":
		in.ConditionExpression = aws.String("#f = :v")
		in.ExpressionAttributeNames = map[string]string{"#f": c.Field}
		in.ExpressionAttributeValues = map[string]types.AttributeValue{":v": s(c.Value)}
	}
	_, err = d.C.PutItem(ctx, in)
	var cf *types.ConditionalCheckFailedException
	if errors.As(err, &cf) {
		return ErrConflict
	}
	return err
}

func (d *Dynamo) Delete(ctx context.Context, pk, sk string) error {
	_, err := d.C.DeleteItem(ctx, &dynamodb.DeleteItemInput{TableName: &d.Name, Key: key(pk, sk)})
	return err
}

func (d *Dynamo) Query(ctx context.Context, pk string, o QueryOpts, out any) error {
	kn, sn := "pk", "sk"
	if o.Index != "" {
		kn, sn = "gsi1pk", "gsi1sk"
	}
	cond := "#k = :k"
	names := map[string]string{"#k": kn}
	vals := map[string]types.AttributeValue{":k": s(pk)}
	if o.Before != "" {
		cond += " AND #s < :b"
		names["#s"], vals[":b"] = sn, s(o.Before)
	} else if o.Prefix != "" {
		cond += " AND begins_with(#s, :p)"
		names["#s"], vals[":p"] = sn, s(o.Prefix)
	}
	in := &dynamodb.QueryInput{
		TableName: &d.Name, KeyConditionExpression: &cond,
		ExpressionAttributeNames: names, ExpressionAttributeValues: vals,
		ScanIndexForward: aws.Bool(!o.Desc),
	}
	if o.Index != "" {
		in.IndexName = aws.String(o.Index)
	} else {
		in.ConsistentRead = aws.Bool(true)
	}
	var all []map[string]types.AttributeValue
	for {
		if o.Limit > 0 {
			in.Limit = aws.Int32(int32(o.Limit - len(all)))
		}
		r, err := d.C.Query(ctx, in)
		if err != nil {
			return err
		}
		all = append(all, r.Items...)
		if r.LastEvaluatedKey == nil || (o.Limit > 0 && len(all) >= o.Limit) {
			break
		}
		in.ExclusiveStartKey = r.LastEvaluatedKey
	}
	return attributevalue.UnmarshalListOfMaps(all, out)
}

func (d *Dynamo) Incr(ctx context.Context, pk, sk string) (int, error) {
	r, err := d.C.UpdateItem(ctx, &dynamodb.UpdateItemInput{
		TableName: &d.Name, Key: key(pk, sk),
		UpdateExpression:          aws.String("ADD n :one"),
		ExpressionAttributeValues: map[string]types.AttributeValue{":one": &types.AttributeValueMemberN{Value: "1"}},
		ReturnValues:              types.ReturnValueUpdatedNew,
	})
	if err != nil {
		return 0, err
	}
	n, ok := r.Attributes["n"].(*types.AttributeValueMemberN)
	if !ok {
		return 0, errors.New("counter without value")
	}
	return strconv.Atoi(n.Value)
}

func (d *Dynamo) SetCounter(ctx context.Context, pk, sk string, n int) error {
	_, err := d.C.PutItem(ctx, &dynamodb.PutItemInput{TableName: &d.Name, Item: map[string]types.AttributeValue{
		"pk": s(pk), "sk": s(sk), "n": &types.AttributeValueMemberN{Value: strconv.Itoa(n)}}})
	return err
}
