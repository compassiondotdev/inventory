package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io/fs"
	"mime"
	"os"
	"path/filepath"
	"strings"

	"inventory/internal/inv"
	"inventory/internal/store"
)

// seed copies the local dev data (./.dev: table.json and the bucket folder) into the AWS table and bucket
// as they are: same codes, counters, history and photos. It refuses to write into a table that already
// has items, so it can't mix two inventories. With actor set, every "who did this" field becomes actor.
func seed(ctx context.Context, svc *inv.Service, dir, actor string) error {
	items, err := svc.Items(ctx)
	if err != nil {
		return err
	}
	if len(items) > 0 {
		return fmt.Errorf("the table already has %d items; seed only fills an empty one", len(items))
	}
	b, err := os.ReadFile(filepath.Join(dir, "table.json"))
	if err != nil {
		return err
	}
	var rows map[string]map[string]any
	if err := json.Unmarshal(b, &rows); err != nil {
		return err
	}

	// photos first, so no record ever points at a missing file
	root := filepath.Join(dir, "bucket")
	files := 0
	err = filepath.WalkDir(root, func(p string, e fs.DirEntry, err error) error {
		if err != nil || e.IsDir() {
			return err
		}
		key := filepath.ToSlash(strings.TrimPrefix(p, root+string(filepath.Separator)))
		if !strings.HasPrefix(key, "photos/") && !strings.HasPrefix(key, "thumbs/") {
			return nil // local backups and exports stay local
		}
		body, err := os.ReadFile(p)
		if err != nil {
			return err
		}
		ct := mime.TypeByExtension(strings.ToLower(filepath.Ext(p)))
		if ct == "" {
			ct = "application/octet-stream"
		}
		if err := svc.B.Put(ctx, key, body, ct); err != nil {
			return fmt.Errorf("%s: %w", key, err)
		}
		files++
		if files%25 == 0 {
			fmt.Printf("  %d files uploaded\n", files)
		}
		return nil
	})
	if err != nil {
		return err
	}

	n := map[string]int{}
	for _, r := range rows {
		if actor != "" {
			reattribute(r, actor)
		}
		if err := svc.T.Put(ctx, r, store.Cond{}); err != nil {
			return fmt.Errorf("%v/%v: %w", r["pk"], r["sk"], err)
		}
		n[fmt.Sprint(r["pk"])]++
	}
	fmt.Printf("Seeded %d files and %d records: %d items, %d locations, %d history entries, %d loans, %d counts, %d counters\n",
		files, len(rows), n["ITEM"], n["LOC"], n["EVENT"], n["LOAN"], n["AUDIT"], n["META"])
	return nil
}

// reattribute replaces every person field on a record (and its photos) with actor.
func reattribute(r map[string]any, actor string) {
	for _, f := range []string{"actor", "checkedBy", "returnedBy", "addedBy"} {
		if v, ok := r[f].(string); ok && v != "" {
			r[f] = actor
		}
	}
	if ps, ok := r["photos"].([]any); ok {
		for _, p := range ps {
			if m, ok := p.(map[string]any); ok {
				reattribute(m, actor)
			}
		}
	}
}
