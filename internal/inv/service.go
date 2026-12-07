package inv

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"sort"
	"strconv"
	"strings"
	"time"

	"inventory/internal/store"
)

var (
	ErrNotFound = errors.New("not found")
	ErrChanged  = errors.New("someone else changed this in the meantime; reload and try again")
)

// UserError is a problem with the request itself; the API shows its text to the user.
type UserError struct{ Msg string }

func (e UserError) Error() string { return e.Msg }

func bad(format string, a ...any) error { return UserError{fmt.Sprintf(format, a...)} }

type Service struct {
	T         store.Table
	B         store.Blobs
	Zone      *time.Location
	AppURL    string // where the frontend lives; used for links in Excel exports
	StaleDays int
	Bucket    string // shown in the offline-copy instructions
}

func (s *Service) now() time.Time { return time.Now().In(s.Zone) }
func (s *Service) Now() string    { return s.now().Format("2006-01-02T15:04:05") }
func (s *Service) Today() string  { return s.now().Format("2006-01-02") }

func randHex(n int) string {
	b := make([]byte, n)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func (s *Service) newID() string { return s.now().Format("20060102T150405") + "-" + randHex(2) }

// ------------------------------------------------------------------ reads

func (s *Service) Items(ctx context.Context) ([]Item, error) {
	var out []Item
	return out, s.T.Query(ctx, pkItem, store.QueryOpts{}, &out)
}

func (s *Service) Item(ctx context.Context, code string) (*Item, error) {
	var it Item
	ok, err := s.T.Get(ctx, pkItem, strings.ToUpper(strings.TrimSpace(code)), &it)
	if err != nil {
		return nil, err
	}
	if !ok {
		return nil, ErrNotFound
	}
	return &it, nil
}

func (s *Service) Locations(ctx context.Context) ([]Location, error) {
	var out []Location
	return out, s.T.Query(ctx, pkLoc, store.QueryOpts{}, &out)
}

func (s *Service) Location(ctx context.Context, code string) (*Location, error) {
	var l Location
	ok, err := s.T.Get(ctx, pkLoc, strings.ToUpper(strings.TrimSpace(code)), &l)
	if err != nil {
		return nil, err
	}
	if !ok {
		return nil, ErrNotFound
	}
	return &l, nil
}

func (s *Service) Loans(ctx context.Context) ([]Loan, error) {
	var out []Loan
	return out, s.T.Query(ctx, pkLoan, store.QueryOpts{Desc: true}, &out)
}

func (s *Service) Audits(ctx context.Context) ([]Audit, error) {
	var out []Audit
	return out, s.T.Query(ctx, pkAudit, store.QueryOpts{Desc: true}, &out)
}

// Events returns history newest first; before is the id of the last event already shown (paging).
func (s *Service) Events(ctx context.Context, before string, limit int) ([]Event, error) {
	var out []Event
	return out, s.T.Query(ctx, pkEvent, store.QueryOpts{Desc: true, Limit: limit, Before: before}, &out)
}

// History returns the events of one item or location, newest first.
func (s *Service) History(ctx context.Context, code string) ([]Event, error) {
	var out []Event
	return out, s.T.Query(ctx, "EV#"+code, store.QueryOpts{Index: "gsi1", Desc: true}, &out)
}

// ------------------------------------------------------------------ location tree

type TreeLoc struct {
	Location
	Depth int    `json:"depth"`
	Path  string `json:"path"`
}

// Tree lists locations in tree order with depth and full path ("Media corner › Box 1").
func Tree(locs []Location) []TreeLoc {
	known := map[string]bool{}
	for _, l := range locs {
		known[l.Code] = true
	}
	children := map[string][]Location{}
	for _, l := range locs {
		p := l.Parent
		if !known[p] {
			p = ""
		}
		children[p] = append(children[p], l)
	}
	for _, c := range children {
		sort.Slice(c, func(i, j int) bool {
			if c[i].Sort != c[j].Sort {
				return c[i].Sort < c[j].Sort
			}
			return c[i].Name < c[j].Name
		})
	}
	var out []TreeLoc
	seen := map[string]bool{}
	var walk func(parent string, depth int, prefix string)
	walk = func(parent string, depth int, prefix string) {
		for _, l := range children[parent] {
			if seen[l.Code] {
				continue
			}
			seen[l.Code] = true
			path := l.Name
			if prefix != "" {
				path = prefix + " › " + l.Name
			}
			out = append(out, TreeLoc{Location: l, Depth: depth, Path: path})
			walk(l.Code, depth+1, path)
		}
	}
	walk("", 0, "")
	return out
}

func Paths(locs []Location) map[string]string {
	m := map[string]string{}
	for _, t := range Tree(locs) {
		m[t.Code] = t.Path
	}
	return m
}

// Subtree returns the code and the codes of everything below it.
func Subtree(locs []Location, code string) map[string]bool {
	out := map[string]bool{code: true}
	for changed := true; changed; {
		changed = false
		for _, l := range locs {
			if out[l.Parent] && !out[l.Code] {
				out[l.Code] = true
				changed = true
			}
		}
	}
	return out
}

// ------------------------------------------------------------------ history

func (s *Service) log(ctx context.Context, kind, summary, actor, item, loc string) error {
	t := s.now()
	e := Event{PK: pkEvent, SK: t.Format("2006-01-02T15:04:05.000000") + "#" + randHex(2),
		TS: t.Format("2006-01-02T15:04:05"), Kind: kind, Summary: summary, Actor: actor, Item: item, Location: loc}
	switch {
	case item != "":
		e.G1PK, e.G1SK = "EV#"+item, e.SK
	case loc != "":
		e.G1PK, e.G1SK = "EV#"+loc, e.SK
	}
	return s.T.Put(ctx, e, store.Cond{})
}

// ------------------------------------------------------------------ codes and writes

func (s *Service) nextCode(ctx context.Context, prefix, format string) (string, error) {
	n, err := s.T.Incr(ctx, pkMeta, "counter#"+prefix)
	if err != nil {
		return "", err
	}
	return fmt.Sprintf(format, prefix, n), nil
}

func (s *Service) insertItem(ctx context.Context, it *Item) error {
	p := codePrefix[it.Tier]
	if p == "" {
		return bad("Unknown tier %q.", it.Tier)
	}
	for range 20 { // a counter behind existing codes just skips ahead
		code, err := s.nextCode(ctx, p, "%s-%03d")
		if err != nil {
			return err
		}
		it.PK, it.SK, it.Code, it.Rev = pkItem, code, code, randHex(4)
		err = s.T.Put(ctx, it, store.Cond{New: true})
		if !errors.Is(err, store.ErrConflict) {
			return err
		}
	}
	return errors.New("could not find a free item code")
}

// saveItem writes an item back, failing if it was saved by someone else after it was read.
func (s *Service) saveItem(ctx context.Context, it *Item) error {
	old := it.Rev
	it.Rev, it.UpdatedAt = randHex(4), s.Now()
	err := s.T.Put(ctx, it, store.Cond{Field: "rev", Value: old})
	if errors.Is(err, store.ErrConflict) {
		return ErrChanged
	}
	return err
}

// ------------------------------------------------------------------ items

func (s *Service) checkInput(ctx context.Context, in *ItemInput) error {
	in.Name = strings.TrimSpace(in.Name)
	if in.Name == "" {
		return bad("Name is required.")
	}
	if codePrefix[in.Tier] == "" {
		return bad("Choose a tier.")
	}
	if in.Status == "" {
		in.Status = "ok"
	}
	if keyFor(Statuses, in.Status) == "" {
		return bad("Unknown status %q.", in.Status)
	}
	in.Status = keyFor(Statuses, in.Status)
	if in.Condition != "" && !contains(Conditions, in.Condition) {
		return bad("Unknown condition %q.", in.Condition)
	}
	if in.Tier == "set" { // a set's size is its members
		in.Quantity, in.Serial = nil, ""
	}
	if in.Tier == "asset" && in.Quantity == nil {
		one := 1
		in.Quantity = &one
	}
	if in.Quantity != nil && *in.Quantity < 0 {
		return bad("Quantity can't be negative.")
	}
	if in.Location != "" {
		if _, err := s.Location(ctx, in.Location); err != nil {
			return bad("Unknown location %s.", in.Location)
		}
	}
	return nil
}

func contains(list []string, v string) bool {
	for _, x := range list {
		if x == v {
			return true
		}
	}
	return false
}

func apply(it *Item, in ItemInput) {
	it.Name, it.Category, it.Brand, it.Model = in.Name, strings.TrimSpace(in.Category), strings.TrimSpace(in.Brand), strings.TrimSpace(in.Model)
	it.Serial, it.Location, it.Quantity = strings.TrimSpace(in.Serial), in.Location, in.Quantity
	it.Condition, it.Status, it.PurchaseDate = in.Condition, in.Status, in.PurchaseDate
	it.PurchasePrice, it.EstValue = in.PurchasePrice, in.EstValue
	it.Supplier, it.Notes = strings.TrimSpace(in.Supplier), strings.TrimSpace(in.Notes)
}

func (s *Service) CreateItem(ctx context.Context, in ItemInput, actor string) (*Item, error) {
	if err := s.checkInput(ctx, &in); err != nil {
		return nil, err
	}
	now := s.Now()
	it := &Item{Tier: in.Tier, Source: "app", CreatedAt: now, UpdatedAt: now}
	apply(it, in)
	if in.CheckedNow {
		it.LastChecked, it.CheckedBy = s.Today(), actor
	}
	if err := s.insertItem(ctx, it); err != nil {
		return nil, err
	}
	return it, s.log(ctx, "create", "created "+it.Name, actor, it.Code, "")
}

func (s *Service) UpdateItem(ctx context.Context, code string, in ItemInput, actor string) (*Item, error) {
	it, err := s.Item(ctx, code)
	if err != nil {
		return nil, err
	}
	if in.Rev != "" && in.Rev != it.Rev {
		return nil, ErrChanged
	}
	in.Tier = it.Tier // the tier decides the code letter, so it stays
	if err := s.checkInput(ctx, &in); err != nil {
		return nil, err
	}
	before := *it
	apply(it, in)
	locs, err := s.Locations(ctx)
	if err != nil {
		return nil, err
	}
	changes := describe(before, *it, Paths(locs))
	if changes == "" {
		return it, nil
	}
	if err := s.saveItem(ctx, it); err != nil {
		return nil, err
	}
	return it, s.log(ctx, "edit", changes, actor, it.Code, "")
}

func fmtInt(p *int) string {
	if p == nil {
		return "-"
	}
	return strconv.Itoa(*p)
}

func fmtFloat(p *float64) string {
	if p == nil {
		return "-"
	}
	return strconv.FormatFloat(*p, 'f', -1, 64)
}

func dash(v string) string {
	if v == "" {
		return "-"
	}
	return v
}

// describe lists what changed between two versions of an item, for the history.
func describe(a, b Item, paths map[string]string) string {
	var out []string
	add := func(label, x, y string) {
		if x != y {
			out = append(out, fmt.Sprintf("%s: %s → %s", label, dash(x), dash(y)))
		}
	}
	add("name", a.Name, b.Name)
	add("category", a.Category, b.Category)
	add("brand", a.Brand, b.Brand)
	add("model", a.Model, b.Model)
	add("serial", a.Serial, b.Serial)
	add("set", a.Set, b.Set)
	if a.Location != b.Location {
		out = append(out, fmt.Sprintf("location: %s → %s", dash(paths[a.Location]), dash(paths[b.Location])))
	}
	add("quantity", fmtInt(a.Quantity), fmtInt(b.Quantity))
	add("condition", a.Condition, b.Condition)
	if a.Status != b.Status {
		out = append(out, fmt.Sprintf("status: %s → %s", label(Statuses, a.Status), label(Statuses, b.Status)))
	}
	add("purchase date", a.PurchaseDate, b.PurchaseDate)
	add("purchase price", fmtFloat(a.PurchasePrice), fmtFloat(b.PurchasePrice))
	add("est. value", fmtFloat(a.EstValue), fmtFloat(b.EstValue))
	add("supplier", a.Supplier, b.Supplier)
	add("last checked", a.LastChecked, b.LastChecked)
	add("checked by", a.CheckedBy, b.CheckedBy)
	if a.Notes != b.Notes {
		out = append(out, "notes edited")
	}
	return strings.Join(out, "; ")
}

// Action runs one of the quick actions on an item page.
func (s *Service) Action(ctx context.Context, code string, a ActionInput, actor string) (*Item, error) {
	it, err := s.Item(ctx, code)
	if err != nil {
		return nil, err
	}
	if it.Tier == "set" {
		a.Quantity = nil // a set's size is its members
		if done, err := s.setAction(ctx, it, a, actor); done || err != nil {
			return it, err
		}
		if it, err = s.Item(ctx, code); err != nil { // reread: a member's action may not change the set, but be safe
			return nil, err
		}
	}
	var msg string
	switch a.Kind {
	case "join":
		return s.join(ctx, it, strings.ToUpper(strings.TrimSpace(a.Set)), actor)
	case "check":
		msg = "checked: present"
		it.LastChecked, it.CheckedBy = s.Today(), actor
		if a.Condition != "" && a.Condition != it.Condition {
			if !contains(Conditions, a.Condition) {
				return nil, bad("Unknown condition %q.", a.Condition)
			}
			msg += fmt.Sprintf("; condition %s → %s", dash(it.Condition), a.Condition)
			it.Condition = a.Condition
		}
		if a.Quantity != nil && (it.Quantity == nil || *a.Quantity != *it.Quantity) {
			msg += fmt.Sprintf("; quantity %s → %d", strings.Replace(fmtInt(it.Quantity), "-", "?", 1), *a.Quantity)
			q := *a.Quantity
			it.Quantity = &q
		}
		if it.Status == "missing" {
			it.Status = "ok"
			msg += "; no longer missing"
		}
	case "move":
		locs, err := s.Locations(ctx)
		if err != nil {
			return nil, err
		}
		p := Paths(locs)
		if _, ok := p[a.Location]; !ok {
			return nil, bad("Choose a location.")
		}
		if a.Location == it.Location {
			return it, nil
		}
		msg = fmt.Sprintf("location: %s → %s", dash(p[it.Location]), p[a.Location])
		it.Location = a.Location
	case "status":
		st := keyFor(Statuses, a.Status)
		if st == "" {
			return nil, bad("Choose a status.")
		}
		msg = fmt.Sprintf("status: %s → %s", label(Statuses, it.Status), label(Statuses, st))
		if n := strings.TrimSpace(a.Note); n != "" {
			msg += " — " + n
		}
		it.Status = st
	case "note":
		n := strings.TrimSpace(a.Note)
		if n == "" {
			return it, nil
		}
		return it, s.log(ctx, "note", n, actor, it.Code, "")
	case "loan":
		b := strings.TrimSpace(a.Borrower)
		if b == "" {
			return nil, bad("Who is borrowing it?")
		}
		if a.Qty < 1 {
			a.Qty = 1
		}
		id := s.newID()
		loan := Loan{PK: pkLoan, SK: id, ID: id, Item: it.Code, ItemName: it.Name, Qty: a.Qty, Borrower: b,
			Purpose: strings.TrimSpace(a.Purpose), Out: s.Today(), Due: a.Due, Notes: strings.TrimSpace(a.Note), Actor: actor}
		if err := s.T.Put(ctx, loan, store.Cond{}); err != nil {
			return nil, err
		}
		it.OnLoan += a.Qty
		msg = fmt.Sprintf("lent %d to %s", a.Qty, b)
		if a.Due != "" {
			msg += ", due " + a.Due
		}
	case "return":
		var loan Loan
		ok, err := s.T.Get(ctx, pkLoan, a.LoanID, &loan)
		if err != nil {
			return nil, err
		}
		if !ok || loan.Item != it.Code || loan.Returned != "" {
			return nil, bad("That loan is not open for this item.")
		}
		loan.Returned, loan.ReturnedBy = s.Today(), actor
		if err := s.T.Put(ctx, loan, store.Cond{}); err != nil {
			return nil, err
		}
		it.OnLoan = max(0, it.OnLoan-loan.Qty)
		msg = fmt.Sprintf("returned by %s (%d)", loan.Borrower, loan.Qty)
	case "delete":
		if a.Confirm != it.Code {
			return nil, bad("Type the item code to confirm deletion.")
		}
		for _, p := range it.Photos {
			s.deleteBlobs(ctx, p)
		}
		if err := s.T.Delete(ctx, pkItem, it.Code); err != nil {
			return nil, err
		}
		return nil, s.log(ctx, "delete", fmt.Sprintf("deleted %s %s", it.Code, it.Name), actor, "", it.Location)
	default:
		return nil, bad("Unknown action %q.", a.Kind)
	}
	if a.via != "" {
		msg += " (with set " + a.via + ")"
	}
	if err := s.saveItem(ctx, it); err != nil {
		return nil, err
	}
	return it, s.log(ctx, a.Kind, msg, actor, it.Code, "")
}

// ------------------------------------------------------------------ sets

// Members lists the items in a set.
func (s *Service) Members(ctx context.Context, set string) ([]Item, error) {
	items, err := s.Items(ctx)
	if err != nil {
		return nil, err
	}
	var out []Item
	for _, it := range items {
		if it.Set == set {
			out = append(out, it)
		}
	}
	return out, nil
}

// join puts an item in a set, or takes it out when set is "".
func (s *Service) join(ctx context.Context, it *Item, set, actor string) (*Item, error) {
	if set == it.Set {
		return it, nil
	}
	if it.Tier == "set" {
		return nil, bad("A set can't be part of another set.")
	}
	var msg string
	if set == "" {
		old, _ := s.Item(ctx, it.Set)
		msg = "taken out of set " + it.Set
		if old != nil {
			msg += " " + old.Name
		}
	} else {
		st, err := s.Item(ctx, set)
		if errors.Is(err, ErrNotFound) || (err == nil && st.Tier != "set") {
			return nil, bad("%s is not a set.", set)
		}
		if err != nil {
			return nil, err
		}
		msg = "added to set " + st.Code + " " + st.Name
		if st.Location == "" && it.Location != "" { // a new, empty set takes the place of its first member
			st.Location = it.Location
			if err := s.saveItem(ctx, st); err != nil {
				return nil, err
			}
		}
	}
	it.Set = set
	if err := s.saveItem(ctx, it); err != nil {
		return nil, err
	}
	return it, s.log(ctx, "set", msg, actor, it.Code, "")
}

// setAction passes an action on a set to its members. done means the set itself needs nothing more.
func (s *Service) setAction(ctx context.Context, set *Item, a ActionInput, actor string) (done bool, err error) {
	if a.Kind == "note" || a.Kind == "join" {
		return false, nil
	}
	members, err := s.Members(ctx, set.Code)
	if err != nil {
		return false, err
	}
	child := ActionInput{Kind: a.Kind, Location: a.Location, Status: a.Status, via: set.Code}
	switch a.Kind {
	case "check", "move", "status":
		if a.Kind == "move" {
			if _, err := s.Location(ctx, a.Location); err != nil {
				return false, bad("Choose a location.")
			}
		}
		if a.Kind == "status" && keyFor(Statuses, a.Status) == "" {
			return false, bad("Choose a status.")
		}
		for _, m := range members {
			if (a.Kind == "check" && m.Status == "retired") || (a.Kind == "move" && m.Location == a.Location) ||
				(a.Kind == "status" && m.Status == keyFor(Statuses, a.Status)) {
				continue
			}
			if _, err := s.Action(ctx, m.Code, child, actor); err != nil {
				return false, fmt.Errorf("%s: %w", m.Code, err)
			}
		}
		return false, nil // the set itself is counted / moved / changed too
	case "loan":
		b := strings.TrimSpace(a.Borrower)
		if b == "" {
			return false, bad("Who is borrowing it?")
		}
		n := 0
		for _, m := range members {
			q := 1
			if m.Quantity != nil {
				q = *m.Quantity - m.OnLoan
			}
			if m.Status == "retired" || q < 1 {
				continue
			}
			child.Borrower, child.Purpose, child.Due, child.Note, child.Qty = b, a.Purpose, a.Due, a.Note, q
			if _, err := s.Action(ctx, m.Code, child, actor); err != nil {
				return false, fmt.Errorf("%s: %w", m.Code, err)
			}
			n++
		}
		if n == 0 {
			return false, bad("Nothing in this set is free to lend.")
		}
		msg := fmt.Sprintf("lent to %s (%d items)", b, n)
		if a.Due != "" {
			msg += ", due " + a.Due
		}
		return true, s.log(ctx, "loan", msg, actor, set.Code, "")
	case "return":
		if a.LoanID != "" {
			return false, bad("Return that loan from the item it belongs to.")
		}
		in := map[string]bool{}
		for _, m := range members {
			in[m.Code] = true
		}
		loans, err := s.Loans(ctx)
		if err != nil {
			return false, err
		}
		n := 0
		for _, l := range loans {
			if l.Returned != "" || !in[l.Item] {
				continue
			}
			if _, err := s.Action(ctx, l.Item, ActionInput{Kind: "return", LoanID: l.ID, via: set.Code}, actor); err != nil {
				return false, fmt.Errorf("%s: %w", l.Item, err)
			}
			n++
		}
		if n == 0 {
			return false, bad("Nothing in this set is lent out.")
		}
		return true, s.log(ctx, "return", fmt.Sprintf("returned (%d items)", n), actor, set.Code, "")
	case "delete":
		if a.Confirm != set.Code {
			return false, bad("Type the item code to confirm deletion.")
		}
		for i := range members { // the items stay; they are just no longer grouped
			m := &members[i]
			m.Set = ""
			if err := s.saveItem(ctx, m); err != nil {
				return false, fmt.Errorf("%s: %w", m.Code, err)
			}
			if err := s.log(ctx, "set", fmt.Sprintf("set %s %s was deleted; the item stays", set.Code, set.Name), actor, m.Code, ""); err != nil {
				return false, err
			}
		}
		return false, nil
	}
	return false, nil
}

// Bulk applies check, move, status or join (put in a set) to several items; it returns how many changed.
func (s *Service) Bulk(ctx context.Context, codes []string, action, location, status, set, actor string) (int, error) {
	n := 0
	for _, c := range codes {
		in := ActionInput{Kind: action, Location: location, Status: status, Set: set}
		if action == "check" {
			in.Note = "bulk"
		}
		it, err := s.Item(ctx, c)
		if err != nil {
			return n, err
		}
		if (action == "move" && it.Location == location) || (action == "status" && it.Status == status) || (action == "join" && it.Set == set) {
			continue
		}
		if _, err := s.Action(ctx, c, in, actor); err != nil {
			return n, fmt.Errorf("%s: %w", c, err)
		}
		n++
	}
	return n, nil
}

// ------------------------------------------------------------------ locations

func (s *Service) CreateLocation(ctx context.Context, in LocationInput, actor string) (*Location, error) {
	in.Name = strings.TrimSpace(in.Name)
	if in.Name == "" {
		return nil, bad("Name is required.")
	}
	locs, err := s.Locations(ctx)
	if err != nil {
		return nil, err
	}
	if in.Parent != "" {
		if _, ok := Paths(locs)[in.Parent]; !ok {
			return nil, bad("Unknown parent location.")
		}
	}
	if in.Kind == "" {
		in.Kind = "container"
	}
	l := &Location{PK: pkLoc, Name: in.Name, Parent: in.Parent, Kind: in.Kind, Description: strings.TrimSpace(in.Description),
		Sort: len(locs), CreatedAt: s.Now()}
	for range 20 {
		code, err := s.nextCode(ctx, "L", "%s-%02d")
		if err != nil {
			return nil, err
		}
		l.SK, l.Code = code, code
		err = s.T.Put(ctx, l, store.Cond{New: true})
		if err == nil {
			return l, s.log(ctx, "location", "created location "+l.Name, actor, "", l.Code)
		}
		if !errors.Is(err, store.ErrConflict) {
			return nil, err
		}
	}
	return nil, errors.New("could not find a free location code")
}

func (s *Service) UpdateLocation(ctx context.Context, code string, in LocationInput, actor string) (*Location, error) {
	l, err := s.Location(ctx, code)
	if err != nil {
		return nil, err
	}
	in.Name = strings.TrimSpace(in.Name)
	if in.Name == "" {
		return nil, bad("Name is required.")
	}
	locs, err := s.Locations(ctx)
	if err != nil {
		return nil, err
	}
	if in.Parent != "" && Subtree(locs, l.Code)[in.Parent] {
		return nil, bad("A location can't be inside itself.")
	}
	l.Name, l.Parent, l.Description = in.Name, in.Parent, strings.TrimSpace(in.Description)
	if in.Kind != "" {
		l.Kind = in.Kind
	}
	if err := s.T.Put(ctx, l, store.Cond{}); err != nil {
		return nil, err
	}
	return l, s.log(ctx, "location", "edited location "+l.Name, actor, "", l.Code)
}

func (s *Service) DeleteLocation(ctx context.Context, code, actor string) error {
	l, err := s.Location(ctx, code)
	if err != nil {
		return err
	}
	items, err := s.Items(ctx)
	if err != nil {
		return err
	}
	locs, err := s.Locations(ctx)
	if err != nil {
		return err
	}
	for _, it := range items {
		if it.Location == l.Code {
			return bad("Only empty locations can be deleted. Move its items first.")
		}
	}
	for _, x := range locs {
		if x.Parent == l.Code {
			return bad("Only empty locations can be deleted. Move or delete its sub-locations first.")
		}
	}
	for _, p := range l.Photos {
		s.deleteBlobs(ctx, p)
	}
	if err := s.T.Delete(ctx, pkLoc, l.Code); err != nil {
		return err
	}
	return s.log(ctx, "location", "deleted location "+l.Name, actor, "", "")
}

// ------------------------------------------------------------------ counting

// Count records a count (audit) of a location and everything inside it, and updates the items.
func (s *Service) Count(ctx context.Context, locCode string, in CountInput, actor string) (*Audit, error) {
	loc, err := s.Location(ctx, locCode)
	if err != nil {
		return nil, err
	}
	locs, err := s.Locations(ctx)
	if err != nil {
		return nil, err
	}
	items, err := s.Items(ctx)
	if err != nil {
		return nil, err
	}
	sub := Subtree(locs, loc.Code)
	id := s.newID()
	a := &Audit{PK: pkAudit, SK: id, ID: id, Location: loc.Code, LocationName: loc.Name, At: s.Now(), Actor: actor,
		Notes: strings.TrimSpace(in.Notes)}
	type tally struct{ found, counted, missing, changed int }
	var t tally
	for i := range items {
		it := &items[i]
		l, ok := in.Lines[it.Code]
		if !ok || !sub[it.Location] || it.Status == "retired" {
			continue
		}
		result := l.Result
		if it.Tier == "bulk" && l.Qty != nil && result != "missing" {
			result = "counted"
		}
		note := strings.TrimSpace(l.Note)
		if (result == "" || result == "skip") && l.Condition == "" && note == "" {
			continue
		}
		before := *it
		var msg []string
		switch result {
		case "found", "counted":
			it.LastChecked, it.CheckedBy = s.Today(), actor
			msg = append(msg, result)
			if result == "found" {
				t.found++
			} else {
				t.counted++
			}
			if it.Status == "missing" {
				it.Status = "ok"
				msg = append(msg, "no longer missing")
			}
			if l.Qty != nil && (it.Quantity == nil || *l.Qty != *it.Quantity) {
				msg = append(msg, fmt.Sprintf("quantity %s → %d", strings.Replace(fmtInt(it.Quantity), "-", "?", 1), *l.Qty))
				q := *l.Qty
				it.Quantity = &q
				t.changed++
			}
		case "missing":
			t.missing++
			it.Status, it.LastChecked, it.CheckedBy = "missing", s.Today(), actor
			msg = append(msg, "NOT found")
		default:
			result = "skipped"
		}
		if l.Condition != "" && l.Condition != it.Condition && contains(Conditions, l.Condition) {
			msg = append(msg, fmt.Sprintf("condition %s → %s", dash(it.Condition), l.Condition))
			it.Condition = l.Condition
		}
		if note != "" {
			msg = append(msg, "note: "+note)
		}
		cond := l.Condition
		if cond == "" {
			cond = before.Condition
		}
		a.Lines = append(a.Lines, AuditLine{Item: it.Code, Name: it.Name, Tier: it.Tier, Expected: before.Quantity,
			Found: l.Qty, Result: result, Condition: cond, Note: note})
		if describe(before, *it, nil) != "" || it.Status != before.Status {
			if err := s.saveItem(ctx, it); err != nil {
				return nil, fmt.Errorf("%s: %w", it.Code, err)
			}
		}
		if err := s.log(ctx, "count", "count of "+loc.Name+": "+strings.Join(msg, "; "), actor, it.Code, loc.Code); err != nil {
			return nil, err
		}
	}
	if len(a.Lines) == 0 {
		return nil, bad("Nothing was filled in, so no count was saved.")
	}
	sort.SliceStable(a.Lines, func(i, j int) bool { return a.Lines[i].Result == "missing" && a.Lines[j].Result != "missing" })
	if err := s.T.Put(ctx, a, store.Cond{}); err != nil {
		return nil, err
	}
	return a, nil
}
