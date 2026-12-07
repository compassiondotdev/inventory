package inv

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/url"
	"path"
	"sort"
	"strconv"
	"strings"

	"github.com/xuri/excelize/v2"

	"inventory/internal/store"
)

// Bucket layout. Syncing the whole bucket to a folder (aws s3 sync) gives a self-contained backup:
// the workbooks link to the photos with relative paths.
//
//	photos/                             original photos
//	thumbs/                             small versions for the app
//	backups/inventory-latest.xlsx       newest workbook, links ../photos/...
//	backups/daily/2026-12-04/           inventory.xlsx + inventory.json (expire after 31 days, bucket rule)
//	backups/monthly/2026-12/            first backup of every month, kept
//	exports/                            workbooks downloaded from the app (expire after 7 days)
//	imports/                            workbooks uploaded to load edits back (expire after 7 days)

// Snapshot is everything in the table, as written to inventory.json in every backup.
type Snapshot struct {
	ExportedAt string     `json:"exportedAt"`
	Items      []Item     `json:"items"`
	Locations  []Location `json:"locations"`
	Loans      []Loan     `json:"loans"`
	Audits     []Audit    `json:"audits"`
	Events     []Event    `json:"events"`
}

func (s *Service) Snapshot(ctx context.Context) (*Snapshot, error) {
	snap := &Snapshot{ExportedAt: s.Now()}
	var err error
	if snap.Items, err = s.Items(ctx); err != nil {
		return nil, err
	}
	if snap.Locations, err = s.Locations(ctx); err != nil {
		return nil, err
	}
	if snap.Loans, err = s.Loans(ctx); err != nil {
		return nil, err
	}
	if snap.Audits, err = s.Audits(ctx); err != nil {
		return nil, err
	}
	if snap.Events, err = s.Events(ctx, "", 0); err != nil {
		return nil, err
	}
	sortItems(snap.Items)
	return snap, nil
}

func sortItems(items []Item) {
	order := map[string]int{"set": 0, "asset": 1, "bulk": 2, "consumable": 3}
	num := func(code string) int { n, _ := strconv.Atoi(strings.TrimLeft(code[min(2, len(code)):], "0")); return n }
	sort.Slice(items, func(i, j int) bool {
		a, b := items[i], items[j]
		if order[a.Tier] != order[b.Tier] {
			return order[a.Tier] < order[b.Tier]
		}
		return num(a.Code) < num(b.Code)
	})
}

// ------------------------------------------------------------------ item columns (export and restore)

type restoreCtx struct {
	locCode func(path string) (string, error)
}

type column struct {
	head  string
	width float64
	get   func(it *Item, paths map[string]string) any
	set   func(it *Item, v string, r *restoreCtx) error // nil: not loaded back
}

func intOrNil(p *int) any {
	if p == nil {
		return nil
	}
	return *p
}

func floatOrNil(p *float64) any {
	if p == nil {
		return nil
	}
	return *p
}

func strOrNil(v string) any {
	if v == "" {
		return nil
	}
	return v
}

func parseInt(v string) (*int, error) {
	if v == "" {
		return nil, nil
	}
	f, err := strconv.ParseFloat(strings.ReplaceAll(v, ",", "."), 64)
	if err != nil {
		return nil, fmt.Errorf("%q is not a number", v)
	}
	n := int(f)
	return &n, nil
}

func parseFloat(v string) (*float64, error) {
	if v == "" {
		return nil, nil
	}
	v = strings.TrimSpace(strings.TrimPrefix(strings.ReplaceAll(v, ",", "."), "€"))
	f, err := strconv.ParseFloat(v, 64)
	if err != nil {
		return nil, fmt.Errorf("%q is not an amount", v)
	}
	return &f, nil
}

// excelDate accepts what Excel stores for a date cell (a serial number) as well as plain text.
func excelDate(v string) string {
	if f, err := strconv.ParseFloat(v, 64); err == nil && f > 20000 && f < 80000 {
		if t, err := excelize.ExcelDateToTime(f, false); err == nil {
			return t.Format("2006-01-02")
		}
	}
	return v
}

