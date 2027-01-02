package httpapi

import (
	"net/http"
	"strings"
	"time"

	"gocampcuss/internal/domain"
	"gocampcuss/internal/geo"
	"gocampcuss/internal/realtime"
	"gocampcuss/internal/store"
)

type fareReq struct {
	Service     string       `json:"service"`
	Pickup      domain.Place `json:"pickup"`
	Dropoff     domain.Place `json:"dropoff"`
	DistanceKm  float64      `json:"distance_km"`
	DurationMin int          `json:"duration_min"`
	// Optional fixed points (campus location ids, used by the mobile app). When given, the server
	// takes coordinates and address from the admin's location list and ignores client coordinates.
	PickupID  string `json:"pickup_id"`
	DropoffID string `json:"dropoff_id"`
}

// resolveFixedLocked is for the mobile app. dropoff_id must be a campus location (fixed point).
// The pickup is either another campus location (pickup_id) or the customer's own GPS position
// (pickup lat/lng, no pickup_id). Needs Mu held.
func (a *Server) resolveFixedLocked(q *fareReq) string {
	if q.PickupID == "" && q.DropoffID == "" {
		return ""
	}
	find := func(id string) *domain.Location {
		for _, l := range a.s.DB.Locations {
			if l.ID == id {
				return l
			}
		}
		return nil
	}
	d := find(q.DropoffID)
	if d == nil {
		return "Tujuan tidak dikenal"
	}
	q.Dropoff = domain.Place{Lat: d.Lat, Lng: d.Lng, Address: d.Name}
	if q.PickupID != "" {
		p := find(q.PickupID)
		if p == nil {
			return "Titik jemput tidak dikenal"
		}
		if p.ID == d.ID {
			return "Lokasi jemput dan tujuan tidak boleh sama"
		}
		q.Pickup = domain.Place{Lat: p.Lat, Lng: p.Lng, Address: p.Name}
	} else {
		if !geo.ValidLatLng(q.Pickup.Lat, q.Pickup.Lng) || (q.Pickup.Lat == 0 && q.Pickup.Lng == 0) {
			return "Lokasi GPS tidak valid"
		}
		q.Pickup.Address = strings.TrimSpace(q.Pickup.Address)
		if q.Pickup.Address == "" {
			q.Pickup.Address = "Lokasi saya (GPS)"
		}
	}
	q.DistanceKm = 0 // server-computed
	return ""
}

func (a *Server) handleFare(w http.ResponseWriter, r *http.Request) {
	var q fareReq
	if !decode(w, r, &q) {
		return
	}
	a.s.Mu.RLock()
	defer a.s.Mu.RUnlock()
	sc, ok := a.service(q.Service)
	if !ok || !sc.Enabled {
		writeErr(w, 400, "Layanan tidak tersedia")
		return
	}
	if msg := a.resolveFixedLocked(&q); msg != "" {
		writeErr(w, 400, msg)
		return
	}
	if !geo.ValidLatLng(q.Pickup.Lat, q.Pickup.Lng) || !geo.ValidLatLng(q.Dropoff.Lat, q.Dropoff.Lng) {
		writeErr(w, 400, "Lokasi tidak valid")
		return
	}
	straight := geo.Haversine(q.Pickup.Lat, q.Pickup.Lng, q.Dropoff.Lat, q.Dropoff.Lng)
	if straight > a.settings().MaxDistanceKm {
		writeErr(w, 400, "Jarak terlalu jauh (maks "+itoa(int64(a.settings().MaxDistanceKm))+" km)")
		return
	}
	km := geo.SaneDistance(q.DistanceKm, straight)
	n := 0
	probe := &domain.Order{Service: q.Service, Pickup: q.Pickup}
	n = len(a.eligibleLocked(probe))
	writeJSON(w, 200, map[string]any{"fare": geo.CalcFare(sc, km), "distance_km": km, "drivers_nearby": n})
}

