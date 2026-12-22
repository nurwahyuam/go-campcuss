package httpapi

import (
	"net/http"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"gocampcuss/internal/domain"
	"gocampcuss/internal/geo"
	"gocampcuss/internal/realtime"
	"gocampcuss/internal/store"
)

const (
	chatMaxText     = 500
	chatMaxMessages = 150 // per order
	chatMaxImages   = 15  // per order, keeps memory small
	chatMaxPerMin   = 20  // per sender
)

// chatMsg is one message in an order's chat room.
type chatMsg struct {
	ID       string    `json:"id"`
	OrderID  string    `json:"order_id"`
	From     string    `json:"from"` // sender user id
	FromRole string    `json:"from_role"`
	Kind     string    `json:"kind"` // text | image | location
	Text     string    `json:"text,omitempty"`
	Image    string    `json:"image,omitempty"` // data URL, never written to disk
	Lat      float64   `json:"lat,omitempty"`
	Lng      float64   `json:"lng,omitempty"`
	Acc      float64   `json:"acc,omitempty"` // location accuracy in meters
	At       time.Time `json:"at"`
}

type chatRoom struct {
	msgs   []chatMsg
	images int
	read   map[string]int // user id -> number of messages already read
}

// chatStore keeps order chats in memory only. A room is deleted as soon as its order
// ends, so photos and messages are never stored on disk or in the database.
type chatStore struct {
	mu    sync.Mutex
	rooms map[string]*chatRoom
}

func newChatStore() *chatStore { return &chatStore{rooms: map[string]*chatRoom{}} }

func (c *chatStore) room(orderID string) *chatRoom {
	r := c.rooms[orderID]
	if r == nil {
		r = &chatRoom{read: map[string]int{}}
		c.rooms[orderID] = r
	}
	return r
}

// add appends m, or returns a user-facing reason why it was refused.
func (c *chatStore) add(m chatMsg) (chatMsg, string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	r := c.room(m.OrderID)
	if len(r.msgs) >= chatMaxMessages {
		return m, "Chat sudah penuh. Hubungi lewat telepon."
	}
	if m.Kind == "image" && r.images >= chatMaxImages {
		return m, "Batas jumlah foto di chat ini sudah tercapai."
	}
	recent := 0
	for i := len(r.msgs) - 1; i >= 0 && time.Since(r.msgs[i].At) < time.Minute; i-- {
		if r.msgs[i].From == m.From {
			recent++
		}
	}
	if recent >= chatMaxPerMin {
		return m, "Terlalu cepat, tunggu sebentar."
	}
	m.ID = store.NewID()
	m.At = time.Now()
	r.msgs = append(r.msgs, m)
	if m.Kind == "image" {
		r.images++
	}
	r.read[m.From] = len(r.msgs) // your own message is read by definition
	return m, ""
}

// list returns the messages and marks them read for userID.
func (c *chatStore) list(orderID, userID string) []chatMsg {
	c.mu.Lock()
	defer c.mu.Unlock()
	r := c.rooms[orderID]
	if r == nil {
		return []chatMsg{}
	}
	r.read[userID] = len(r.msgs)
	return append([]chatMsg{}, r.msgs...)
}

func (c *chatStore) unread(orderID, userID string) int {
	c.mu.Lock()
	defer c.mu.Unlock()
	if r := c.rooms[orderID]; r != nil {
		return len(r.msgs) - r.read[userID]
	}
	return 0
}

func (c *chatStore) markRead(orderID, userID string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if r := c.rooms[orderID]; r != nil {
		r.read[userID] = len(r.msgs)
	}
}

// clear deletes a whole room (messages and photos).
func (c *chatStore) clear(orderID string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	delete(c.rooms, orderID)
}

// prune drops rooms for which keep returns false (a safety net next to clear).
func (c *chatStore) prune(keep func(orderID string) bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	for id := range c.rooms {
		if !keep(id) {
			delete(c.rooms, id)
		}
	}
}

