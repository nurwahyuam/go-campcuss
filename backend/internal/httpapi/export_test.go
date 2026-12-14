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