type createOrderReq struct {
	fareReq
	Payment string `json:"payment"`
	Notes   string `json:"notes"`
}

func (a *Server) handleCreateOrder(w http.ResponseWriter, r *http.Request) {
	var q createOrderReq
	if !decode(w, r, &q) {
		return
	}
	q.Notes = strings.TrimSpace(q.Notes)
	if len(q.Notes) > 300 {
		writeErr(w, 400, "Catatan maksimal 300 karakter")
		return
	}
	if q.Payment != "cash" && q.Payment != "qris" {
		writeErr(w, 400, "Metode pembayaran tidak valid")
		return
	}
	if len(q.Pickup.Address) > 160 || len(q.Dropoff.Address) > 160 {
		writeErr(w, 400, "Alamat terlalu panjang")
		return
	}
	a.s.Mu.Lock()
	defer a.s.Mu.Unlock()
	if c := a.s.DB.Users[uid(r)]; c != nil && c.Avatar == "" {
		writeErr(w, 403, "Unggah foto profil dulu di menu Akun sebelum memesan")
		return
	}
	sc, ok := a.service(q.Service)
	if !ok || !sc.Enabled {
		writeErr(w, 400, "Layanan tidak tersedia")
		return
	}
	if msg := a.resolveFixedLocked(&q.fareReq); msg != "" {
		writeErr(w, 400, msg)
		return
	}
	if !geo.ValidLatLng(q.Pickup.Lat, q.Pickup.Lng) || !geo.ValidLatLng(q.Dropoff.Lat, q.Dropoff.Lng) {
		writeErr(w, 400, "Lokasi tidak valid")
		return
	}
	cust := a.s.DB.Users[uid(r)]
	if cust.ActiveOrder != "" {
		writeErr(w, 409, "Kamu masih punya pesanan yang berjalan")
		return
	}
	straight := geo.Haversine(q.Pickup.Lat, q.Pickup.Lng, q.Dropoff.Lat, q.Dropoff.Lng)
	if straight < 0.05 {
		writeErr(w, 400, "Lokasi jemput dan tujuan terlalu dekat")
		return
	}
	if straight > a.settings().MaxDistanceKm {
		writeErr(w, 400, "Jarak terlalu jauh")
		return
	}
	km := geo.SaneDistance(q.DistanceKm, straight)
	fare := geo.CalcFare(sc, km)
	if q.Payment == "qris" && !a.qrisAvailableLocked() {
		writeErr(w, 409, "Belum ada driver dengan QRIS. Pilih bayar tunai.")
		return
	}
	dur := q.DurationMin
	if dur <= 0 || dur > 240 {
		dur = int(km/0.4) + 1
	}
	fee := fare * int64(a.settings().PlatformFeePct) / 100
	o := &domain.Order{
		ID: store.NewID(), Code: store.NewCode(), CustomerID: cust.ID, Service: q.Service,
		Pickup: q.Pickup, Dropoff: q.Dropoff, DistanceKm: km, DurationMin: dur,
		Fare: fare, Fee: fee, DriverEarning: fare - fee, Payment: q.Payment, Notes: q.Notes,
		Status: domain.StSearching, CreatedAt: time.Now(),
	}
	cust.ActiveOrder = o.ID
	a.s.DB.Orders[o.ID] = o
	a.s.MarkDirty()
	a.broadcastNewOrderLocked(o)
	a.hub.ToRole(realtime.Event{Type: "admin_refresh", Data: "orders"}, domain.RoleAdmin)
	writeJSON(w, 201, a.viewOrderLocked(o, domain.RoleCustomer))
}

