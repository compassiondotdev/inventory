// Package api is the JSON API the frontend talks to. The same handler runs inside Lambda and in `inventory dev`.
package api

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"inventory/internal/inv"
)

type Server struct {
	S        *inv.Service
	Password string   // shared team password (local dev server); not used when Cognito is set
	Cognito  *Cognito // user pool sign-in (deployed app)
	Origin   string   // allowed browser origin for CORS ("*" = any)
	secret   []byte
	mux      *http.ServeMux
}

const tokenDays = 90

func New(s *inv.Service, password, origin string) *Server {
	sum := sha256.Sum256([]byte("inventory-token|" + password))
	srv := &Server{S: s, Password: password, Origin: origin, secret: sum[:], mux: http.NewServeMux()}
	srv.routes()
	return srv
}

// ------------------------------------------------------------------ plumbing

type ctxKey struct{}

func actor(r *http.Request) string { v, _ := r.Context().Value(ctxKey{}).(string); return v }

func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	o := s.Origin
	if o == "" {
		o = "*"
	}
	h := w.Header()
	h.Set("Access-Control-Allow-Origin", o)
	h.Set("Access-Control-Allow-Headers", "Authorization, Content-Type, X-Actor")
	h.Set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
	h.Set("Access-Control-Max-Age", "86400")
	if o != "*" {
		h.Set("Vary", "Origin")
	}
	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	s.mux.ServeHTTP(w, r)
}

func (s *Server) token(exp time.Time) string {
	e := strconv.FormatInt(exp.Unix(), 10)
	m := hmac.New(sha256.New, s.secret)
	m.Write([]byte(e))
	return e + "." + base64.RawURLEncoding.EncodeToString(m.Sum(nil))
}

func (s *Server) valid(tok string) bool {
	e, _, ok := strings.Cut(tok, ".")
	if !ok {
		return false
	}
	n, err := strconv.ParseInt(e, 10, 64)
	if err != nil || time.Now().Unix() > n {
		return false
	}
	return hmac.Equal([]byte(tok), []byte(s.token(time.Unix(n, 0))))
}

type handler func(w http.ResponseWriter, r *http.Request) (any, error)

// auth wraps a handler: checks the token, finds out who is asking, writes JSON or an error.
// With Cognito the name comes from the signed token; with the dev password, from the X-Actor header.
func (s *Server) auth(h handler) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		tok := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
		var name string
		if s.Cognito != nil {
			n, err := s.Cognito.User(tok)
			if err != nil {
				writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "Please sign in."})
				return
			}
			name = n
		} else {
			if s.Password == "" || !s.valid(tok) {
				writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "Please sign in."})
				return
			}
			name, _ = url.QueryUnescape(r.Header.Get("X-Actor"))
		}
		r = r.WithContext(context.WithValue(r.Context(), ctxKey{}, strings.TrimSpace(name)))
		s.serve(w, r, h)
	}
}

func (s *Server) serve(w http.ResponseWriter, r *http.Request, h handler) {
	out, err := h(w, r)
	var ue inv.UserError
	switch {
	case err == nil:
		if out == nil {
			out = map[string]bool{"ok": true}
		}
		writeJSON(w, http.StatusOK, out)
	case errors.As(err, &ue):
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": ue.Msg})
	case errors.Is(err, inv.ErrNotFound):
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "Not found."})
	case errors.Is(err, inv.ErrChanged):
		writeJSON(w, http.StatusConflict, map[string]string{"error": "Someone else changed this in the meantime. Reload and try again."})
	default:
		log.Printf("ERROR %s %s: %v", r.Method, r.URL.Path, err)
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "Something went wrong on the server: " + err.Error()})
	}
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}

func decode(r *http.Request, v any) error {
	if err := json.NewDecoder(http.MaxBytesReader(nil, r.Body, 1<<20)).Decode(v); err != nil {
		return inv.UserError{Msg: "Could not read the request: " + err.Error()}
	}
	return nil
}

// ------------------------------------------------------------------ routes

