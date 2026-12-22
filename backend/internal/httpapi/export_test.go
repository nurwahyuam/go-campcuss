package httpapi

import "time"

// BackdateDues makes a driver's fee debt start the given number of days ago (tests only).
func (a *Server) BackdateDues(email string, days int) {
	a.s.Mu.Lock()
	defer a.s.Mu.Unlock()
	for _, u := range a.s.DB.Users {
		if u.Email == email {
			t := time.Now().AddDate(0, 0, -days)
			u.DueSince = &t
		}
	}
}

// ChatRooms reports how many order chats are held in memory (tests only).
func (a *Server) ChatRooms() int {
	a.chats.mu.Lock()
	defer a.chats.mu.Unlock()
	return len(a.chats.rooms)
}
