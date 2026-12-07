package store

import (
	"bytes"
	"context"
	"errors"
	"io"
	"strings"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/aws/aws-sdk-go-v2/service/s3/types"
)

// Photo links handed to the browser stay valid this long; the frontend reloads its data well before that.
const getTTL = 6 * time.Hour

type S3 struct {
	C      *s3.Client
	P      *s3.PresignClient
	Bucket string
}

func NewS3(c *s3.Client, bucket string) *S3 {
	return &S3{C: c, P: s3.NewPresignClient(c), Bucket: bucket}
}

func (b *S3) PresignPut(ctx context.Context, key, contentType string) (string, error) {
	r, err := b.P.PresignPutObject(ctx, &s3.PutObjectInput{Bucket: &b.Bucket, Key: &key, ContentType: &contentType},
		s3.WithPresignExpires(30*time.Minute))
	if err != nil {
		return "", err
	}
	return r.URL, nil
}

func (b *S3) PresignGet(ctx context.Context, key, downloadName string) (string, error) {
	in := &s3.GetObjectInput{Bucket: &b.Bucket, Key: &key}
	if downloadName != "" {
		in.ResponseContentDisposition = aws.String(`attachment; filename="` + strings.ReplaceAll(downloadName, `"`, "") + `"`)
	}
	r, err := b.P.PresignGetObject(ctx, in, s3.WithPresignExpires(getTTL))
	if err != nil {
		return "", err
	}
	return r.URL, nil
}

func (b *S3) Put(ctx context.Context, key string, body []byte, contentType string) error {
	_, err := b.C.PutObject(ctx, &s3.PutObjectInput{Bucket: &b.Bucket, Key: &key, Body: bytes.NewReader(body),
		ContentType: &contentType})
	return err
}

func (b *S3) Get(ctx context.Context, key string) ([]byte, error) {
	r, err := b.C.GetObject(ctx, &s3.GetObjectInput{Bucket: &b.Bucket, Key: &key})
	if err != nil {
		return nil, err
	}
	defer r.Body.Close()
	return io.ReadAll(r.Body)
}

func (b *S3) Exists(ctx context.Context, key string) (bool, error) {
	_, err := b.C.HeadObject(ctx, &s3.HeadObjectInput{Bucket: &b.Bucket, Key: &key})
	if err == nil {
		return true, nil
	}
	var nf *types.NotFound
	if errors.As(err, &nf) {
		return false, nil
	}
	return false, err
}

func (b *S3) Delete(ctx context.Context, key string) error {
	_, err := b.C.DeleteObject(ctx, &s3.DeleteObjectInput{Bucket: &b.Bucket, Key: &key})
	return err
}

func (b *S3) List(ctx context.Context, prefix string) ([]Object, error) {
	var out []Object
	p := s3.NewListObjectsV2Paginator(b.C, &s3.ListObjectsV2Input{Bucket: &b.Bucket, Prefix: &prefix})
	for p.HasMorePages() {
		page, err := p.NextPage(ctx)
		if err != nil {
			return nil, err
		}
		for _, o := range page.Contents {
			out = append(out, Object{Key: aws.ToString(o.Key), Size: aws.ToInt64(o.Size), Modified: aws.ToTime(o.LastModified)})
		}
	}
	return out, nil
}
