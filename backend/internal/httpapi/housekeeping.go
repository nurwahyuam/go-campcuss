package httpapi

import (
	"context"
	"log"
	"time"

	"gocampcuss/internal/domain"
)

// RunHousekeeping periodically cancels unmatched orders and takes stale drivers
// offline. It returns when ctx is cancelled.
func (a *Server) RunHousekeeping(ctx context.Context) {
	t := time.NewTicker(10 * time.Second)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			a.housekeepingOnce()
		}
	}
}

func (a *Server) housekeepingOnce() {
	a.s.Mu.Lock()
	defer a.s.Mu.Unlock()
	timeout := time.Duration(a.settings().SearchTimeoutSec) * time.Second
	n := 0
	for _, o := range a.s.DB.Orders {
		if o.Status == domain.StSearching && time.Since(o.CreatedAt) > timeout {
			a.cancelLocked(o, "system", "Belum ada driver yang menerima pesanan. Silakan coba lagi.")
			a.notifyLocked(o.CustomerID, "Pesanan dibatalkan", "Belum ada driver tersedia di sekitar kamu.", "error")
			n++
		}
	}
	// drivers who stopped sending location go offline (unless on a trip)
	for _, u := range a.s.DB.Users {
		if u.Role == domain.RoleDriver && u.Online && u.ActiveOrder == "" && time.Since(u.LocUpdated) > 15*time.Minute {
			u.Online = false
			n++
		}
	}
	// chats live only while their order is active
	a.chats.prune(func(id string) bool {
		o := a.s.DB.Orders[id]
		return o != nil && isActive(o.Status)
	})
	// keep trails of active orders and of orders finished within the last 24 h
	a.trails.prune(func(id string) bool {
		o := a.s.DB.Orders[id]
		return o != nil && (isActive(o.Status) || time.Since(o.CreatedAt) < 24*time.Hour)
	})
	if n > 0 {
		a.s.MarkDirty()
		log.Printf("housekeeping changed %d items", n)
	}
}