func (s *Server) routes() {
	m := s.mux
	m.HandleFunc("GET /api/health", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, 200, map[string]string{"ok": "yes", "time": s.S.Now()})
	})
	m.HandleFunc("POST /api/login", s.login)
	m.HandleFunc("GET /api/bootstrap", s.auth(s.bootstrap))
	m.HandleFunc("GET /api/items/{code}", s.auth(s.itemDetail))
	m.HandleFunc("POST /api/items", s.auth(s.itemCreate))
	m.HandleFunc("PUT /api/items/{code}", s.auth(s.itemUpdate))
	m.HandleFunc("POST /api/items/{code}/action", s.auth(s.itemAction))
	m.HandleFunc("POST /api/bulk", s.auth(s.bulk))
	m.HandleFunc("POST /api/uploads", s.auth(s.uploads))
	m.HandleFunc("POST /api/photos", s.auth(s.photosAdd))
	m.HandleFunc("POST /api/photos/op", s.auth(s.photoOp))
	m.HandleFunc("GET /api/locations/{code}", s.auth(s.locationDetail))
	m.HandleFunc("POST /api/locations", s.auth(s.locationCreate))
	m.HandleFunc("PUT /api/locations/{code}", s.auth(s.locationUpdate))
	m.HandleFunc("DELETE /api/locations/{code}", s.auth(s.locationDelete))
	m.HandleFunc("POST /api/locations/{code}/count", s.auth(s.count))
	m.HandleFunc("GET /api/events", s.auth(s.events))
	m.HandleFunc("POST /api/qr", s.auth(s.qr))
	m.HandleFunc("GET /api/backups", s.auth(s.backups))
	m.HandleFunc("POST /api/backups", s.auth(s.backupNow))
	m.HandleFunc("POST /api/download", s.auth(s.download))
	m.HandleFunc("POST /api/export", s.auth(s.export))
	m.HandleFunc("POST /api/import", s.auth(s.importSlot))
	m.HandleFunc("POST /api/restore", s.auth(s.restore))
	m.HandleFunc("POST /api/photo-url", s.auth(s.photoURL))
}

func (s *Server) login(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Password string `json:"password"`
	}
	_ = json.NewDecoder(http.MaxBytesReader(nil, r.Body, 4096)).Decode(&in)
	if s.Cognito != nil {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "Sign in with your email address."})
		return
	}
	if s.Password == "" || subtle.ConstantTimeCompare([]byte(in.Password), []byte(s.Password)) != 1 {
		time.Sleep(700 * time.Millisecond) // slows down guessing
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "Wrong password."})
		return
	}
	writeJSON(w, 200, map[string]any{"token": s.token(time.Now().AddDate(0, 0, tokenDays))})
}

type bootstrapOut struct {
	Items      []inv.Item     `json:"items"`
	Locations  []inv.Location `json:"locations"`
	Loans      []inv.Loan     `json:"loans"`
	Audits     []inv.Audit    `json:"audits"`
	Events     []inv.Event    `json:"events"`
	LastBackup string         `json:"lastBackup"`
	Today      string         `json:"today"`
	StaleDays  int            `json:"staleDays"`
	Tiers      []inv.Opt      `json:"tiers"`
	Statuses   []inv.Opt      `json:"statuses"`
	Conditions []string       `json:"conditions"`
	Categories []string       `json:"categories"`
}

// bootstrap returns the whole inventory in one go; the browser does the filtering, sorting and views.
func (s *Server) bootstrap(_ http.ResponseWriter, r *http.Request) (any, error) {
	ctx := r.Context()
	out := bootstrapOut{Today: s.S.Today(), StaleDays: s.S.StaleDays, Tiers: inv.Tiers, Statuses: inv.Statuses,
		Conditions: inv.Conditions, Categories: inv.Categories, LastBackup: s.S.LastBackup(ctx)}
	var err error
	if out.Items, err = s.S.Items(ctx); err != nil {
		return nil, err
	}
	if out.Locations, err = s.S.Locations(ctx); err != nil {
		return nil, err
	}
	if out.Loans, err = s.S.Loans(ctx); err != nil {
		return nil, err
	}
	if out.Audits, err = s.S.Audits(ctx); err != nil {
		return nil, err
	}
	if out.Events, err = s.S.Events(ctx, "", 15); err != nil {
		return nil, err
	}
	for i := range out.Items {
		out.Items[i].Photos = s.S.WithURLs(ctx, out.Items[i].Photos)
	}
	for i := range out.Locations {
		out.Locations[i].Photos = s.S.WithURLs(ctx, out.Locations[i].Photos)
	}
	return out, nil
}

