package main

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"

	"inventory/internal/inv"
	"inventory/internal/store"
)

func TestSeed(t *testing.T) {
	ctx := context.Background()
	src := t.TempDir()
	// a local store with one item, a photo, a counter and a history entry
	local, _ := store.NewMemTable(filepath.Join(src, "table.json"))
	lsvc := &inv.Service{T: local, B: &store.DirBlobs{Dir: filepath.Join(src, "bucket")}, Zone: time.UTC, StaleDays: 365}
	two := 2
	it, err := lsvc.CreateItem(ctx, inv.ItemInput{Tier: "bulk", Name: "XLR cable", Quantity: &two, CheckedNow: true}, "admin")
	if err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(src, "bucket", "photos"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(src, "bucket", "photos", "B-001_x.jpg"), []byte("jpg"), 0o644); err != nil {
		t.Fatal(err)
	}

	dst, _ := store.NewMemTable("")
	blobs := &store.DirBlobs{Dir: t.TempDir()}
	svc := &inv.Service{T: dst, B: blobs, Zone: time.UTC, StaleDays: 365}
	if err := seed(ctx, svc, src, "someone@example.com"); err != nil {
		t.Fatal(err)
	}
	got, err := svc.Item(ctx, it.Code)
	if err != nil || got.Quantity == nil || *got.Quantity != 2 || got.CheckedBy != "someone@example.com" {
		t.Fatalf("seeded item: %+v %v", got, err)
	}
	h, _ := svc.History(ctx, it.Code)
	if len(h) != 1 || h[0].Actor != "someone@example.com" {
		t.Fatalf("history: %+v", h)
	}
	if ok, _ := blobs.Exists(ctx, "photos/B-001_x.jpg"); !ok {
		t.Fatal("photo not copied")
	}
	next, err := svc.CreateItem(ctx, inv.ItemInput{Tier: "bulk", Name: "Next"}, "x")
	if err != nil || next.Code != "B-002" {
		t.Fatalf("counter not carried over: %v %v", next, err)
	}
	if err := seed(ctx, svc, src, ""); err == nil {
		t.Fatal("seeded a table that already had items")
	}
}
