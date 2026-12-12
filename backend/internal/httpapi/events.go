package httpapi

import (
	"net/http"
	"time"

	"gocampcuss/internal/domain"
)

func (a *Server) handleTicket(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, 200, map[string]string{"ticket": a.tickets.Issue(uid(r))})
}

// handleEvents streams realtime events to the client using Server-Sent Events.
func (a *Server) handleEvents(w http.ResponseWriter, r *http.Request) {
	userID, ok := a.tickets.Redeem(r.URL.Query().Get("ticket"))
	if !ok {
		writeErr(w, 401, "Tiket realtime tidak valid")
		return
	}
	a.s.Mu.RLock()
	u := a.s.DB.Users[userID]
	var role domain.Role
	if u != nil {
		role = u.Role
	}
	a.s.Mu.RUnlock()
	if u == nil {
		writeErr(w, 401, "Akun tidak ditemukan")
		return
	}
	fl, ok := w.(http.Flusher)
	if !ok {
		writeErr(w, 500, "streaming tidak didukung")
		return
	}
	_ = http.NewResponseController(w).SetWriteDeadline(time.Time{})

	h := w.Header()
	h.Set("Content-Type", "text/event-stream")
	h.Set("Cache-Control", "no-cache, no-transform")
	h.Set("Connection", "keep-alive")
	h.Set("X-Accel-Buffering", "no")
	w.WriteHeader(200)

	c, unsubscribe := a.hub.Subscribe(userID, role)
	defer unsubscribe()

	_, _ = w.Write([]byte("retry: 3000\n\n"))
	_, _ = w.Write([]byte("data: {\"type\":\"hello\"}\n\n"))
	fl.Flush()

	tick := time.NewTicker(20 * time.Second)
	defer tick.Stop()
	for {
		select {
		case <-r.Context().Done():
			return
		case b := <-c.Ch:
			_, _ = w.Write([]byte("data: "))
			_, _ = w.Write(b)
			_, _ = w.Write([]byte("\n\n"))
			fl.Flush()
		case <-tick.C:
			_, _ = w.Write([]byte(": ping\n\n"))
			fl.Flush()
		}
	}
}
