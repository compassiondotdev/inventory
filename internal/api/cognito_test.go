package api

import (
	"context"
	"crypto/rand"
	"crypto/rsa"
	"encoding/base64"
	"encoding/json"
	"math/big"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

// A fake user pool: an RSA key, its JWKS on a local server, and tokens signed with it.
type fakePool struct {
	key *rsa.PrivateKey
	iss string
	srv *httptest.Server
}

func newFakePool(t *testing.T) *fakePool {
	k, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	p := &fakePool{key: k}
	p.srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b64 := base64.RawURLEncoding.EncodeToString
		_ = json.NewEncoder(w).Encode(map[string]any{"keys": []map[string]string{{
			"kty": "RSA", "alg": "RS256", "use": "sig", "kid": "k1",
			"n": b64(k.N.Bytes()), "e": b64(big.NewInt(int64(k.E)).Bytes()),
		}}})
	}))
	t.Cleanup(p.srv.Close)
	p.iss = p.srv.URL + "/eu-west-1_TEST"
	return p
}

func (p *fakePool) token(t *testing.T, claims jwt.MapClaims, key *rsa.PrivateKey) string {
	base := jwt.MapClaims{"iss": p.iss, "aud": "client-1", "token_use": "id", "email": "sam@example.org",
		"iat": time.Now().Unix(), "exp": time.Now().Add(time.Hour).Unix()}
	for k, v := range claims {
		if v == nil {
			delete(base, k)
		} else {
			base[k] = v
		}
	}
	tok := jwt.NewWithClaims(jwt.SigningMethodRS256, base)
	tok.Header["kid"] = "k1"
	s, err := tok.SignedString(key)
	if err != nil {
		t.Fatal(err)
	}
	return s
}

func TestCognitoTokens(t *testing.T) {
	p := newFakePool(t)
	c, err := newCognito(context.Background(), p.iss, p.srv.URL+"/jwks.json", "client-1")
	if err != nil {
		t.Fatal(err)
	}
	other, _ := rsa.GenerateKey(rand.Reader, 2048)
	ok := []struct {
		claims jwt.MapClaims
		want   string
	}{
		{jwt.MapClaims{"name": "Sam de Vries"}, "Sam de Vries"},
		{jwt.MapClaims{"name": "  "}, "sam@example.org"},
	}
	for _, tc := range ok {
		if got, err := c.User(p.token(t, tc.claims, p.key)); err != nil || got != tc.want {
			t.Errorf("%v: got %q, %v; want %q", tc.claims, got, err, tc.want)
		}
	}
	bad := map[string]string{
		"expired":        p.token(t, jwt.MapClaims{"exp": time.Now().Add(-time.Minute).Unix()}, p.key),
		"no expiry":      p.token(t, jwt.MapClaims{"exp": nil}, p.key),
		"other client":   p.token(t, jwt.MapClaims{"aud": "client-2"}, p.key),
		"other pool":     p.token(t, jwt.MapClaims{"iss": p.srv.URL + "/eu-west-1_OTHER"}, p.key),
		"access token":   p.token(t, jwt.MapClaims{"token_use": "access"}, p.key),
		"wrong key":      p.token(t, nil, other),
		"no name, email": p.token(t, jwt.MapClaims{"email": nil}, p.key),
		"garbage":        "abc.def.ghi",
		"empty":          "",
	}
	for name, tok := range bad {
		if u, err := c.User(tok); err == nil {
			t.Errorf("%s: accepted as %q", name, u)
		}
	}
	// "none" algorithm must never pass
	none, _ := jwt.NewWithClaims(jwt.SigningMethodNone, jwt.MapClaims{"iss": p.iss, "aud": "client-1", "token_use": "id",
		"email": "x@y", "exp": time.Now().Add(time.Hour).Unix()}).SignedString(jwt.UnsafeAllowNoneSignatureType)
	if _, err := c.User(none); err == nil {
		t.Error("alg=none accepted")
	}
}

func TestServerWithCognito(t *testing.T) {
	p := newFakePool(t)
	c, err := newCognito(context.Background(), p.iss, p.srv.URL+"/jwks.json", "client-1")
	if err != nil {
		t.Fatal(err)
	}
	s := testServer(t)
	s.Cognito = c
	// the dev password no longer works, and its tokens are refused
	if r := call(t, s, "POST", "/api/login", `{"password":"secret-pw"}`, ""); r.StatusCode == 200 {
		t.Fatalf("password login still works: %s", r.Body)
	}
	if r := call(t, s, "GET", "/api/bootstrap", "", s.token(time.Now().Add(time.Hour))); r.StatusCode != 401 {
		t.Fatalf("password token accepted: %d", r.StatusCode)
	}
	tok := p.token(t, jwt.MapClaims{"name": "Sam de Vries"}, p.key)
	if r := call(t, s, "POST", "/api/locations", `{"name":"Stage","kind":"room"}`, tok); r.StatusCode != 200 {
		t.Fatalf("location: %d %s", r.StatusCode, r.Body)
	}
	// the name comes from the token, not from the X-Actor header the browser sends ("Lam Bda" in call())
	r := call(t, s, "GET", "/api/events", "", tok)
	if r.StatusCode != 200 || !strings.Contains(r.Body, `"actor":"Sam de Vries"`) || strings.Contains(r.Body, "Lam Bda") {
		t.Fatalf("events: %d %s", r.StatusCode, r.Body)
	}
}