func strCol(head string, width float64, field func(*Item) *string) column {
	return column{head: head, width: width,
		get: func(it *Item, _ map[string]string) any { return strOrNil(*field(it)) },
		set: func(it *Item, v string, _ *restoreCtx) error { *field(it) = v; return nil }}
}

func dateCol(head string, field func(*Item) *string) column {
	return column{head: head, width: 12,
		get: func(it *Item, _ map[string]string) any { return strOrNil(*field(it)) },
		set: func(it *Item, v string, _ *restoreCtx) error { *field(it) = excelDate(v); return nil }}
}

func priceCol(head string, field func(*Item) **float64) column {
	return column{head: head, width: 12,
		get: func(it *Item, _ map[string]string) any { return floatOrNil(*field(it)) },
		set: func(it *Item, v string, _ *restoreCtx) error {
			f, err := parseFloat(v)
			*field(it) = f
			return err
		}}
}

var itemColumns = []column{
	{head: "Code", width: 9, get: func(it *Item, _ map[string]string) any { return it.Code }},
	{head: "Tier", width: 11, get: func(it *Item, _ map[string]string) any { return label(Tiers, it.Tier) }},
	strCol("Name", 38, func(it *Item) *string { return &it.Name }),
	{head: "Set", width: 9,
		get: func(it *Item, _ map[string]string) any { return strOrNil(it.Set) },
		set: func(it *Item, v string, _ *restoreCtx) error {
			v = strings.ToUpper(v)
			if v != "" && (!strings.HasPrefix(v, codePrefix["set"]+"-") || it.Tier == "set") {
				return fmt.Errorf("Set must be the code of a set, like S-001")
			}
			it.Set = v
			return nil
		}},
	strCol("Category", 18, func(it *Item) *string { return &it.Category }),
	strCol("Brand", 16, func(it *Item) *string { return &it.Brand }),
	strCol("Model", 18, func(it *Item) *string { return &it.Model }),
	strCol("Serial no.", 16, func(it *Item) *string { return &it.Serial }),
	{head: "Location", width: 36,
		get: func(it *Item, p map[string]string) any { return strOrNil(p[it.Location]) },
		set: func(it *Item, v string, r *restoreCtx) error {
			code, err := r.locCode(v)
			it.Location = code
			return err
		}},
	{head: "Quantity", width: 9,
		get: func(it *Item, _ map[string]string) any { return intOrNil(it.Quantity) },
		set: func(it *Item, v string, _ *restoreCtx) error {
			q, err := parseInt(v)
			it.Quantity = q
			return err
		}},
	{head: "Condition", width: 10,
		get: func(it *Item, _ map[string]string) any { return strOrNil(it.Condition) },
		set: func(it *Item, v string, _ *restoreCtx) error {
			it.Condition = v
			for _, c := range Conditions {
				if strings.EqualFold(c, v) {
					it.Condition = c
				}
			}
			return nil
		}},
	{head: "Status", width: 13,
		get: func(it *Item, _ map[string]string) any { return label(Statuses, it.Status) },
		set: func(it *Item, v string, _ *restoreCtx) error {
			for _, o := range Statuses {
				if strings.EqualFold(o.Label, v) || strings.EqualFold(o.Key, v) {
					it.Status = o.Key
					return nil
				}
			}
			if v == "" {
				it.Status = "ok"
				return nil
			}
			return fmt.Errorf("unknown status %q", v)
		}},
	{head: "On loan", width: 8, get: func(it *Item, _ map[string]string) any {
		if it.OnLoan == 0 {
			return nil
		}
		return it.OnLoan
	}},
	dateCol("Last checked", func(it *Item) *string { return &it.LastChecked }),
	strCol("Checked by", 12, func(it *Item) *string { return &it.CheckedBy }),
	dateCol("Purchase date", func(it *Item) *string { return &it.PurchaseDate }),
	priceCol("Purchase price", func(it *Item) **float64 { return &it.PurchasePrice }),
	priceCol("Est. value", func(it *Item) **float64 { return &it.EstValue }),
	strCol("Supplier", 14, func(it *Item) *string { return &it.Supplier }),
	strCol("Notes", 50, func(it *Item) *string { return &it.Notes }),
	{head: "Old ID", width: 9, get: func(it *Item, _ map[string]string) any { return strOrNil(it.LegacyID) }},
}

