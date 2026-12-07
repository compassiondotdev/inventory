package api

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/MicahParks/keyfunc/v3"
	"github.com/golang-jwt/jwt/v5"
)

// Cognito checks the ID tokens the browser gets from the user pool when someone signs in.
// The signing keys come from the pool's public JWKS address and are cached (refreshed hourly,
// and at most every 5 minutes when a token names a key that is not known yet).
type Cognito struct {
	Issuer   string // https://cognito-idp.<region>.amazonaws.com/<pool id>
	ClientID string
	keys     keyfunc.Keyfunc
}

// NewCognito prepares token checks for a user pool and its app client.
func NewCognito(ctx context.Context, region, poolID, clientID string) (*Cognito, error) {
	iss := fmt.Sprintf("https://cognito-idp.%s.amazonaws.com/%s", region, poolID)
	return newCognito(ctx, iss, iss+"/.well-known/jwks.json", clientID)
}

func newCognito(ctx context.Context, issuer, jwksURL, clientID string) (*Cognito, error) {
	if issuer == "" || clientID == "" {
		return nil, errors.New("cognito: pool and client id are required")
	}
	k, err := keyfunc.NewDefaultCtx(ctx, []string{jwksURL})
	if err != nil {
		return nil, err
	}
	return &Cognito{Issuer: issuer, ClientID: clientID, keys: k}, nil
}

// User checks an ID token (signature, issuer, audience, expiry, token use) and returns the name to record
// changes under: the user's name when set, otherwise their email address.
func (c *Cognito) User(tok string) (string, error) {
	claims := jwt.MapClaims{}
	_, err := jwt.ParseWithClaims(tok, claims, c.keys.Keyfunc,
		jwt.WithValidMethods([]string{"RS256"}),
		jwt.WithIssuer(c.Issuer),
		jwt.WithAudience(c.ClientID),
		jwt.WithExpirationRequired(),
		jwt.WithIssuedAt(),
	)
	if err != nil {
		return "", err
	}
	if use, _ := claims["token_use"].(string); use != "id" {
		return "", errors.New("not an ID token")
	}
	name, _ := claims["name"].(string)
	email, _ := claims["email"].(string)
	if n := strings.TrimSpace(name); n != "" {
		return n, nil
	}
	if email == "" {
		return "", errors.New("token has no name or email")
	}
	return email, nil
}