func (a *Server) handleListOrders(w http.ResponseWriter, r *http.Request) {
	id := uid(r)
	a.s.Mu.RLock()
	defer a.s.Mu.RUnlock()
	u := a.s.DB.Users[id]
	var list []*domain.Order
	for _, o := range a.s.DB.Orders {
		if (u.Role == domain.RoleCustomer && o.CustomerID == id) || (u.Role == domain.RoleDriver && o.DriverID == id) {
			list = append(list, o)
		}
	}
	sortOrdersDesc(list)
	if len(list) > 100 {
		list = list[:100]
	}
	out := make([]domain.OrderView, 0, len(list))
	for _, o := range list {
		out = append(out, a.viewOrderLocked(o, u.Role))
	}
	writeJSON(w, 200, out)
}

func (a *Server) handleGetOrder(w http.ResponseWriter, r *http.Request) {
	id := uid(r)
	a.s.Mu.RLock()
	defer a.s.Mu.RUnlock()
	u := a.s.DB.Users[id]
	o := a.s.DB.Orders[r.PathValue("id")]
	if o == nil || !(u.Role == domain.RoleAdmin || o.CustomerID == id || o.DriverID == id) {
		writeErr(w, 404, "Pesanan tidak ditemukan")
		return
	}
	v := a.viewOrderLocked(o, u.Role)
	v.Trail = a.trails.get(o.ID)
	writeJSON(w, 200, v)
}

func (a *Server) handleCancel(w http.ResponseWriter, r *http.Request) {
	id := uid(r)
	var q struct{ Reason string }
	_ = decodeOptional(r, &q)
	a.s.Mu.Lock()
	defer a.s.Mu.Unlock()
	u := a.s.DB.Users[id]
	o := a.s.DB.Orders[r.PathValue("id")]
	if o == nil || !(o.CustomerID == id || o.DriverID == id) {
		writeErr(w, 404, "Pesanan tidak ditemukan")
		return
	}
	if !isActive(o.Status) {
		writeErr(w, 409, "Pesanan sudah selesai atau dibatalkan")
		return
	}
	if o.Status == domain.StOngoing || o.Status == domain.StPayment {
		writeErr(w, 409, "Perjalanan sedang berlangsung. Hubungi admin jika ada masalah.")
		return
	}
	reason := strings.TrimSpace(q.Reason)
	if len(reason) > 160 {
		reason = reason[:160]
	}
	if u.Role == domain.RoleCustomer {
		if reason == "" {
			reason = "Dibatalkan oleh pelanggan"
		}
		a.cancelLocked(o, "customer", reason)
		if o.DriverID != "" {
			a.notifyLocked(o.DriverID, "Pesanan dibatalkan", "Pelanggan membatalkan pesanan "+o.Code, "error")
		}
	} else {
		if reason == "" {
			reason = "Dibatalkan oleh driver"
		}
		a.cancelLocked(o, "driver", reason)
		a.notifyLocked(o.CustomerID, "Driver membatalkan", "Pesanan "+o.Code+" dibatalkan oleh driver. Silakan pesan ulang.", "error")
	}
	a.hub.ToRole(realtime.Event{Type: "admin_refresh", Data: "orders"}, domain.RoleAdmin)
	writeJSON(w, 200, a.viewOrderLocked(o, u.Role))
}

func (a *Server) handleRate(w http.ResponseWriter, r *http.Request) {
	id := uid(r)
	var q struct {
		Rating int    `json:"rating"`
		Review string `json:"review"`
	}
	if !decode(w, r, &q) {
		return
	}
	if q.Rating < 1 || q.Rating > 5 || len(q.Review) > 300 {
		writeErr(w, 400, "Rating 1–5, ulasan maks 300 karakter")
		return
	}
	a.s.Mu.Lock()
	defer a.s.Mu.Unlock()
	o := a.s.DB.Orders[r.PathValue("id")]
	if o == nil || o.CustomerID != id {
		writeErr(w, 404, "Pesanan tidak ditemukan")
		return
	}
	if o.Status != domain.StCompleted || o.Rating != 0 {
		writeErr(w, 409, "Pesanan tidak bisa dinilai")
		return
	}
	o.Rating, o.Review = q.Rating, strings.TrimSpace(q.Review)
	if d := a.s.DB.Users[o.DriverID]; d != nil {
		d.RatingSum += q.Rating
		d.RatingCount++
	}
	a.s.MarkDirty()
	a.pushOrderLocked(o)
	writeJSON(w, 200, a.viewOrderLocked(o, domain.RoleCustomer))
}

