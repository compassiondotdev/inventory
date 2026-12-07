package store

// Local stand-ins for DynamoDB and S3, used only by `inventory dev` to try the app on this computer
// without touching AWS. Data lives in one JSON file and a folder of files.

import (
	"context"
	"encoding/json"
	"io/fs"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"

	"github.com/aws/aws-sdk-go-v2/feature/dynamodb/attributevalue"
	"github.com/aws/aws-sdk-go-v2/service/dynamodb/types"
)

type MemTable struct {
	mu   sync.Mutex
	rows map[string]map[string]any
	path string
}

func NewMemTable(path string) (*MemTable, error) {
	m := &MemTable{rows: map[string]map[string]any{}, path: path}
	if b, err := os.ReadFile(path); err == nil {
		if err := json.Unmarshal(b, &m.rows); err != nil {
			return nil, err
		}
	}
	return m, nil
}

func (m *MemTable) save() error {
	if m.path == "" {
		return nil
	}
	b, err := json.Marshal(m.rows)
	if err != nil {
		return err
	}
	return os.WriteFile(m.path, b, 0o644)
}

func toRow(item any) (map[string]any, error) {
	av, err := attributevalue.MarshalMap(item)
	if err != nil {
		return nil, err
	}
	var r map[string]any
	return r, attributevalue.UnmarshalMap(av, &r)
}

func rowAV(r map[string]any) (map[string]types.AttributeValue, error) {
	return attributevalue.MarshalMap(r)
}

func str(r map[string]any, k string) string { v, _ := r[k].(string); return v }

func (m *MemTable) Get(_ context.Context, pk, sk string, out any) (bool, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	r, ok := m.rows[pk+"\x00"+sk]
	if !ok {
		return false, nil
	}
	av, err := rowAV(r)
	if err != nil {
		return false, err
	}
	return true, attributevalue.UnmarshalMap(av, out)
}

func (m *MemTable) Put(_ context.Context, item any, c Cond) error {
	r, err := toRow(item)
	if err != nil {
		return err
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	k := str(r, "pk") + "\x00" + str(r, "sk")
	old, exists := m.rows[k]
	if c.New && exists {
		return ErrConflict
	}
	if c.Field != "" && (!exists || str(old, c.Field) != c.Value) {
		return ErrConflict
	}
	m.rows[k] = r
	return m.save()
}

func (m *MemTable) Delete(_ context.Context, pk, sk string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	delete(m.rows, pk+"\x00"+sk)
	return m.save()
}

func (m *MemTable) Query(_ context.Context, pk string, o QueryOpts, out any) error {
	kn, sn := "pk", "sk"
	if o.Index != "" {
		kn, sn = "gsi1pk", "gsi1sk"
	}
	m.mu.Lock()
	var hits []map[string]any
	for _, r := range m.rows {
		if str(r, kn) != pk {
			continue
		}
		sk := str(r, sn)
		if o.Before != "" && sk >= o.Before {
			continue
		}
		if o.Before == "" && o.Prefix != "" && !strings.HasPrefix(sk, o.Prefix) {
			continue
		}
		hits = append(hits, r)
	}
	m.mu.Unlock()
	sort.Slice(hits, func(i, j int) bool {
		if o.Desc {
			return str(hits[i], sn) > str(hits[j], sn)
		}
		return str(hits[i], sn) < str(hits[j], sn)
	})
	if o.Limit > 0 && len(hits) > o.Limit {
		hits = hits[:o.Limit]
	}
	avs := make([]map[string]types.AttributeValue, 0, len(hits))
	for _, r := range hits {
		av, err := rowAV(r)
		if err != nil {
			return err
		}
		avs = append(avs, av)
	}
	return attributevalue.UnmarshalListOfMaps(avs, out)
}

func (m *MemTable) Incr(_ context.Context, pk, sk string) (int, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	k := pk + "\x00" + sk
	r := m.rows[k]
	if r == nil {
		r = map[string]any{"pk": pk, "sk": sk, "n": float64(0)}
	}
	n, _ := r["n"].(float64)
	r["n"] = n + 1
	m.rows[k] = r
	return int(n + 1), m.save()
}

func (m *MemTable) SetCounter(_ context.Context, pk, sk string, n int) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.rows[pk+"\x00"+sk] = map[string]any{"pk": pk, "sk": sk, "n": float64(n)}
	return m.save()
}

// DirBlobs keeps "S3 objects" as files; the dev server serves BaseURL/_dev/blob/<key> for GET and PUT.
type DirBlobs struct {
	Dir     string
	BaseURL string
}

func (b *DirBlobs) file(key string) string { return filepath.Join(b.Dir, filepath.FromSlash(key)) }

func (b *DirBlobs) PresignPut(_ context.Context, key, _ string) (string, error) {
	return b.BaseURL + "/_dev/blob/" + key, nil
}

func (b *DirBlobs) PresignGet(_ context.Context, key, name string) (string, error) {
	u := b.BaseURL + "/_dev/blob/" + key
	if name != "" {
		u += "?dl=" + url.QueryEscape(name)
	}
	return u, nil
}

func (b *DirBlobs) Put(_ context.Context, key string, body []byte, _ string) error {
	f := b.file(key)
	if err := os.MkdirAll(filepath.Dir(f), 0o755); err != nil {
		return err
	}
	return os.WriteFile(f, body, 0o644)
}

func (b *DirBlobs) Get(_ context.Context, key string) ([]byte, error) {
	return os.ReadFile(b.file(key))
}

func (b *DirBlobs) Exists(_ context.Context, key string) (bool, error) {
	_, err := os.Stat(b.file(key))
	if os.IsNotExist(err) {
		return false, nil
	}
	return err == nil, err
}

func (b *DirBlobs) Delete(_ context.Context, key string) error {
	err := os.Remove(b.file(key))
	if os.IsNotExist(err) {
		return nil
	}
	return err
}

func (b *DirBlobs) List(_ context.Context, prefix string) ([]Object, error) {
	var out []Object
	err := filepath.WalkDir(b.Dir, func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		rel, _ := filepath.Rel(b.Dir, p)
		k := filepath.ToSlash(rel)
		if strings.HasPrefix(k, prefix) {
			info, _ := d.Info()
			out = append(out, Object{Key: k, Size: info.Size(), Modified: info.ModTime()})
		}
		return nil
	})
	if os.IsNotExist(err) {
		return nil, nil
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Key < out[j].Key })
	return out, err
}