// chatOrderLocked finds the order and checks that the caller is its customer or driver and that
// the chat is open (a driver is assigned and the trip is not over). It writes the error itself.
func (a *Server) chatOrderLocked(w http.ResponseWriter, r *http.Request) *domain.Order {
	id := uid(r)
	o := a.s.DB.Orders[r.PathValue("id")]
	if o == nil || !(o.CustomerID == id || o.DriverID == id) {
		writeErr(w, 404, "Pesanan tidak ditemukan")
		return nil
	}
	if o.DriverID == "" || !isActive(o.Status) || o.Status == domain.StSearching {
		writeErr(w, 409, "Chat hanya tersedia selama pesanan berjalan")
		return nil
	}
	return o
}

func (a *Server) handleChatList(w http.ResponseWriter, r *http.Request) {
	a.s.Mu.RLock()
	defer a.s.Mu.RUnlock()
	o := a.chatOrderLocked(w, r)
	if o == nil {
		return
	}
	writeJSON(w, 200, map[string]any{"messages": a.chats.list(o.ID, uid(r))})
}

func (a *Server) handleChatMeta(w http.ResponseWriter, r *http.Request) {
	a.s.Mu.RLock()
	defer a.s.Mu.RUnlock()
	o := a.chatOrderLocked(w, r)
	if o == nil {
		return
	}
	writeJSON(w, 200, map[string]int{"unread": a.chats.unread(o.ID, uid(r))})
}

func (a *Server) handleChatRead(w http.ResponseWriter, r *http.Request) {
	a.s.Mu.RLock()
	defer a.s.Mu.RUnlock()
	o := a.chatOrderLocked(w, r)
	if o == nil {
		return
	}
	a.chats.markRead(o.ID, uid(r))
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *Server) handleChatSend(w http.ResponseWriter, r *http.Request) {
	var q struct {
		Kind  string  `json:"kind"`
		Text  string  `json:"text"`
		Image string  `json:"image"`
		Lat   float64 `json:"lat"`
		Lng   float64 `json:"lng"`
		Acc   float64 `json:"acc"`
	}
	if !decode(w, r, &q) {
		return
	}
	a.s.Mu.RLock()
	defer a.s.Mu.RUnlock()
	o := a.chatOrderLocked(w, r)
	if o == nil {
		return
	}
	me := a.s.DB.Users[uid(r)]
	m := chatMsg{OrderID: o.ID, From: me.ID, FromRole: string(me.Role), Kind: q.Kind, Text: strings.TrimSpace(q.Text)}
	if utf8.RuneCountInString(m.Text) > chatMaxText {
		writeErr(w, 400, "Pesan terlalu panjang (maksimal 500 karakter)")
		return
	}
	switch q.Kind {
	case "text":
		if m.Text == "" {
			writeErr(w, 400, "Pesan kosong")
			return
		}
	case "image":
		if !validQris(q.Image) {
			writeErr(w, 400, "Gambar harus PNG, JPEG, atau WebP (maksimal 300 KB)")
			return
		}
		m.Image = q.Image
	case "location":
		if q.Lat < -90 || q.Lat > 90 || q.Lng < -180 || q.Lng > 180 || (q.Lat == 0 && q.Lng == 0) {
			writeErr(w, 400, "Lokasi tidak valid")
			return
		}
		m.Lat, m.Lng = geo.RoundTo(q.Lat, 6), geo.RoundTo(q.Lng, 6)
		if q.Acc > 0 && q.Acc < 100000 {
			m.Acc = geo.RoundTo(q.Acc, 0)
		}
		m.Text = "" // a location carries no caption
	default:
		writeErr(w, 400, "Jenis pesan tidak dikenal")
		return
	}
	m, why := a.chats.add(m)
	if why != "" {
		writeErr(w, 429, why)
		return
	}
	peer := o.CustomerID
	if peer == me.ID {
		peer = o.DriverID
	}
	a.hub.ToUsers(realtime.Event{Type: "chat", Data: m}, peer)
	writeJSON(w, 201, m)
}
