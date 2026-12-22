package httpapi

import (
	"sort"
	"time"

	"gocampcuss/internal/domain"
	"gocampcuss/internal/geo"
	"gocampcuss/internal/realtime"
	"gocampcuss/internal/store"
)

// Helpers below assume the caller already holds a.s.Mu (write lock unless noted).

func (a *Server) settings() *domain.Settings { return &a.s.DB.Settings }

func (a *Server) service(key string) (domain.ServiceCfg, bool) {
	for _, sc := range a.s.DB.Settings.Services {
		if sc.Key == key {
			return sc, true
		}
	}
	return domain.ServiceCfg{}, false
}

func (a *Server) viewOrderLocked(o *domain.Order, viewer domain.Role) domain.OrderView {
	cp := *o
	v := domain.OrderView{Order: &cp}
	if c := a.s.DB.Users[o.CustomerID]; c != nil {
		v.Customer = &domain.Brief{ID: c.ID, Name: c.Name}
		if viewer != domain.RoleCustomer {
			v.Customer.Phone = c.Phone
		}
	}
	if o.DriverID != "" {
		if d := a.s.DB.Users[o.DriverID]; d != nil {
			rt := 0.0
			if d.RatingCount > 0 {
				rt = float64(d.RatingSum) / float64(d.RatingCount)
			}
			veh := d.Vehicle
			v.Driver = &domain.DriverBrief{ID: d.ID, Name: d.Name, Phone: d.Phone, Vehicle: veh,
				Rating: rt, RatingCount: d.RatingCount, Lat: d.Lat, Lng: d.Lng, Heading: d.Heading}
		}
	}
	return v
}

func (a *Server) creditLocked(u *domain.User, amount int64, typ, orderID, note string) {
	u.Balance += amount
	a.s.DB.Txs = append(a.s.DB.Txs, &domain.Transaction{
		ID: store.NewID(), UserID: u.ID, Type: typ, Amount: amount, Balance: u.Balance,
		OrderID: orderID, Note: note, CreatedAt: time.Now(),
	})
	a.hub.ToUsers(realtime.Event{Type: "wallet", Data: map[string]any{"balance": u.Balance}}, u.ID)
}

// duesLocked changes a driver's fee debt (positive adds, negative pays down) and records it in the ledger.
// The deadline clock starts with the first unpaid fee and resets once the debt is fully paid.
func (a *Server) duesLocked(u *domain.User, delta int64, typ, orderID, note string) {
	now := time.Now()
	if u.Dues <= 0 && delta > 0 {
		u.DueSince = &now
	}
	u.Dues += delta
	if u.Dues <= 0 {
		u.Dues, u.DueSince = 0, nil
	}
	a.s.DB.Txs = append(a.s.DB.Txs, &domain.Transaction{
		ID: store.NewID(), UserID: u.ID, Type: typ, Amount: delta, Balance: u.Dues,
		OrderID: orderID, Note: note, CreatedAt: now,
	})
	a.hub.ToUsers(realtime.Event{Type: "wallet", Data: map[string]any{
		"dues": u.Dues, "due_at": u.DueAt(), "overdue": u.Overdue(now)}}, u.ID)
}

func (a *Server) notifyLocked(userID, title, body, kind string) {
	a.hub.ToUsers(realtime.Event{Type: "notify", Data: map[string]string{"title": title, "body": body, "kind": kind}}, userID)
}

func (a *Server) pushOrderLocked(o *domain.Order) {
	if !isActive(o.Status) {
		a.chats.clear(o.ID) // the trip is over: delete the chat and its photos
	}
	if o.CustomerID != "" {
		a.hub.ToUsers(realtime.Event{Type: "order", Data: a.viewOrderLocked(o, domain.RoleCustomer)}, o.CustomerID)
	}
	if o.DriverID != "" {
		a.hub.ToUsers(realtime.Event{Type: "order", Data: a.viewOrderLocked(o, domain.RoleDriver)}, o.DriverID)
	}
}

func isActive(st string) bool {
	return st == domain.StSearching || st == domain.StAccepted || st == domain.StArrived || st == domain.StOngoing || st == domain.StPayment
}

func (a *Server) notifyAdminsLocked(title, body string) {
	for _, u := range a.s.DB.Users {
		if u.Role == domain.RoleAdmin {
			a.notifyLocked(u.ID, title, body, "info")
		}
	}
}

