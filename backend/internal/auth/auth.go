// Package auth provides password hashing, JWT (HS256) tokens, a small rate
// limiter and one-time tickets for the realtime stream. It uses only the
// standard library.
package auth

import (
	"crypto/hmac"
	"crypto/pbkdf2"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"gocampcuss/internal/domain"
)

const pbkdf2Iter = 120000

// HashPassword returns a salted PBKDF2-SHA256 hash in the form pbkdf2$iter$salt$key.
func HashPassword(pw string) string {
	salt := make([]byte, 16)
	_, _ = rand.Read(salt)
	key, _ := pbkdf2.Key(sha256.New, pw, salt, pbkdf2Iter, 32)
	return fmt.Sprintf("pbkdf2$%d$%s$%s", pbkdf2Iter,
		base64.RawStdEncoding.EncodeToString(salt), base64.RawStdEncoding.EncodeToString(key))
}

// CheckPassword verifies pw against a hash made by HashPassword (constant time).
func CheckPassword(pw, enc string) bool {
	parts := strings.Split(enc, "$")
	if len(parts) != 4 || parts[0] != "pbkdf2" {
		return false
	}
	iter, err := strconv.Atoi(parts[1])
	if err != nil || iter < 1000 || iter > 5_000_000 {
		return false
	}
	salt, err1 := base64.RawStdEncoding.DecodeString(parts[2])
	want, err2 := base64.RawStdEncoding.DecodeString(parts[3])
	if err1 != nil || err2 != nil {
		return false
	}
	got, err := pbkdf2.Key(sha256.New, pw, salt, iter, len(want))
	if err != nil {
		return false
	}
	return subtle.ConstantTimeCompare(got, want) == 1
}

// ---- minimal HS256 JWT ----

// Claims is the JWT payload.
type Claims struct {
	Sub  string      `json:"sub"`
	Role domain.Role `json:"role"`
	Iat  int64       `json:"iat"`
	Exp  int64       `json:"exp"`
}

var b64 = base64.RawURLEncoding

// SignToken creates a signed JWT.
func SignToken(secret string, c Claims) string {
	h := b64.EncodeToString([]byte(`{"alg":"HS256","typ":"JWT"}`))
	pb, _ := json.Marshal(c)
	p := b64.EncodeToString(pb)
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(h + "." + p))
	return h + "." + p + "." + b64.EncodeToString(mac.Sum(nil))
}

// ParseToken validates the signature and expiry and returns the claims.
func ParseToken(secret, tok string) (*Claims, error) {
	parts := strings.Split(tok, ".")
	if len(parts) != 3 {
		return nil, errors.New("bad token")
	}
	hb, err := b64.DecodeString(parts[0])
	if err != nil {
		return nil, errors.New("bad token")
	}
	var hdr struct {
		Alg string `json:"alg"`
	}
	if json.Unmarshal(hb, &hdr) != nil || hdr.Alg != "HS256" {
		return nil, errors.New("bad alg")
	}
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(parts[0] + "." + parts[1]))
	sig, err := b64.DecodeString(parts[2])
	if err != nil || !hmac.Equal(sig, mac.Sum(nil)) {
		return nil, errors.New("bad signature")
	}
	pb, err := b64.DecodeString(parts[1])
	if err != nil {
		return nil, errors.New("bad token")
	}
	var c Claims
	if json.Unmarshal(pb, &c) != nil {
		return nil, errors.New("bad token")
	}
	if time.Now().Unix() > c.Exp {
		return nil, errors.New("expired")
	}
	return &c, nil
}

// ---- simple per-key rate limiter ----

// Limiter allows at most max events per key within a sliding window.
type Limiter struct {
	mu   sync.Mutex
	hits map[string][]time.Time
	max  int
	win  time.Duration
}

// NewLimiter creates a Limiter.
func NewLimiter(max int, win time.Duration) *Limiter {
	return &Limiter{hits: map[string][]time.Time{}, max: max, win: win}
}

// Allow records a hit for key and reports whether it is within the limit.
func (l *Limiter) Allow(key string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := time.Now()
	cut := now.Add(-l.win)
	kept := l.hits[key][:0]
	for _, t := range l.hits[key] {
		if t.After(cut) {
			kept = append(kept, t)
		}
	}
	if len(kept) >= l.max {
		l.hits[key] = kept
		return false
	}
	l.hits[key] = append(kept, now)
	if len(l.hits) > 5000 { // crude cleanup
		for k, v := range l.hits {
			if len(v) == 0 || v[len(v)-1].Before(cut) {
				delete(l.hits, k)
			}
		}
	}
	return true
}

// ClientIP returns the remote host of the request.
func ClientIP(r *http.Request) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}

// ---- one-time tickets ----

// TicketStore issues short-lived single-use tickets so EventSource (which
// cannot send headers) never needs the JWT in a URL.
type TicketStore struct {
	mu sync.Mutex
	m  map[string]ticket
}

type ticket struct {
	uid string
	exp time.Time
}

// NewTicketStore creates an empty TicketStore.
func NewTicketStore() *TicketStore { return &TicketStore{m: map[string]ticket{}} }

// Issue creates a ticket valid for 30 seconds.
func (t *TicketStore) Issue(userID string) string {
	b := make([]byte, 24)
	_, _ = rand.Read(b)
	k := b64.EncodeToString(b)
	t.mu.Lock()
	defer t.mu.Unlock()
	now := time.Now()
	for kk, v := range t.m {
		if now.After(v.exp) {
			delete(t.m, kk)
		}
	}
	t.m[k] = ticket{userID, now.Add(30 * time.Second)}
	return k
}

// Redeem consumes a ticket and returns the user it was issued for.
func (t *TicketStore) Redeem(k string) (string, bool) {
	t.mu.Lock()
	defer t.mu.Unlock()
	v, ok := t.m[k]
	if !ok {
		return "", false
	}
	delete(t.m, k)
	if time.Now().After(v.exp) {
		return "", false
	}
	return v.uid, true
}