// ---------- driver ----------

func (a *Server) handleDriverStatus(w http.ResponseWriter, r *http.Request) {
	var q struct {
		Online bool    `json:"online"`
		Lat    float64 `json:"lat"`
		Lng    float64 `json:"lng"`
	}
	if !decode(w, r, &q) {
		return
	}
	a.s.Mu.Lock()
	defer a.s.Mu.Unlock()
	u := a.s.DB.Users[uid(r)]
	if u.Status != "active" {
		writeErr(w, 403, "Akun driver belum disetujui admin")
		return
	}
	if q.Online {
		if !u.DocsApproved() {
			writeErr(w, 403, docsBlockedMsg(u))
			return
		}
		if !geo.ValidLatLng(q.Lat, q.Lng) {
			writeErr(w, 400, "Lokasi GPS diperlukan untuk online")
			return
		}
		u.Lat, u.Lng, u.LocUpdated = q.Lat, q.Lng, time.Now()
	} else if u.ActiveOrder != "" {
		writeErr(w, 409, "Selesaikan pesanan aktif sebelum offline")
		return
	}
	u.Online = q.Online
	a.s.MarkDirty()
	a.hub.ToRole(realtime.Event{Type: "admin_refresh", Data: "live"}, domain.RoleAdmin)
	writeJSON(w, 200, u.Self())
}

func (a *Server) handleDriverLocation(w http.ResponseWriter, r *http.Request) {
	var q struct {
		Lat     float64 `json:"lat"`
		Lng     float64 `json:"lng"`
		Heading float64 `json:"heading"`
	}
	if !decode(w, r, &q) {
		return
	}
	if !geo.ValidLatLng(q.Lat, q.Lng) {
		writeErr(w, 400, "Lokasi tidak valid")
		return
	}
	a.s.Mu.Lock()
	defer a.s.Mu.Unlock()
	u := a.s.DB.Users[uid(r)]
	u.Lat, u.Lng, u.Heading, u.LocUpdated = q.Lat, q.Lng, q.Heading, time.Now()
	if o := a.s.DB.Orders[u.ActiveOrder]; o != nil && o.DriverID == u.ID && isActive(o.Status) {
		// the trail is only for the pickup leg; once the ride starts it is gone
		if o.Status == domain.StAccepted || o.Status == domain.StArrived {
			a.trails.add(o.ID, q.Lat, q.Lng)
		}
		a.hub.ToUsers(realtime.Event{Type: "driver_loc", Data: map[string]any{
			"order_id": o.ID, "lat": q.Lat, "lng": q.Lng, "heading": q.Heading}}, o.CustomerID)
	}
	a.hub.ToRole(realtime.Event{Type: "driver_loc_admin", Data: map[string]any{"id": u.ID, "lat": q.Lat, "lng": q.Lng, "heading": q.Heading}}, domain.RoleAdmin)
	w.WriteHeader(http.StatusNoContent)
}

func (a *Server) handleAvailable(w http.ResponseWriter, r *http.Request) {
	a.s.Mu.RLock()
	defer a.s.Mu.RUnlock()
	u := a.s.DB.Users[uid(r)]
	out := []domain.OrderView{}
	if !u.Online || u.ActiveOrder != "" || u.Status != "active" || u.Vehicle == nil {
		writeJSON(w, 200, out)
		return
	}
	rad := a.settings().SearchRadiusKm
	var list []*domain.Order
	for _, o := range a.s.DB.Orders {
		if o.Status != domain.StSearching {
			continue
		}
		sc, ok := a.service(o.Service)
		if !ok || sc.Vehicle != u.Vehicle.Type {
			continue
		}
		if geo.Haversine(u.Lat, u.Lng, o.Pickup.Lat, o.Pickup.Lng) <= rad {
			list = append(list, o)
		}
	}
	sortOrdersDesc(list)
	for _, o := range list {
		v := a.viewOrderLocked(o, domain.RoleDriver)
		pd := geo.RoundTo(geo.Haversine(u.Lat, u.Lng, o.Pickup.Lat, o.Pickup.Lng), 2)
		v.PickupDistanceKm = &pd
		out = append(out, v)
	}
	writeJSON(w, 200, out)
}