// ------------------------------------------------------------------ workbook

type book struct {
	f      *excelize.File
	header int
	link   int
}

func newBook() (*book, error) {
	f := excelize.NewFile()
	h, err := f.NewStyle(&excelize.Style{
		Fill:      excelize.Fill{Type: "pattern", Color: []string{"1F3A5F"}, Pattern: 1},
		Font:      &excelize.Font{Bold: true, Color: "FFFFFF"},
		Alignment: &excelize.Alignment{Vertical: "center", WrapText: true},
	})
	if err != nil {
		return nil, err
	}
	l, err := f.NewStyle(&excelize.Style{Font: &excelize.Font{Color: "0563C1", Underline: "single"}})
	if err != nil {
		return nil, err
	}
	return &book{f: f, header: h, link: l}, nil
}

func (b *book) sheet(name string, heads []string, widths map[int]float64) error {
	if _, err := b.f.NewSheet(name); err != nil {
		return err
	}
	for i, h := range heads {
		cell, _ := excelize.CoordinatesToCellName(i+1, 1)
		_ = b.f.SetCellValue(name, cell, h)
		_ = b.f.SetCellStyle(name, cell, cell, b.header)
		col, _ := excelize.ColumnNumberToName(i + 1)
		w := 16.0
		if x, ok := widths[i+1]; ok {
			w = x
		}
		_ = b.f.SetColWidth(name, col, col, w)
	}
	return b.f.SetPanes(name, &excelize.Panes{Freeze: true, XSplit: 1, YSplit: 1, TopLeftCell: "B2", ActivePane: "bottomRight"})
}

func (b *book) row(sheet string, r int, vals []any) {
	cell, _ := excelize.CoordinatesToCellName(1, r)
	_ = b.f.SetSheetRow(sheet, cell, &vals)
}

func (b *book) linkCell(sheet string, col, r int, text, target string) {
	cell, _ := excelize.CoordinatesToCellName(col, r)
	_ = b.f.SetCellValue(sheet, cell, text)
	_ = b.f.SetCellHyperLink(sheet, cell, target, "External")
	_ = b.f.SetCellStyle(sheet, cell, cell, b.link)
}

