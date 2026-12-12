package httpapi

import (
	"context"
	"log"
	"net/http"
	"strings"
	"time"

	"gocampcuss/internal/auth"
	"gocampcuss/internal/domain"
)

type ctxKey int

const userKey ctxKey = 1

// uid returns the authenticated user's id from the request context.
func uid(r *http.Request) string { return r.Context().Value(userKey).(string) }

// authed wraps a handler: validates the bearer token, loads the fresh user and checks the role.
func (a *Server) authed(roles ...domain.Role) func(http.HandlerFunc) http.HandlerFunc {
	return func(next http.HandlerFunc) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			h := r.Header.Get("Authorization")
			tok := strings.TrimPrefix(h, "Bearer ")
			if tok == "" || tok == h {
				writeErr(w, 401, "Silakan login terlebih dahulu")
				return
			}
			c, err := auth.ParseToken(a.s.DB.JWTSecret, tok)
			if err != nil {
				writeErr(w, 401, "Sesi tidak valid, silakan login ulang")
				return
			}
			a.s.Mu.RLock()
			u := a.s.DB.Users[c.Sub]
			var snap domain.User
			if u != nil {
				snap = *u
			}
			a.s.Mu.RUnlock()
			if u == nil {
				writeErr(w, 401, "Akun tidak ditemukan")
				return
			}
			if snap.Status == "suspended" {
				writeErr(w, 403, "Akun ditangguhkan. Hubungi admin.")
				return
			}
			if len(roles) > 0 {
				ok := false
				for _, rr := range roles {
					if rr == snap.Role {
						ok = true
					}
				}
				if !ok {
					writeErr(w, 403, "Anda tidak punya akses ke fitur ini")
					return
				}
			}
			next(w, r.WithContext(context.WithValue(r.Context(), userKey, snap.ID)))
		}
	}
}

// withCommon adds security headers, CORS for /api and request logging.
func withCommon(origin string, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("X-Frame-Options", "DENY")
		h.Set("Referrer-Policy", "strict-origin-when-cross-origin")
		if strings.HasPrefix(r.URL.Path, "/api/") {
			h.Set("Access-Control-Allow-Origin", origin)
			h.Set("Access-Control-Allow-Headers", "Authorization, Content-Type")
			h.Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
			h.Set("Vary", "Origin")
			h.Set("Cache-Control", "no-store")
			if r.Method == http.MethodOptions {
				w.WriteHeader(http.StatusNoContent)
				return
			}
		}
		start := time.Now()
		next.ServeHTTP(w, r)
		if strings.HasPrefix(r.URL.Path, "/api/") && !strings.HasPrefix(r.URL.Path, "/api/events") && !strings.HasPrefix(r.URL.Path, "/api/driver/location") {
			log.Printf("%s %s %s", r.Method, r.URL.Path, time.Since(start).Round(time.Millisecond))
		}
	})
}