func (s *Server) withURLs(r *http.Request, it *inv.Item) *inv.Item {
	if it != nil {
		it.Photos = s.S.WithURLs(r.Context(), it.Photos)
	}
	return it
}

func (s *Server) itemDetail(_ http.ResponseWriter, r *http.Request) (any, error) {
	it, err := s.S.Item(r.Context(), r.PathValue("code"))
	if err != nil {
		return nil, err
	}
	ev, err := s.S.History(r.Context(), it.Code)
	return map[string]any{"item": s.withURLs(r, it), "events": ev}, err
}

func (s *Server) itemCreate(_ http.ResponseWriter, r *http.Request) (any, error) {
	var in inv.ItemInput
	if err := decode(r, &in); err != nil {
		return nil, err
	}
	it, err := s.S.CreateItem(r.Context(), in, actor(r))
	return s.withURLs(r, it), err
}

func (s *Server) itemUpdate(_ http.ResponseWriter, r *http.Request) (any, error) {
	var in inv.ItemInput
	if err := decode(r, &in); err != nil {
		return nil, err
	}
	it, err := s.S.UpdateItem(r.Context(), r.PathValue("code"), in, actor(r))
	return s.withURLs(r, it), err
}

func (s *Server) itemAction(_ http.ResponseWriter, r *http.Request) (any, error) {
	var in inv.ActionInput
	if err := decode(r, &in); err != nil {
		return nil, err
	}
	it, err := s.S.Action(r.Context(), r.PathValue("code"), in, actor(r))
	return map[string]any{"item": s.withURLs(r, it)}, err
}

func (s *Server) bulk(_ http.ResponseWriter, r *http.Request) (any, error) {
	var in struct {
		Codes    []string `json:"codes"`
		Action   string   `json:"action"`
		Location string   `json:"location"`
		Status   string   `json:"status"`
		Set      string   `json:"set"`
	}
	if err := decode(r, &in); err != nil {
		return nil, err
	}
	if len(in.Codes) == 0 {
		return nil, inv.UserError{Msg: "Select at least one item first."}
	}
	n, err := s.S.Bulk(r.Context(), in.Codes, in.Action, in.Location, in.Status, in.Set, actor(r))
	return map[string]int{"changed": n}, err
}

func (s *Server) uploads(_ http.ResponseWriter, r *http.Request) (any, error) {
	var in struct {
		Owner string   `json:"owner"`
		Types []string `json:"types"`
	}
	if err := decode(r, &in); err != nil {
		return nil, err
	}
	return s.S.PrepareUploads(r.Context(), in.Owner, in.Types)
}

func (s *Server) photosAdd(_ http.ResponseWriter, r *http.Request) (any, error) {
	var in struct {
		Owner  string      `json:"owner"`
		Photos []inv.Photo `json:"photos"`
	}
	if err := decode(r, &in); err != nil {
		return nil, err
	}
	return nil, s.S.AddPhotos(r.Context(), in.Owner, in.Photos, actor(r))
}

func (s *Server) photoOp(_ http.ResponseWriter, r *http.Request) (any, error) {
	var in struct {
		Owner, Key, Op, Caption string
	}
	if err := decode(r, &in); err != nil {
		return nil, err
	}
	return nil, s.S.PhotoOp(r.Context(), in.Owner, in.Key, in.Op, in.Caption, actor(r))
}

