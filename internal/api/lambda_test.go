package api

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/aws/aws-lambda-go/events"

	"inventory/internal/inv"
	"inventory/internal/store"
)

func testServer(t *testing.T) *Server {
	tbl, err := store.NewMemTable("")
	if err != nil {
		t.Fatal(err)
	}
	svc := &inv.Service{T: tbl, B: &store.DirBlobs{Dir: t.TempDir(), BaseURL: "http://x"}, Zone: time.UTC, StaleDays: 365}
	return New(svc, "secret-pw", "https://inv.example")
}

func call(t *testing.T, s *Server, method, path, body, token string) events.LambdaFunctionURLResponse {
	ev := events.LambdaFunctionURLRequest{RawPath: path, Body: body, Headers: map[string]string{"content-type": "application/json", "x-actor": "Lam%20Bda"}}
	ev.RequestContext.HTTP.Method = method
	if token != "" {
		ev.Headers["authorization"] = "Bearer " + token
	}
	resp, err := HandleURL(context.Background(), s, ev)
	if err != nil {
		t.Fatal(err)
	}
	return resp
}

func TestFunctionURLRoundTrip(t *testing.T) {
	s := testServer(t)
	if r := call(t, s, "OPTIONS", "/api/items", "", ""); r.StatusCode != 204 || r.Headers["Access-Control-Allow-Origin"] != "https://inv.example" {
		t.Fatalf("preflight: %d %v", r.StatusCode, r.Headers)
	}
	if r := call(t, s, "GET", "/api/bootstrap", "", ""); r.StatusCode != 401 {
		t.Fatalf("expected 401, got %d", r.StatusCode)
	}
	if r := call(t, s, "POST", "/api/login", `{"password":"wrong"}`, ""); r.StatusCode != 401 {
		t.Fatalf("wrong password accepted")
	}
	r := call(t, s, "POST", "/api/login", `{"password":"secret-pw"}`, "")
	var login struct{ Token string }
	_ = json.Unmarshal([]byte(r.Body), &login)
	if login.Token == "" {
		t.Fatalf("no token: %s", r.Body)
	}
	if r := call(t, s, "POST", "/api/locations", `{"name":"Storage room","kind":"room"}`, login.Token); r.StatusCode != 200 {
		t.Fatalf("location: %d %s", r.StatusCode, r.Body)
	}
	r = call(t, s, "POST", "/api/items", `{"tier":"asset","name":"Shure SM58","location":"L-01"}`, login.Token)
	if r.StatusCode != 200 || !strings.Contains(r.Body, `"code":"A-001"`) || !strings.Contains(r.Body, `"quantity":1`) {
		t.Fatalf("create: %d %s", r.StatusCode, r.Body)
	}
	r = call(t, s, "GET", "/api/items/A-001", "", login.Token)
	if !strings.Contains(r.Body, `"actor":"Lam Bda"`) {
		t.Fatalf("actor not recorded: %s", r.Body)
	}
	if r := call(t, s, "GET", "/api/bootstrap", "", login.Token+"x"); r.StatusCode != 401 {
		t.Fatalf("tampered token accepted")
	}
	// the daily backup runs through the same service
	day, err := s.S.RunBackup(context.Background())
	if err != nil || day == "" {
		t.Fatalf("backup: %v", err)
	}
	objs, _ := s.S.ListBackups(context.Background())
	if len(objs) != 5 {
		t.Fatalf("expected 5 backup files (daily, monthly, latest), got %d", len(objs))
	}
}