// qrisAvailableLocked reports whether at least one approved driver can take QRIS orders.
func (a *Server) qrisAvailableLocked() bool {
	for _, u := range a.s.DB.Users {
		if u.Role == domain.RoleDriver && u.Status == "active" && u.QrisStatus == "approved" {
			return true
		}
	}
	return false
}

// eligible drivers for an order: online, approved, free, right vehicle, fresh location, inside radius
func (a *Server) eligibleLocked(o *domain.Order) []*domain.User {
	sc, ok := a.service(o.Service)
	if !ok {
		return nil
	}
	rad := a.settings().SearchRadiusKm
	var out []*domain.User
	for _, u := range a.s.DB.Users {
		if u.Role != domain.RoleDriver || u.Status != "active" || !u.Online || u.ActiveOrder != "" || u.Vehicle == nil {
			continue
		}
		if u.Vehicle.Type != sc.Vehicle || time.Since(u.LocUpdated) > 10*time.Minute {
			continue
		}
		if !u.DocsApproved() {
			continue // documents missing or not yet approved
		}
		if u.Overdue(time.Now()) {
			continue // fee debt past its deadline: no new orders until paid
		}
		if o.Payment == "qris" && u.QrisStatus != "approved" {
			continue // only drivers with an approved QRIS can take a QRIS order
		}
		if geo.Haversine(u.Lat, u.Lng, o.Pickup.Lat, o.Pickup.Lng) <= rad {
			out = append(out, u)
		}
	}
	return out
}

func (a *Server) broadcastNewOrderLocked(o *domain.Order) {
	for _, d := range a.eligibleLocked(o) {
		v := a.viewOrderLocked(o, domain.RoleDriver)
		pd := geo.RoundTo(geo.Haversine(d.Lat, d.Lng, o.Pickup.Lat, o.Pickup.Lng), 2)
		v.PickupDistanceKm = &pd
		a.hub.ToUsers(realtime.Event{Type: "new_order", Data: v}, d.ID)
	}
}

// completeLocked finishes an order and settles the money.
//   - cash and qris: the money went straight to the driver, so the platform fee is added to the driver's dues (tanggungan), paid to the admin later.
//   - wallet: legacy orders that were paid from the customer wallet up front; the driver is credited.
func (a *Server) completeLocked(o *domain.Order, d *domain.User) {
	now := time.Now()
	o.Status, o.CompletedAt = domain.StCompleted, &now
	switch o.Payment {
	case "wallet":
		a.creditLocked(d, o.DriverEarning, "order_earning", o.ID, "Pendapatan pesanan "+o.Code)
	case "cash":
		a.duesLocked(d, o.Fee, "order_fee", o.ID, "Biaya layanan pesanan tunai "+o.Code)
	case "qris":
		a.duesLocked(d, o.Fee, "order_fee", o.ID, "Biaya layanan pesanan QRIS "+o.Code)
	}
	if c := a.s.DB.Users[o.CustomerID]; c != nil && c.ActiveOrder == o.ID {
		c.ActiveOrder = ""
	}
	if d != nil {
		d.ActiveOrder = ""
	}
	a.notifyLocked(o.CustomerID, "Pesanan selesai", "Terima kasih sudah menggunakan Go Campcuss!", "success")
}

// cancel an order fully (refund legacy wallet payments, free both parties).
func (a *Server) cancelLocked(o *domain.Order, by, reason string) {
	now := time.Now()
	wasDriver := o.DriverID
	o.Status = domain.StCancelled
	o.CancelledAt = &now
	o.CancelledBy = by
	o.CancelReason = reason
	if o.Payment == "wallet" && o.Fare > 0 {
		if c := a.s.DB.Users[o.CustomerID]; c != nil {
			a.creditLocked(c, o.Fare, "refund", o.ID, "Pengembalian dana pesanan "+o.Code)
		}
	}
	if c := a.s.DB.Users[o.CustomerID]; c != nil && c.ActiveOrder == o.ID {
		c.ActiveOrder = ""
	}
	if d := a.s.DB.Users[wasDriver]; d != nil && d.ActiveOrder == o.ID {
		d.ActiveOrder = ""
	}
	a.pushOrderLocked(o)
	a.hub.ToRole(realtime.Event{Type: "order_gone", Data: map[string]string{"id": o.ID}}, domain.RoleDriver)
	a.s.MarkDirty()
}

func sortOrdersDesc(list []*domain.Order) {
	sort.Slice(list, func(i, j int) bool { return list[i].CreatedAt.After(list[j].CreatedAt) })
}
