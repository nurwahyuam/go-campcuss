package auth

import (
	"strings"
	"testing"
	"time"

	"gocampcuss/internal/domain"
)

func TestPasswordHash(t *testing.T) {
	h := HashPassword("rahasia-123")
	if !CheckPassword("rahasia-123", h) {
		t.Fatal("correct password rejected")
	}
	if CheckPassword("salah", h) {
		t.Fatal("wrong password accepted")
	}
	if CheckPassword("x", "garbage") || CheckPassword("x", "") {
		t.Fatal("malformed hash must not validate")
	}
	if HashPassword("a") == HashPassword("a") {
		t.Fatal("hashes must be salted")
	}
}

func TestTokenRoundTrip(t *testing.T) {
	now := time.Now()
	tok := SignToken("secret", Claims{Sub: "u1", Role: domain.RoleDriver, Iat: now.Unix(), Exp: now.Add(time.Hour).Unix()})
	c, err := ParseToken("secret", tok)
	if err != nil || c.Sub != "u1" || c.Role != domain.RoleDriver {
		t.Fatalf("round trip failed: %v %+v", err, c)
	}
	if _, err := ParseToken("other-secret", tok); err == nil {
		t.Fatal("token verified with the wrong secret")
	}
	parts := strings.Split(tok, ".")
	if _, err := ParseToken("secret", parts[0]+"."+parts[1]+".AAAA"); err == nil {
		t.Fatal("tampered signature accepted")
	}
	expired := SignToken("secret", Claims{Sub: "u1", Exp: now.Add(-time.Minute).Unix()})
	if _, err := ParseToken("secret", expired); err == nil {
		t.Fatal("expired token accepted")
	}
	none := "eyJhbGciOiJub25lIiwidHlwIjoiSldUIn0." + parts[1] + "."
	if _, err := ParseToken("secret", none); err == nil {
		t.Fatal(`alg "none" token accepted`)
	}
}

func TestLimiter(t *testing.T) {
	l := NewLimiter(3, time.Minute)
	for i := 0; i < 3; i++ {
		if !l.Allow("ip") {
			t.Fatalf("hit %d should be allowed", i)
		}
	}
	if l.Allow("ip") {
		t.Fatal("4th hit should be blocked")
	}
	if !l.Allow("other") {
		t.Fatal("limits are per key")
	}
}

func TestTicketsAreSingleUse(t *testing.T) {
	ts := NewTicketStore()
	k := ts.Issue("u1")
	if id, ok := ts.Redeem(k); !ok || id != "u1" {
		t.Fatal("valid ticket rejected")
	}
	if _, ok := ts.Redeem(k); ok {
		t.Fatal("ticket reused")
	}
	if _, ok := ts.Redeem("nope"); ok {
		t.Fatal("unknown ticket accepted")
	}
}
