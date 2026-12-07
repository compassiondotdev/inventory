package inv

import (
	"context"
	"strings"
	"testing"
	"time"

	"inventory/internal/store"
)

func testService(t *testing.T) *Service {
	tbl, err := store.NewMemTable("")
	if err != nil {
		t.Fatal(err)
	}
	return &Service{T: tbl, B: &store.DirBlobs{Dir: t.TempDir(), BaseURL: "http://x"}, Zone: time.UTC, StaleDays: 365}
}

func TestSets(t *testing.T) {
	ctx := context.Background()
	s := testService(t)
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	room, err := s.CreateLocation(ctx, LocationInput{Name: "Storage room", Kind: "room"}, "t")
	must(err)
	hall, err := s.CreateLocation(ctx, LocationInput{Name: "Hall", Kind: "room"}, "t")
	must(err)
	two := 2
	a, err := s.CreateItem(ctx, ItemInput{Tier: "asset", Name: "Speaker", Location: room.Code}, "t")
	must(err)
	b, err := s.CreateItem(ctx, ItemInput{Tier: "asset", Name: "Speaker", Location: room.Code}, "t")
	must(err)
	cab, err := s.CreateItem(ctx, ItemInput{Tier: "bulk", Name: "Speaker cable", Quantity: &two, Location: room.Code}, "t")
	must(err)
	set, err := s.CreateItem(ctx, ItemInput{Tier: "set", Name: "Speaker pair", Quantity: &two, Serial: "x"}, "t")
	must(err)
	if set.Code != "S-001" || set.Quantity != nil || set.Serial != "" {
		t.Fatalf("set created as %+v", set)
	}

	n, err := s.Bulk(ctx, []string{a.Code, b.Code, cab.Code}, "join", "", "", set.Code, "t")
	must(err)
	if n != 3 {
		t.Fatalf("joined %d", n)
	}
	if set, _ = s.Item(ctx, set.Code); set.Location != room.Code {
		t.Fatalf("empty set should take its first member's place, got %q", set.Location)
	}
	if _, err := s.Action(ctx, set.Code, ActionInput{Kind: "join", Set: set.Code}, "t"); err == nil {
		t.Fatal("a set joined itself")
	}
	if _, err := s.Action(ctx, a.Code, ActionInput{Kind: "join", Set: a.Code}, "t"); err == nil {
		t.Fatal("joined an item that is not a set")
	}

	// moving, counting and lending the set does it to every member
	_, err = s.Action(ctx, set.Code, ActionInput{Kind: "move", Location: hall.Code}, "t")
	must(err)
	_, err = s.Action(ctx, set.Code, ActionInput{Kind: "check"}, "t")
	must(err)
	_, err = s.Action(ctx, set.Code, ActionInput{Kind: "loan", Borrower: "Youth group"}, "t")
	must(err)
	for _, c := range []string{set.Code, a.Code, b.Code, cab.Code} {
		it, _ := s.Item(ctx, c)
		if it.Location != hall.Code || it.LastChecked == "" {
			t.Errorf("%s not moved/checked: %+v", c, it)
		}
	}
	if it, _ := s.Item(ctx, cab.Code); it.OnLoan != 2 {
		t.Errorf("bulk member should be lent in full, on loan %d", it.OnLoan)
	}
	hist, _ := s.History(ctx, a.Code)
	if len(hist) == 0 || !strings.Contains(hist[0].Summary, "with set S-001") {
		t.Errorf("member history: %+v", hist)
	}
	_, err = s.Action(ctx, set.Code, ActionInput{Kind: "return"}, "t")
	must(err)
	loans, _ := s.Loans(ctx)
	for _, l := range loans {
		if l.Returned == "" {
			t.Errorf("loan still open: %+v", l)
		}
	}

	// leaving, then deleting the set keeps the members
	_, err = s.Action(ctx, cab.Code, ActionInput{Kind: "join"}, "t")
	must(err)
	if m, _ := s.Members(ctx, set.Code); len(m) != 2 {
		t.Fatalf("members after leaving: %d", len(m))
	}
	_, err = s.Action(ctx, set.Code, ActionInput{Kind: "delete", Confirm: set.Code}, "t")
	must(err)
	for _, c := range []string{a.Code, b.Code} {
		it, err := s.Item(ctx, c)
		if err != nil || it.Set != "" {
			t.Errorf("%s after set deleted: %+v %v", c, it, err)
		}
	}
}
