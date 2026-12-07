package inv

import (
	"context"
	"fmt"
	"mime"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"inventory/internal/store"
)

// Legacy is the JSON written by scripts/dump_sqlite.py from the first (SQLite) app.
type Legacy struct {
	Locations []struct {
		Code, Name, Parent, Kind, Description string
		Sort                                  int
		Photos                                []legacyPhoto
	} `json:"locations"`
	Items []struct {
		Code, Tier, Name                         string
		Category, Brand, Model, Serial, Location *string
		Quantity                                 *int
		Condition                                *string
		Status                                   string
		PurchaseDate                             *string  `json:"purchase_date"`
		PurchasePrice                            *float64 `json:"purchase_price"`
		EstValue                                 *float64 `json:"est_value"`
		Supplier, Notes                          *string
		LegacyID                                 *string `json:"legacy_id"`
		Source                                   *string
		LastChecked                              *string `json:"last_checked"`
		CheckedBy                                *string `json:"checked_by"`
		CreatedAt                                string  `json:"created_at"`
		UpdatedAt                                string  `json:"updated_at"`
		Photos                                   []legacyPhoto
	} `json:"items"`
	Loans []struct {
		ID                    int
		Item                  string
		ItemName              string `json:"item_name"`
		Qty                   int
		Borrower              string
		Purpose, Notes, Actor *string
		Out                   string  `json:"out_date"`
		Due                   *string `json:"due_date"`
		Returned              *string `json:"returned_date"`
	} `json:"loans"`
	Audits []struct {
		ID           int
		Location     string
		LocationName string `json:"location_name"`
		StartedAt    string `json:"started_at"`
		Actor, Notes *string
		Lines        []struct {
			ItemCode        string `json:"item_code"`
			Name, Tier      string
			Expected        *int `json:"expected_qty"`
			Found           *int `json:"found_qty"`
			Result          string
			Condition, Note *string
		}
	} `json:"audits"`
	Events []struct {
		ID              int
		TS              string
		Actor, Location *string
		ItemCode        *string `json:"item_code"`
		Kind, Summary   string
	} `json:"events"`
}

type legacyPhoto struct{ File, Caption, Source, Added string }

func sv(p *string) string {
	if p == nil {
		return ""
	}
	return *p
}

func compact(ts string) string { // 2026-12-04T09:46:45 -> 20261204T094645
	return strings.NewReplacer("-", "", ":", "").Replace(ts)
}