// Workbook writes the snapshot as an Excel file. photoLink turns a photo key into the link target.
func (s *Service) Workbook(snap *Snapshot, photoLink func(key string) string, note string) ([]byte, error) {
	b, err := newBook()
	if err != nil {
		return nil, err
	}
	f := b.f
	_ = f.SetSheetName("Sheet1", "Read me")
	lines := []string{
		"Equipment inventory - backup export",
		"Exported " + strings.Replace(snap.ExportedAt, "T", " ", 1)[:16] + " from the inventory app.",
		"",
		"If the app is unavailable, keep working in this file:",
		"- Edit the Items sheet. Keep the Code column unchanged; give new items an empty Code.",
		note,
		"- When the app is back, open Backups in the app and use \"Load edits from Excel\" with this file.",
		"",
		"Tiers: Asset = one row per physical item; Bulk stock = counted by type; Consumable = present or not;",
		"Set = separate items that belong together. Its members show the set's code in the Set column.",
		"Statuses: " + strings.Join(labels(Statuses), ", "),
		"Conditions: " + strings.Join(Conditions, ", "),
	}
	for i, t := range lines {
		_ = f.SetCellValue("Read me", fmt.Sprintf("A%d", i+1), t)
	}
	bold, _ := f.NewStyle(&excelize.Style{Font: &excelize.Font{Bold: true, Size: 14}})
	_ = f.SetCellStyle("Read me", "A1", "A1", bold)
	_ = f.SetColWidth("Read me", "A", "A", 110)

	paths := Paths(snap.Locations)

	// Items
	maxPics := 0
	for _, it := range snap.Items {
		maxPics = max(maxPics, len(it.Photos))
	}
	var heads []string
	widths := map[int]float64{}
	for i, c := range itemColumns {
		heads = append(heads, c.head)
		widths[i+1] = c.width
	}
	if s.AppURL != "" {
		heads = append(heads, "Open in app")
	}
	for n := 1; n <= maxPics; n++ {
		heads = append(heads, fmt.Sprintf("Photo %d", n))
	}
	if err := b.sheet("Items", heads, widths); err != nil {
		return nil, err
	}
	for i := range snap.Items {
		it := &snap.Items[i]
		r := i + 2
		vals := make([]any, len(itemColumns))
		for j, c := range itemColumns {
			vals[j] = c.get(it, paths)
		}
		b.row("Items", r, vals)
		col := len(itemColumns) + 1
		if s.AppURL != "" {
			b.linkCell("Items", col, r, "open", s.AppURL+"#/i/"+it.Code)
			col++
		}
		for n, p := range it.Photos {
			b.linkCell("Items", col+n, r, path.Base(p.Key), photoLink(p.Key))
		}
	}
	lastCol, _ := excelize.ColumnNumberToName(len(heads))
	_ = f.AutoFilter("Items", fmt.Sprintf("A1:%s%d", lastCol, len(snap.Items)+1), nil)

	// Locations
	maxLP := 0
	for _, l := range snap.Locations {
		maxLP = max(maxLP, len(l.Photos))
	}
	lh := []string{"Code", "Name", "Full path", "Kind", "Description", "Items"}
	for n := 1; n <= maxLP; n++ {
		lh = append(lh, fmt.Sprintf("Photo %d", n))
	}
	if err := b.sheet("Locations", lh, map[int]float64{2: 26, 3: 40, 5: 40}); err != nil {
		return nil, err
	}
	counts := map[string]int{}
	for _, it := range snap.Items {
		counts[it.Location]++
	}
	for i, t := range Tree(snap.Locations) {
		r := i + 2
		b.row("Locations", r, []any{t.Code, t.Name, t.Path, t.Kind, strOrNil(t.Description), counts[t.Code]})
		for n, p := range t.Photos {
			b.linkCell("Locations", 7+n, r, path.Base(p.Key), photoLink(p.Key))
		}
	}

	// Loans
	if err := b.sheet("Loans", []string{"Item code", "Item", "Qty", "Borrower", "Purpose", "Out", "Due", "Returned", "Notes"},
		map[int]float64{2: 34, 4: 18, 9: 30}); err != nil {
		return nil, err
	}
	for i, l := range snap.Loans {
		b.row("Loans", i+2, []any{l.Item, l.ItemName, l.Qty, l.Borrower, strOrNil(l.Purpose), l.Out, strOrNil(l.Due),
			strOrNil(l.Returned), strOrNil(l.Notes)})
	}

	// Counts
	if err := b.sheet("Counts", []string{"Date", "Location", "Counted by", "Item code", "Expected", "Found", "Result", "Condition", "Note"},
		map[int]float64{2: 26, 9: 30}); err != nil {
		return nil, err
	}
	r := 2
	for _, a := range snap.Audits {
		for _, l := range a.Lines {
			b.row("Counts", r, []any{strings.Replace(a.At, "T", " ", 1)[:16], a.LocationName, strOrNil(a.Actor), l.Item,
				intOrNil(l.Expected), intOrNil(l.Found), l.Result, strOrNil(l.Condition), strOrNil(l.Note)})
			r++
		}
	}

	// History
	if err := b.sheet("History", []string{"When", "Who", "Item code", "What", "Details"}, map[int]float64{1: 17, 4: 10, 5: 90}); err != nil {
		return nil, err
	}
	for i, e := range snap.Events {
		if i >= 5000 {
			break
		}
		b.row("History", i+2, []any{strings.Replace(e.TS, "T", " ", 1)[:16], strOrNil(e.Actor), strOrNil(e.Item), e.Kind, e.Summary})
	}

	f.SetActiveSheet(1) // open on Items
	buf, err := f.WriteToBuffer()
	if err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

func labels(opts []Opt) []string {
	var out []string
	for _, o := range opts {
		out = append(out, o.Label)
	}
	return out
}

const xlsxType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

func relative(up string) func(string) string { return func(key string) string { return up + key } }

const backupNote = "- The Photo columns link to the photo files. They work when this file sits in a full copy of the bucket\n" +
	"  (aws s3 sync s3://<bucket> <folder>): keep the backups and photos folders together."

// RunBackup writes today's backup (and this month's, if it is the first one) and refreshes inventory-latest.xlsx.
func (s *Service) RunBackup(ctx context.Context) (string, error) {
	snap, err := s.Snapshot(ctx)
	if err != nil {
		return "", err
	}
	js, err := json.MarshalIndent(snap, "", " ")
	if err != nil {
		return "", err
	}
	deep, err := s.Workbook(snap, relative("../../../"), backupNote)
	if err != nil {
		return "", err
	}
	day := s.Today()
	dirs := []string{"backups/daily/" + day + "/"}
	if existing, err := s.B.List(ctx, "backups/monthly/"+day[:7]+"/"); err == nil && len(existing) == 0 {
		dirs = append(dirs, "backups/monthly/"+day[:7]+"/")
	}
	for _, d := range dirs {
		if err := s.B.Put(ctx, d+"inventory.xlsx", deep, xlsxType); err != nil {
			return "", err
		}
		if err := s.B.Put(ctx, d+"inventory.json", js, "application/json"); err != nil {
			return "", err
		}
	}
	latest, err := s.Workbook(snap, relative("../"), backupNote)
	if err != nil {
		return "", err
	}
	if err := s.B.Put(ctx, "backups/inventory-latest.xlsx", latest, xlsxType); err != nil {
		return "", err
	}
	return day, s.T.Put(ctx, backupMeta{PK: pkMeta, SK: "backup", At: s.Now(), Day: day}, store.Cond{})
}

func (s *Service) LastBackup(ctx context.Context) string {
	var m backupMeta
	if ok, err := s.T.Get(ctx, pkMeta, "backup", &m); err != nil || !ok {
		return ""
	}
	return m.At
}

func (s *Service) ListBackups(ctx context.Context) ([]store.Object, error) {
	objs, err := s.B.List(ctx, "backups/")
	sort.Slice(objs, func(i, j int) bool { return objs[i].Key > objs[j].Key })
	return objs, err
}

// DownloadURL gives a short-lived link to a backup or export file.
func (s *Service) DownloadURL(ctx context.Context, key string) (string, error) {
	if !strings.HasPrefix(key, "backups/") && !strings.HasPrefix(key, "exports/") {
		return "", bad("Only backup files can be downloaded here.")
	}
	name := strings.ReplaceAll(strings.TrimPrefix(strings.TrimPrefix(key, "backups/"), "exports/"), "/", "_")
	return s.B.PresignGet(ctx, key, name)
}

// Export writes a workbook whose photo links open the photos in the app, and returns a download link.
func (s *Service) Export(ctx context.Context, appURL string) (string, error) {
	if s.AppURL == "" {
		s.AppURL = appURL
	}
	snap, err := s.Snapshot(ctx)
	if err != nil {
		return "", err
	}
	link := func(key string) string { return s.AppURL + "#/photo?key=" + url.QueryEscape(key) }
	data, err := s.Workbook(snap, link, "- The Photo columns open the photos in the app (sign in first).")
	if err != nil {
		return "", err
	}
	key := fmt.Sprintf("exports/inventory-%s-%s.xlsx", s.Today(), randHex(2))
	if err := s.B.Put(ctx, key, data, xlsxType); err != nil {
		return "", err
	}
	return s.B.PresignGet(ctx, key, "inventory-"+s.Today()+".xlsx")
}

// ------------------------------------------------------------------ load edits back from Excel

type ImportSlot struct {
	Key    string `json:"key"`
	PutURL string `json:"putUrl"`
}

func (s *Service) PrepareImport(ctx context.Context) (*ImportSlot, error) {
	key := fmt.Sprintf("imports/%s-%s.xlsx", s.now().Format("20060102-150405"), randHex(2))
	u, err := s.B.PresignPut(ctx, key, xlsxType)
	return &ImportSlot{Key: key, PutURL: u}, err
}

type RestoreResult struct {
	Created      int      `json:"created"`
	Updated      int      `json:"updated"`
	NewLocations []string `json:"newLocations"`
	Problems     []string `json:"problems"`
}

// Restore loads edits made in an exported workbook (Items sheet) back. Rows are matched on Code; rows without a
// Code become new items; unknown location paths are created. Photos, loans and counts are not touched.
func (s *Service) Restore(ctx context.Context, data []byte, actor string) (*RestoreResult, error) {
	f, err := excelize.OpenReader(bytes.NewReader(data))
	if err != nil {
		return nil, bad("That file could not be read as an Excel workbook.")
	}
	defer f.Close()
	rows, err := f.GetRows("Items", excelize.Options{RawCellValue: true})
	if err != nil || len(rows) == 0 {
		return nil, bad("The workbook has no Items sheet.")
	}
	col := map[string]int{}
	for i, h := range rows[0] {
		col[strings.TrimSpace(h)] = i
	}
	if _, ok := col["Name"]; !ok {
		return nil, bad("The Items sheet has no Name column.")
	}
	locs, err := s.Locations(ctx)
	if err != nil {
		return nil, err
	}
	res := &RestoreResult{}
	byPath := map[string]string{}
	for _, t := range Tree(locs) {
		byPath[t.Path] = t.Code
	}
	rc := &restoreCtx{locCode: func(p string) (string, error) {
		if p == "" {
			return "", nil
		}
		var parts []string
		for _, x := range strings.Split(p, "›") {
			if x = strings.TrimSpace(x); x != "" {
				parts = append(parts, x)
			}
		}
		parent := ""
		for d := 1; d <= len(parts); d++ {
			sub := strings.Join(parts[:d], " › ")
			if _, ok := byPath[sub]; !ok {
				kind := "container"
				if d == 1 {
					kind = "room"
				}
				l, err := s.CreateLocation(ctx, LocationInput{Name: parts[d-1], Parent: parent, Kind: kind}, actor)
				if err != nil {
					return "", err
				}
				byPath[sub] = l.Code
				res.NewLocations = append(res.NewLocations, sub)
			}
			parent = byPath[sub]
		}
		return parent, nil
	}}
	locsNow := func() map[string]string {
		m := map[string]string{}
		for p, c := range byPath {
			m[c] = p
		}
		return m
	}
	for n, row := range rows[1:] {
		get := func(h string) (string, bool) {
			i, ok := col[h]
			if !ok {
				return "", false
			}
			if i >= len(row) {
				return "", true
			}
			return strings.TrimSpace(row[i]), true
		}
		if name, _ := get("Name"); name == "" {
			continue
		}
		code, _ := get("Code")
		var it *Item
		isNew := false
		if code != "" {
			if it, err = s.Item(ctx, code); err != nil && err != ErrNotFound {
				return res, err
			}
		}
		if it == nil {
			isNew = true
			tier, _ := get("Tier")
			it = &Item{Tier: keyFor(Tiers, tier), Status: "ok", Source: "excel", CreatedAt: s.Now(), UpdatedAt: s.Now()}
			if it.Tier == "" {
				it.Tier = "asset"
			}
		}
		before := *it
		failed := false
		for _, c := range itemColumns {
			if c.set == nil {
				continue
			}
			v, present := get(c.head)
			if !present {
				continue
			}
			if err := c.set(it, v, rc); err != nil {
				res.Problems = append(res.Problems, fmt.Sprintf("row %d (%s): %v", n+2, dash(code), err))
				failed = true
			}
		}
		if failed {
			continue
		}
		if isNew {
			if it.Tier == "asset" && it.Quantity == nil {
				one := 1
				it.Quantity = &one
			}
			if err := s.insertItem(ctx, it); err != nil {
				return res, err
			}
			res.Created++
			if err := s.log(ctx, "restore", "added in Excel", actor, it.Code, ""); err != nil {
				return res, err
			}
			continue
		}
		changes := describe(before, *it, locsNow())
		if changes == "" {
			continue
		}
		if err := s.saveItem(ctx, it); err != nil {
			return res, err
		}
		res.Updated++
		if err := s.log(ctx, "restore", "edited in Excel: "+changes, actor, it.Code, ""); err != nil {
			return res, err
		}
	}
	return res, nil
}

func (s *Service) RestoreKey(ctx context.Context, key, actor string) (*RestoreResult, error) {
	if !strings.HasPrefix(key, "imports/") {
		return nil, bad("Upload the workbook first.")
	}
	data, err := s.B.Get(ctx, key)
	if err != nil {
		return nil, bad("The uploaded workbook was not found; upload it again.")
	}
	return s.Restore(ctx, data, actor)
}
