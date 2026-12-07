// Package store wraps the two pieces of state the app keeps: one DynamoDB table and one S3 bucket.
package store

import (
	"context"
	"errors"
	"time"
)

var (
	// ErrConflict means a conditional write failed: the record already exists, or changed since it was read.
	ErrConflict = errors.New("store: conditional write failed")
)

// Cond is an optional condition on a Put.
type Cond struct {
	New   bool   // only write if no record with this key exists
	Field string // only write if Field currently equals Value
	Value string
}

// QueryOpts narrows a Query on one partition.
type QueryOpts struct {
	Index  string // "" = main table (pk/sk), "gsi1" = gsi1pk/gsi1sk
	Desc   bool
	Limit  int    // 0 = everything
	Before string // only sort keys strictly below this
	Prefix string // only sort keys starting with this
}

// Table is the single-table DynamoDB design: every record has pk and sk; events also gsi1pk/gsi1sk.
type Table interface {
	Get(ctx context.Context, pk, sk string, out any) (bool, error)
	Put(ctx context.Context, item any, c Cond) error
	Delete(ctx context.Context, pk, sk string) error
	Query(ctx context.Context, pk string, o QueryOpts, out any) error
	Incr(ctx context.Context, pk, sk string) (int, error)
	SetCounter(ctx context.Context, pk, sk string, n int) error
}

type Object struct {
	Key      string    `json:"key"`
	Size     int64     `json:"size"`
	Modified time.Time `json:"modified"`
}

// Blobs is the S3 bucket holding photos, thumbnails, backups and exports.
type Blobs interface {
	PresignPut(ctx context.Context, key, contentType string) (string, error)
	PresignGet(ctx context.Context, key, downloadName string) (string, error)
	Put(ctx context.Context, key string, body []byte, contentType string) error
	Get(ctx context.Context, key string) ([]byte, error)
	Exists(ctx context.Context, key string) (bool, error)
	Delete(ctx context.Context, key string) error
	List(ctx context.Context, prefix string) ([]Object, error)
}
