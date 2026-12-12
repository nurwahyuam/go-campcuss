// Package realtime is an in-process publish/subscribe hub that feeds the
// Server-Sent Events stream.
package realtime

import (
	"encoding/json"
	"sync"

	"gocampcuss/internal/domain"
)

// Event is the envelope sent to clients.
type Event struct {
	Type string `json:"type"`
	Data any    `json:"data,omitempty"`
}

// Client is one connected stream.
type Client struct {
	UserID string
	Role   domain.Role
	Ch     chan []byte
}

// Hub fans events out to connected clients.
type Hub struct {
	mu      sync.RWMutex
	clients map[*Client]struct{}
}

// NewHub creates an empty Hub.
func NewHub() *Hub { return &Hub{clients: map[*Client]struct{}{}} }

// Subscribe registers a client and returns it with a function that unregisters it.
func (h *Hub) Subscribe(userID string, role domain.Role) (*Client, func()) {
	c := &Client{UserID: userID, Role: role, Ch: make(chan []byte, 64)}
	h.mu.Lock()
	h.clients[c] = struct{}{}
	h.mu.Unlock()
	return c, func() {
		h.mu.Lock()
		delete(h.clients, c)
		h.mu.Unlock()
	}
}

func (h *Hub) send(match func(*Client) bool, ev Event) {
	b, err := json.Marshal(ev) // marshal immediately: callers may hold the store lock
	if err != nil {
		return
	}
	h.mu.RLock()
	defer h.mu.RUnlock()
	for c := range h.clients {
		if match(c) {
			select {
			case c.Ch <- b:
			default: // slow consumer: drop
			}
		}
	}
}

// ToUsers delivers ev to every connection of the given users.
func (h *Hub) ToUsers(ev Event, ids ...string) {
	set := map[string]bool{}
	for _, id := range ids {
		if id != "" {
			set[id] = true
		}
	}
	h.send(func(c *Client) bool { return set[c.UserID] }, ev)
}

// ToRole delivers ev to every connection with the given role.
func (h *Hub) ToRole(ev Event, role domain.Role) {
	h.send(func(c *Client) bool { return c.Role == role }, ev)
}
