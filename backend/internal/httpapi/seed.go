package httpapi

import (
	"log"
	"time"

	"gocampcuss/internal/auth"
	"gocampcuss/internal/domain"
	"gocampcuss/internal/store"
)

// demoDoc is a 1x1 PNG standing in for uploaded documents on demo drivers.
const demoDoc = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="

// Seed creates the first admin (and optional demo accounts) when the database is empty.
func (a *Server) Seed() {
	a.s.Mu.Lock()
	defer a.s.Mu.Unlock()
	db := a.s.DB
	hasAdmin := false
	for _, u := range db.Users {
		if u.Role == domain.RoleAdmin {
			hasAdmin = true
		}
	}
	now := time.Now()
	if !hasAdmin {
		id := store.NewID()
		db.Users[id] = &domain.User{ID: id, Name: "Administrator", Email: a.cfg.AdminEmail,
			Phone: "081200000000", Role: domain.RoleAdmin, Status: "active", PassHash: auth.HashPassword(a.cfg.AdminPassword), CreatedAt: now}
		log.Printf("seeded admin: %s (password from ADMIN_PASSWORD; default 'Admin#12345' — CHANGE it in production)", a.cfg.AdminEmail)
	}
	if len(db.Users) == 1 && a.cfg.SeedDemo {
		c := a.settings()
		mk := func(name, email, phone string, role domain.Role, veh *domain.Vehicle, dy, dx float64) {
			id := store.NewID()
			u := &domain.User{ID: id, Name: name, Email: email, Phone: phone, Role: role, Status: "active",
				PassHash: auth.HashPassword("Demo#12345"), Vehicle: veh, CreatedAt: now}
			if role == domain.RoleCustomer {
				u.Avatar = demoDoc
			}
			if role == domain.RoleDriver { // demo drivers start with complete profiles
				u.DocPhoto, u.DocKTP, u.DocKTM, u.DocSIM = demoDoc, demoDoc, demoDoc, demoDoc
				u.DocReview = map[string]domain.DocReview{}
				for _, k := range domain.DocKinds {
					u.DocReview[k] = domain.DocReview{Status: "approved"}
				}
			}
			if role == domain.RoleDriver {
				u.Lat, u.Lng = c.CenterLat+dy, c.CenterLng+dx
				u.LocUpdated = now
			}
			db.Users[id] = u
		}
		mk("Budi Mahasiswa", "budi@campcuss.id", "081234500001", domain.RoleCustomer, nil, 0, 0)
		mk("Dewi Driver", "dewi@campcuss.id", "081234500002", domain.RoleDriver,
			&domain.Vehicle{Type: "motor", Plate: "L 1234 CC", Model: "Honda Beat", Color: "Hitam"}, 0.0008, 0.0006)
		mk("Rahmat Driver", "rahmat@campcuss.id", "081234500003", domain.RoleDriver,
			&domain.Vehicle{Type: "car", Plate: "L 5678 CK", Model: "Toyota Agya", Color: "Putih"}, -0.0010, 0.0012)
		log.Printf("seeded demo accounts (password: Demo#12345): budi@campcuss.id, dewi@campcuss.id, rahmat@campcuss.id")
	}
	a.s.MarkDirty()
}
