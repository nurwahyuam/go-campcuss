package httpapi

import (
	"sync"

	"gocampcuss/internal/geo"
)

const (
	trailMinStepKm = 0.005 // ignore GPS jitter below 5 m
	trailMaxPoints = 3000  // hard cap per order (about 10 h at one point per 12 s)
)

// trailStore keeps the GPS breadcrumbs a driver leaves while serving an order.
// It lives in memory only: trails are for live tracking and are lost on restart.
type trailStore struct {
	mu  sync.Mutex
	pts map[string][][2]float64
}

func newTrailStore() *trailStore { return &trailStore{pts: map[string][][2]float64{}} }

// add appends a point unless it is within trailMinStepKm of the previous one.
func (t *trailStore) add(orderID string, lat, lng float64) {
	t.mu.Lock()
	defer t.mu.Unlock()
	cur := t.pts[orderID]
	if n := len(cur); n > 0 {
		if geo.Haversine(cur[n-1][0], cur[n-1][1], lat, lng) < trailMinStepKm {
			return
		}
		if n >= trailMaxPoints {
			return
		}
	}
	t.pts[orderID] = append(cur, [2]float64{geo.RoundTo(lat, 6), geo.RoundTo(lng, 6)})
}

// clear forgets the trail of one order.
func (t *trailStore) clear(orderID string) {
	t.mu.Lock()
	defer t.mu.Unlock()
	delete(t.pts, orderID)
}

// get returns a copy of the trail (nil when there is none).
func (t *trailStore) get(orderID string) [][2]float64 {
	t.mu.Lock()
	defer t.mu.Unlock()
	cur := t.pts[orderID]
	if len(cur) == 0 {
		return nil
	}
	return append([][2]float64(nil), cur...)
}

// prune drops the trails of orders for which keep returns false.
func (t *trailStore) prune(keep func(orderID string) bool) {
	t.mu.Lock()
	defer t.mu.Unlock()
	for id := range t.pts {
		if !keep(id) {
			delete(t.pts, id)
		}
	}
}