func (s *Server) photoURL(_ http.ResponseWriter, r *http.Request) (any, error) {
	var in struct{ Key string }
	if err := decode(r, &in); err != nil {
		return nil, err
	}
	if !strings.HasPrefix(in.Key, "photos/") {
		return nil, inv.ErrNotFound
	}
	u, err := s.S.B.PresignGet(r.Context(), in.Key, "")
	return map[string]string{"url": u}, err
}

func (s *Server) locationDetail(_ http.ResponseWriter, r *http.Request) (any, error) {
	l, err := s.S.Location(r.Context(), r.PathValue("code"))
	if err != nil {
		return nil, err
	}
	ev, err := s.S.History(r.Context(), l.Code)
	return map[string]any{"events": ev}, err
}

func (s *Server) locationCreate(_ http.ResponseWriter, r *http.Request) (any, error) {
	var in inv.LocationInput
	if err := decode(r, &in); err != nil {
		return nil, err
	}
	return s.S.CreateLocation(r.Context(), in, actor(r))
}

func (s *Server) locationUpdate(_ http.ResponseWriter, r *http.Request) (any, error) {
	var in inv.LocationInput
	if err := decode(r, &in); err != nil {
		return nil, err
	}
	return s.S.UpdateLocation(r.Context(), r.PathValue("code"), in, actor(r))
}

func (s *Server) locationDelete(_ http.ResponseWriter, r *http.Request) (any, error) {
	return nil, s.S.DeleteLocation(r.Context(), r.PathValue("code"), actor(r))
}

func (s *Server) count(_ http.ResponseWriter, r *http.Request) (any, error) {
	var in inv.CountInput
	if err := decode(r, &in); err != nil {
		return nil, err
	}
	return s.S.Count(r.Context(), r.PathValue("code"), in, actor(r))
}

func (s *Server) events(_ http.ResponseWriter, r *http.Request) (any, error) {
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	if limit <= 0 || limit > 1000 {
		limit = 200
	}
	return s.S.Events(r.Context(), r.URL.Query().Get("before"), limit)
}

func (s *Server) qr(_ http.ResponseWriter, r *http.Request) (any, error) {
	var in struct {
		Texts []string `json:"texts"`
	}
	if err := decode(r, &in); err != nil {
		return nil, err
	}
	if len(in.Texts) > 500 {
		return nil, inv.UserError{Msg: "At most 500 labels at a time."}
	}
	out := make([]string, len(in.Texts))
	for i, t := range in.Texts {
		svg, err := inv.QRSVG(t)
		if err != nil {
			return nil, err
		}
		out[i] = svg
	}
	return map[string][]string{"svgs": out}, nil
}

func (s *Server) backups(_ http.ResponseWriter, r *http.Request) (any, error) {
	objs, err := s.S.ListBackups(r.Context())
	return map[string]any{"files": objs, "lastBackup": s.S.LastBackup(r.Context()), "bucket": s.S.Bucket}, err
}

func (s *Server) backupNow(_ http.ResponseWriter, r *http.Request) (any, error) {
	day, err := s.S.RunBackup(r.Context())
	return map[string]string{"day": day}, err
}

func (s *Server) download(_ http.ResponseWriter, r *http.Request) (any, error) {
	var in struct{ Key string }
	if err := decode(r, &in); err != nil {
		return nil, err
	}
	u, err := s.S.DownloadURL(r.Context(), in.Key)
	return map[string]string{"url": u}, err
}

func (s *Server) export(_ http.ResponseWriter, r *http.Request) (any, error) {
	var in struct {
		AppURL string `json:"appUrl"`
	}
	_ = decode(r, &in)
	u, err := s.S.Export(r.Context(), in.AppURL)
	return map[string]string{"url": u}, err
}

func (s *Server) importSlot(_ http.ResponseWriter, r *http.Request) (any, error) {
	return s.S.PrepareImport(r.Context())
}

func (s *Server) restore(_ http.ResponseWriter, r *http.Request) (any, error) {
	var in struct{ Key string }
	if err := decode(r, &in); err != nil {
		return nil, err
	}
	return s.S.RestoreKey(r.Context(), in.Key, actor(r))
}