func (a *Server) handleAccept(w http.ResponseWriter, r *http.Request) {
	id := uid(r)
	a.s.Mu.Lock()
	defer a.s.Mu.Unlock()
	d := a.s.DB.Users[id]
	o := a.s.DB.Orders[r.PathValue("id")]
	if d.Status != "active" || !d.Online || d.Vehicle == nil {
		writeErr(w, 403, "Kamu harus online untuk menerima order")
		return
	}
	if d.ActiveOrder != "" {
		writeErr(w, 409, "Kamu masih punya pesanan aktif")
		return
	}
	if o == nil || o.Status != domain.StSearching {
		writeErr(w, 409, "Pesanan sudah diambil driver lain atau dibatalkan")
		return
	}
	sc, ok := a.service(o.Service)
	if !ok || sc.Vehicle != d.Vehicle.Type {
		writeErr(w, 403, "Jenis kendaraan tidak sesuai")
		return
	}
	if o.Payment == "qris" && d.QrisStatus != "approved" {
		writeErr(w, 409, "QRIS kamu belum disetujui admin. Unggah di menu Akun.")
		return
	}
	// cash and QRIS go straight to the driver; the fee becomes a debt, which must not be overdue
	if !d.DocsApproved() {
		writeErr(w, 403, docsBlockedMsg(d))
		return
	}
	if d.Overdue(time.Now()) {
		writeErr(w, 402, "Tanggungan biaya layanan sudah jatuh tempo (Rp"+fmtIDR(d.Dues)+"). Bayar dulu di menu Tanggungan.")
		return
	}
	now := time.Now()
	o.DriverID, o.Status, o.AcceptedAt = d.ID, domain.StAccepted, &now
	d.ActiveOrder = o.ID
	a.s.MarkDirty()
	a.pushOrderLocked(o)
	a.notifyLocked(o.CustomerID, "Driver ditemukan! 🎉", d.Name+" sedang menuju lokasi jemput.", "success")
	a.hub.ToRole(realtime.Event{Type: "order_gone", Data: map[string]string{"id": o.ID}}, domain.RoleDriver)
	a.hub.ToRole(realtime.Event{Type: "admin_refresh", Data: "orders"}, domain.RoleAdmin)
	writeJSON(w, 200, a.viewOrderLocked(o, domain.RoleDriver))
}