// Migrate loads the first app's data and uploads its photos (photoDir holds the files, photoDir/.thumbs the thumbnails).
func (s *Service) Migrate(ctx context.Context, lg *Legacy, photoDir string) error {
	existing, err := s.Items(ctx)
	if err != nil {
		return err
	}
	if len(existing) > 0 {
		return fmt.Errorf("the table already has %d items; the migration only runs on an empty table", len(existing))
	}
	upload := func(ps []legacyPhoto) ([]Photo, error) {
		var out []Photo
		for _, p := range ps {
			body, err := os.ReadFile(filepath.Join(photoDir, p.File))
			if err != nil {
				return nil, err
			}
			ct := mime.TypeByExtension(strings.ToLower(filepath.Ext(p.File)))
			ph := Photo{Key: "photos/" + p.File, Caption: p.Caption, Source: p.Source, Added: p.Added, AddedBy: "import"}
			if err := s.B.Put(ctx, ph.Key, body, ct); err != nil {
				return nil, err
			}
			thumb := strings.TrimSuffix(p.File, filepath.Ext(p.File)) + ".jpg"
			if tb, err := os.ReadFile(filepath.Join(photoDir, ".thumbs", thumb)); err == nil {
				ph.Thumb = "thumbs/" + thumb
				if err := s.B.Put(ctx, ph.Thumb, tb, "image/jpeg"); err != nil {
					return nil, err
				}
			}
			out = append(out, ph)
		}
		return out, nil
	}
	maxN := map[string]int{}
	bump := func(code string) {
		if i := strings.Index(code, "-"); i > 0 {
			n, _ := strconv.Atoi(code[i+1:])
			maxN[code[:i]] = max(maxN[code[:i]], n)
		}
	}
	nPhotos := 0
	for _, l := range lg.Locations {
		ps, err := upload(l.Photos)
		if err != nil {
			return err
		}
		nPhotos += len(ps)
		loc := Location{PK: pkLoc, SK: l.Code, Code: l.Code, Name: l.Name, Parent: l.Parent, Kind: l.Kind,
			Description: l.Description, Sort: l.Sort, CreatedAt: s.Now(), Photos: ps}
		if err := s.T.Put(ctx, loc, store.Cond{New: true}); err != nil {
			return fmt.Errorf("location %s: %w", l.Code, err)
		}
		bump(l.Code)
	}
	onLoan := map[string]int{}
	for _, l := range lg.Loans {
		if l.Returned == nil {
			onLoan[l.Item] += l.Qty
		}
	}
	for _, r := range lg.Items {
		ps, err := upload(r.Photos)
		if err != nil {
			return err
		}
		nPhotos += len(ps)
		it := Item{PK: pkItem, SK: r.Code, Code: r.Code, Tier: r.Tier, Name: r.Name, Category: sv(r.Category), Brand: sv(r.Brand),
			Model: sv(r.Model), Serial: sv(r.Serial), Location: sv(r.Location), Quantity: r.Quantity, Condition: sv(r.Condition),
			Status: r.Status, PurchaseDate: sv(r.PurchaseDate), PurchasePrice: r.PurchasePrice, EstValue: r.EstValue,
			Supplier: sv(r.Supplier), Notes: sv(r.Notes), LegacyID: sv(r.LegacyID), Source: sv(r.Source),
			LastChecked: sv(r.LastChecked), CheckedBy: sv(r.CheckedBy), CreatedAt: r.CreatedAt, UpdatedAt: r.UpdatedAt,
			OnLoan: onLoan[r.Code], Photos: ps, Rev: randHex(4)}
		if err := s.T.Put(ctx, it, store.Cond{New: true}); err != nil {
			return fmt.Errorf("item %s: %w", r.Code, err)
		}
		bump(r.Code)
	}
	for _, l := range lg.Loans {
		id := fmt.Sprintf("%sT000000-%04d", strings.ReplaceAll(l.Out, "-", ""), l.ID)
		loan := Loan{PK: pkLoan, SK: id, ID: id, Item: l.Item, ItemName: l.ItemName, Qty: l.Qty, Borrower: l.Borrower,
			Purpose: sv(l.Purpose), Out: l.Out, Due: sv(l.Due), Returned: sv(l.Returned), Notes: sv(l.Notes), Actor: sv(l.Actor)}
		if err := s.T.Put(ctx, loan, store.Cond{}); err != nil {
			return err
		}
	}
	for _, a := range lg.Audits {
		id := fmt.Sprintf("%s-%04d", compact(a.StartedAt), a.ID)
		au := Audit{PK: pkAudit, SK: id, ID: id, Location: a.Location, LocationName: a.LocationName, At: a.StartedAt,
			Actor: sv(a.Actor), Notes: sv(a.Notes)}
		for _, x := range a.Lines {
			au.Lines = append(au.Lines, AuditLine{Item: x.ItemCode, Name: x.Name, Tier: x.Tier, Expected: x.Expected,
				Found: x.Found, Result: x.Result, Condition: sv(x.Condition), Note: sv(x.Note)})
		}
		if err := s.T.Put(ctx, au, store.Cond{}); err != nil {
			return err
		}
	}
	for _, e := range lg.Events {
		ev := Event{PK: pkEvent, SK: fmt.Sprintf("%s.000000#%06d", e.TS, e.ID), TS: e.TS, Actor: sv(e.Actor), Kind: e.Kind,
			Summary: e.Summary, Item: sv(e.ItemCode), Location: sv(e.Location)}
		switch {
		case ev.Item != "":
			ev.G1PK, ev.G1SK = "EV#"+ev.Item, ev.SK
		case ev.Location != "":
			ev.G1PK, ev.G1SK = "EV#"+ev.Location, ev.SK
		}
		if err := s.T.Put(ctx, ev, store.Cond{}); err != nil {
			return err
		}
	}
	for p, n := range maxN {
		if err := s.T.SetCounter(ctx, pkMeta, "counter#"+p, n); err != nil {
			return err
		}
	}
	fmt.Printf("Migrated %d items, %d locations, %d photos, %d loans, %d counts, %d history entries.\n",
		len(lg.Items), len(lg.Locations), nPhotos, len(lg.Loans), len(lg.Audits), len(lg.Events))
	return nil
}