func (a *Server) handleAdvance(w http.ResponseWriter, r *http.Request) {
	id := uid(r)
	var q struct{ Status string }
	if !decode(w, r, &q) {
		return
	}
	a.s.Mu.Lock()
	defer a.s.Mu.Unlock()
	d := a.s.DB.Users[id]
	o := a.s.DB.Orders[r.PathValue("id")]
	if o == nil || o.DriverID != id {
		writeErr(w, 404, "Pesanan tidak ditemukan")
		return
	}
	now := time.Now()
	switch {
	case q.Status == domain.StArrived && o.Status == domain.StAccepted:
		o.Status, o.ArrivedAt = domain.StArrived, &now
		a.notifyLocked(o.CustomerID, "Driver sudah tiba", "Driver menunggu di titik jemput.", "info")
	case q.Status == domain.StOngoing && o.Status == domain.StArrived:
		o.Status, o.StartedAt = domain.StOngoing, &now
		a.trails.clear(o.ID)
		a.notifyLocked(o.CustomerID, "Perjalanan dimulai", "Selamat jalan, hati-hati!", "info")
	case q.Status == domain.StPayment && o.Status == domain.StOngoing && o.Payment == "qris":
		// arrived at the destination: the customer now pays the QRIS
		o.Status = domain.StPayment
		a.notifyLocked(o.CustomerID, "Sudah sampai tujuan 🎉", "Silakan bayar Rp"+fmtIDR(o.Fare)+" dengan scan QRIS driver.", "info")
	case q.Status == domain.StCompleted && o.Status == domain.StOngoing && o.Payment != "qris":
		a.completeLocked(o, d)
	case q.Status == domain.StCompleted && o.Status == domain.StPayment:
		// the driver sees the money arrive in their own bank app, so they confirm it themselves
		a.completeLocked(o, d)
	default:
		writeErr(w, 409, "Perubahan status tidak valid")
		return
	}
	a.s.MarkDirty()
	a.pushOrderLocked(o)
	a.hub.ToRole(realtime.Event{Type: "admin_refresh", Data: "orders"}, domain.RoleAdmin)
	writeJSON(w, 200, a.viewOrderLocked(o, domain.RoleDriver))
}

// handleMarkPaid: the customer says the QRIS payment has been made.
func (a *Server) handleMarkPaid(w http.ResponseWriter, r *http.Request) {
	id := uid(r)
	a.s.Mu.Lock()
	defer a.s.Mu.Unlock()
	o := a.s.DB.Orders[r.PathValue("id")]
	if o == nil || o.CustomerID != id {
		writeErr(w, 404, "Pesanan tidak ditemukan")
		return
	}
	if o.Status != domain.StPayment || o.Payment != "qris" {
		writeErr(w, 409, "Pesanan ini tidak sedang menunggu pembayaran QRIS")
		return
	}
	if o.PaidAt == nil {
		now := time.Now()
		o.PaidAt = &now
		a.s.MarkDirty()
		a.notifyLocked(o.DriverID, "Customer sudah membayar", "Pembayaran QRIS pesanan "+o.Code+" sudah dinyatakan. Cek uang masuk, lalu selesaikan.", "success")
		a.pushOrderLocked(o)
		a.hub.ToRole(realtime.Event{Type: "admin_refresh", Data: "orders"}, domain.RoleAdmin)
	}
	writeJSON(w, 200, a.viewOrderLocked(o, domain.RoleCustomer))
}

func (a *Server) handleDriverStats(w http.ResponseWriter, r *http.Request) {
	id := uid(r)
	a.s.Mu.RLock()
	defer a.s.Mu.RUnlock()
	now := time.Now().In(a.loc)
	y, m, dd := now.Date()
	startToday := time.Date(y, m, dd, 0, 0, 0, 0, a.loc)
	var todayN, totalN int
	var today, total int64
	daily := map[string]int64{}
	for _, o := range a.s.DB.Orders {
		if o.DriverID != id || o.Status != domain.StCompleted || o.CompletedAt == nil {
			continue
		}
		totalN++
		total += o.DriverEarning
		if !o.CompletedAt.Before(startToday) {
			todayN++
			today += o.DriverEarning
		}
		daily[o.CompletedAt.In(a.loc).Format("2006-01-02")] += o.DriverEarning
	}
	week := make([]map[string]any, 0, 7)
	for i := 6; i >= 0; i-- {
		d := startToday.AddDate(0, 0, -i)
		week = append(week, map[string]any{"date": d.Format("2006-01-02"), "label": d.Format("Mon"), "earning": daily[d.Format("2006-01-02")]})
	}
	u := a.s.DB.Users[id]
	rt := 0.0
	if u.RatingCount > 0 {
		rt = float64(u.RatingSum) / float64(u.RatingCount)
	}
	writeJSON(w, 200, map[string]any{
		"today_trips": todayN, "today_earning": today, "total_trips": totalN, "total_earning": total,
		"rating": rt, "rating_count": u.RatingCount, "week": week,
	})
}
