package httpapi

import (
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"

	"gocampcuss/internal/domain"
	"gocampcuss/internal/geo"
	"gocampcuss/internal/store"
)

func (a *Server) handleAdminStats(w http.ResponseWriter, r *http.Request) {
	a.s.Mu.RLock()
	defer a.s.Mu.RUnlock()
	now := time.Now().In(a.loc)
	y, m, d := now.Date()
	start := time.Date(y, m, d, 0, 0, 0, 0, a.loc)
	var customers, drivers, online, pendingDrivers, activeOrders, todayOrders, completedToday, cancelledToday int
	var gmvToday, feeToday, gmvTotal, feeTotal int64
	for _, u := range a.s.DB.Users {
		switch u.Role {
		case domain.RoleCustomer:
			customers++
		case domain.RoleDriver:
			drivers++
			if u.Online {
				online++
			}
			if u.Status == "pending" {
				pendingDrivers++
			}
		}
	}
	daily := map[string]int{}
	for _, o := range a.s.DB.Orders {
		if isActive(o.Status) {
			activeOrders++
		}
		if o.Status == domain.StCompleted {
			gmvTotal += o.Fare
			feeTotal += o.Fee
		}
		if !o.CreatedAt.Before(start) {
			todayOrders++
			switch o.Status {
			case domain.StCompleted:
				completedToday++
				gmvToday += o.Fare
				feeToday += o.Fee
			case domain.StCancelled:
				cancelledToday++
			}
		}
		daily[o.CreatedAt.In(a.loc).Format("2006-01-02")]++
	}
	week := make([]map[string]any, 0, 7)
	for i := 6; i >= 0; i-- {
		dd := start.AddDate(0, 0, -i)
		week = append(week, map[string]any{"label": dd.Format("Mon"), "orders": daily[dd.Format("2006-01-02")]})
	}
	pendingReq := 0
	for _, rq := range a.s.DB.Requests {
		if rq.Status == "pending" {
			pendingReq++
		}
	}
	duesTotal, overdueDrivers := int64(0), 0
	for _, u := range a.s.DB.Users {
		if u.Role == domain.RoleDriver {
			duesTotal += u.Dues
			if u.Overdue(time.Now()) {
				overdueDrivers++
			}
		}
	}
	writeJSON(w, 200, map[string]any{
		"dues_total": duesTotal, "overdue_drivers": overdueDrivers,
		"customers": customers, "drivers": drivers, "drivers_online": online, "pending_drivers": pendingDrivers,
		"active_orders": activeOrders, "today_orders": todayOrders, "completed_today": completedToday,
		"cancelled_today": cancelledToday, "gmv_today": gmvToday, "fee_today": feeToday,
		"gmv_total": gmvTotal, "fee_total": feeTotal, "pending_requests": pendingReq, "week": week,
	})
}

func (a *Server) handleAdminLive(w http.ResponseWriter, r *http.Request) {
	a.s.Mu.RLock()
	defer a.s.Mu.RUnlock()
	drivers := []map[string]any{}
	for _, u := range a.s.DB.Users {
		if u.Role == domain.RoleDriver && u.Online && u.Lat != 0 {
			drivers = append(drivers, map[string]any{"id": u.ID, "name": u.Name, "lat": u.Lat, "lng": u.Lng,
				"heading": u.Heading, "busy": u.ActiveOrder != "", "vehicle": u.Vehicle})
		}
	}
	orders := []domain.OrderView{}
	for _, o := range a.s.DB.Orders {
		if isActive(o.Status) {
			v := a.viewOrderLocked(o, domain.RoleAdmin)
			v.Trail = a.trails.get(o.ID)
			orders = append(orders, v)
		}
	}
	writeJSON(w, 200, map[string]any{"drivers": drivers, "orders": orders})
}

func (a *Server) handleAdminUsers(w http.ResponseWriter, r *http.Request) {
	role := r.URL.Query().Get("role")
	q := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("q")))
	a.s.Mu.RLock()
	defer a.s.Mu.RUnlock()
	list := []domain.PublicUser{}
	for _, u := range a.s.DB.Users {
		if role != "" && string(u.Role) != role {
			continue
		}
		if q != "" && !strings.Contains(strings.ToLower(u.Name+" "+u.Email+" "+u.Phone), q) {
			continue
		}
		list = append(list, u.Public())
	}
	sort.Slice(list, func(i, j int) bool { return list[i].CreatedAt.After(list[j].CreatedAt) })
	writeJSON(w, 200, list)
}

func (a *Server) handleAdminPatchUser(w http.ResponseWriter, r *http.Request) {
	var q struct {
		Status string `json:"status"`
	}
	if !decode(w, r, &q) {
		return
	}
	if q.Status != "active" && q.Status != "suspended" {
		writeErr(w, 400, "Status harus active atau suspended")
		return
	}
	a.s.Mu.Lock()
	defer a.s.Mu.Unlock()
	u := a.s.DB.Users[r.PathValue("id")]
	if u == nil {
		writeErr(w, 404, "Pengguna tidak ditemukan")
		return
	}
	if u.Role == domain.RoleAdmin {
		writeErr(w, 403, "Akun admin tidak dapat diubah")
		return
	}
	if q.Status == "suspended" && u.ActiveOrder != "" {
		writeErr(w, 409, "Pengguna masih punya pesanan aktif")
		return
	}
	u.Status = q.Status
	if q.Status != "active" {
		u.Online = false
	}
	a.s.MarkDirty()
	if q.Status == "active" && u.Role == domain.RoleDriver {
		a.notifyLocked(u.ID, "Akun disetujui ✅", "Kamu sekarang bisa online dan menerima order.", "success")
	}
	writeJSON(w, 200, u.Public())
}

func (a *Server) handleAdminAdjust(w http.ResponseWriter, r *http.Request) {
	var q struct {
		Amount int64  `json:"amount"`
		Note   string `json:"note"`
	}
	if !decode(w, r, &q) {
		return
	}
	if q.Amount == 0 || q.Amount > 10_000_000 || q.Amount < -10_000_000 {
		writeErr(w, 400, "Nominal tidak valid")
		return
	}
	a.s.Mu.Lock()
	defer a.s.Mu.Unlock()
	u := a.s.DB.Users[r.PathValue("id")]
	if u == nil || u.Role != domain.RoleDriver {
		writeErr(w, 404, "Driver tidak ditemukan")
		return
	}
	if u.Dues+q.Amount < 0 {
		writeErr(w, 400, "Tanggungan tidak boleh negatif")
		return
	}
	note := strings.TrimSpace(q.Note)
	if note == "" {
		note = "Penyesuaian oleh admin"
	}
	// positive adds to the driver's debt, negative reduces it
	a.duesLocked(u, q.Amount, "adjust", "", note)
	a.s.MarkDirty()
	writeJSON(w, 200, u.Public())
}

func (a *Server) handleAdminOrders(w http.ResponseWriter, r *http.Request) {
	status := r.URL.Query().Get("status")
	a.s.Mu.RLock()
	defer a.s.Mu.RUnlock()
	var list []*domain.Order
	for _, o := range a.s.DB.Orders {
		if status == "" || o.Status == status || (status == "active" && isActive(o.Status)) {
			list = append(list, o)
		}
	}
	sortOrdersDesc(list)
	if len(list) > 200 {
		list = list[:200]
	}
	out := make([]domain.OrderView, 0, len(list))
	for _, o := range list {
		out = append(out, a.viewOrderLocked(o, domain.RoleAdmin))
	}
	writeJSON(w, 200, out)
}

func (a *Server) handleAdminCancel(w http.ResponseWriter, r *http.Request) {
	a.s.Mu.Lock()
	defer a.s.Mu.Unlock()
	o := a.s.DB.Orders[r.PathValue("id")]
	if o == nil {
		writeErr(w, 404, "Pesanan tidak ditemukan")
		return
	}
	if !isActive(o.Status) {
		writeErr(w, 409, "Pesanan sudah selesai atau dibatalkan")
		return
	}
	a.cancelLocked(o, "admin", "Dibatalkan oleh admin")
	a.notifyLocked(o.CustomerID, "Pesanan dibatalkan admin", "Pesanan "+o.Code+" dibatalkan oleh admin.", "error")
	a.notifyLocked(o.DriverID, "Pesanan dibatalkan admin", "Pesanan "+o.Code+" dibatalkan oleh admin.", "error")
	writeJSON(w, 200, a.viewOrderLocked(o, domain.RoleAdmin))
}

func (a *Server) handleAdminRequests(w http.ResponseWriter, r *http.Request) {
	status := r.URL.Query().Get("status")
	a.s.Mu.RLock()
	defer a.s.Mu.RUnlock()
	out := []domain.WalletRequestView{}
	for _, rq := range a.s.DB.Requests {
		if status != "" && rq.Status != status {
			continue
		}
		v := domain.WalletRequestView{WalletRequest: rq.Public()}
		if u := a.s.DB.Users[rq.UserID]; u != nil {
			v.UserName, v.UserRole, v.UserPhone = u.Name, u.Role, u.Phone
		}
		out = append(out, v)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].CreatedAt.After(out[j].CreatedAt) })
	writeJSON(w, 200, out)
}

func (a *Server) handleAdminResolve(w http.ResponseWriter, r *http.Request) {
	action := r.PathValue("action")
	if action != "approve" && action != "reject" {
		writeErr(w, 404, "Aksi tidak dikenal")
		return
	}
	var q struct{ Note string }
	_ = decodeOptional(r, &q)
	a.s.Mu.Lock()
	defer a.s.Mu.Unlock()
	rq := a.s.DB.Requests[r.PathValue("id")]
	if rq == nil {
		writeErr(w, 404, "Permintaan tidak ditemukan")
		return
	}
	if rq.Status != "pending" {
		writeErr(w, 409, "Permintaan sudah diproses")
		return
	}
	u := a.s.DB.Users[rq.UserID]
	now := time.Now()
	if action == "approve" {
		switch rq.Type {
		case "dues":
			paid := rq.Amount
			if paid > u.Dues {
				paid = u.Dues // the debt was already reduced some other way
			}
			if paid > 0 {
				a.duesLocked(u, -paid, "dues_payment", "", "Pembayaran tanggungan disetujui admin")
				if u.Dues > 0 {
					// what is left was incurred after the driver sent this payment, so its 30 days start from then
					t := rq.CreatedAt
					u.DueSince = &t
				}
			}
		case "topup":
			a.creditLocked(u, rq.Amount, "topup", "", "Top up disetujui admin")
		default:
			if u.Balance < rq.Amount {
				writeErr(w, 400, "Saldo pengguna tidak cukup untuk penarikan ini")
				return
			}
			a.creditLocked(u, -rq.Amount, "withdraw", "", "Penarikan saldo (dibayar tunai/transfer oleh admin)")
		}
		rq.Status = "approved"
	} else {
		rq.Status = "rejected"
	}
	rq.ResolvedAt = &now
	rq.ResolveNote = strings.TrimSpace(q.Note)
	if len(rq.ResolveNote) > 200 {
		rq.ResolveNote = rq.ResolveNote[:200]
	}
	kind := "success"
	if rq.Status == "rejected" {
		kind = "error"
	}
	label := map[string]string{"dues": "Pembayaran tanggungan", "topup": "Top up", "withdraw": "Penarikan"}[rq.Type]
	res := map[string]string{"approved": "disetujui", "rejected": "ditolak"}[rq.Status]
	a.notifyLocked(u.ID, label+" "+res, "Rp"+fmtIDR(rq.Amount), kind)
	a.s.MarkDirty()
	writeJSON(w, 200, rq)
}

func (a *Server) handleAdminGetSettings(w http.ResponseWriter, r *http.Request) {
	a.s.Mu.RLock()
	defer a.s.Mu.RUnlock()
	writeJSON(w, 200, map[string]any{"settings": a.s.DB.Settings, "locations": domain.LocationViews(a.s.DB.Locations)})
}

func (a *Server) handleAdminPutSettings(w http.ResponseWriter, r *http.Request) {
	var q domain.Settings
	if !decode(w, r, &q) {
		return
	}
	if strings.TrimSpace(q.CampusName) == "" || len(q.CampusName) > 60 ||
		!geo.ValidLatLng(q.CenterLat, q.CenterLng) ||
		q.PlatformFeePct < 0 || q.PlatformFeePct > 50 ||
		q.SearchRadiusKm < 0.5 || q.SearchRadiusKm > 50 ||
		q.SearchTimeoutSec < 30 || q.SearchTimeoutSec > 1800 ||
		q.MaxDistanceKm < 1 || q.MaxDistanceKm > 200 ||
		q.MinTopup < 1000 || q.MinWithdraw < 1000 || len(q.TopupInstructions) > 600 {
		writeErr(w, 400, "Pengaturan tidak valid")
		return
	}
	if len(q.Services) == 0 || len(q.Services) > 12 {
		writeErr(w, 400, "Minimal satu layanan")
		return
	}
	seen := map[string]bool{}
	for i := range q.Services {
		s := &q.Services[i]
		s.Key = strings.TrimSpace(s.Key)
		s.Name = strings.TrimSpace(s.Name)
		if s.Key == "" || len(s.Key) > 20 || seen[s.Key] || s.Name == "" || len(s.Name) > 40 ||
			(s.Vehicle != "motor" && s.Vehicle != "car") ||
			s.Base < 0 || s.PerKm < 0 || s.Min < 0 || s.Base > 1_000_000 || s.PerKm > 1_000_000 || s.Min > 1_000_000 {
			writeErr(w, 400, "Data layanan tidak valid")
			return
		}
		seen[s.Key] = true
	}
	a.s.Mu.Lock()
	q.PayQris, q.PayMethods = a.s.DB.Settings.PayQris, a.s.DB.Settings.PayMethods // edited separately via /admin/pay-info
	a.s.DB.Settings = q
	a.s.MarkDirty()
	a.s.Mu.Unlock()
	writeJSON(w, 200, q)
}

func validLocation(l *domain.Location) string {
	l.Name = strings.TrimSpace(l.Name)
	l.Category = strings.TrimSpace(l.Category)
	if l.Name == "" || len(l.Name) > 60 || len(l.Category) > 30 {
		return "Nama lokasi 1–60 karakter"
	}
	if !geo.ValidLatLng(l.Lat, l.Lng) {
		return "Koordinat tidak valid"
	}
	return ""
}

func (a *Server) handleAdminAddLocation(w http.ResponseWriter, r *http.Request) {
	var l domain.Location
	if !decode(w, r, &l) {
		return
	}
	if msg := validLocation(&l); msg != "" {
		writeErr(w, 400, msg)
		return
	}
	l.ID = store.NewID()
	l.Image = "" // photos go through PUT /admin/locations/{id}/image, which validates them
	a.s.Mu.Lock()
	if len(a.s.DB.Locations) >= 200 {
		a.s.Mu.Unlock()
		writeErr(w, 400, "Maksimal 200 lokasi")
		return
	}
	a.s.DB.Locations = append(a.s.DB.Locations, &l)
	a.s.MarkDirty()
	a.s.Mu.Unlock()
	writeJSON(w, 201, l.View())
}

func (a *Server) handleAdminEditLocation(w http.ResponseWriter, r *http.Request) {
	var l domain.Location
	if !decode(w, r, &l) {
		return
	}
	if msg := validLocation(&l); msg != "" {
		writeErr(w, 400, msg)
		return
	}
	a.s.Mu.Lock()
	defer a.s.Mu.Unlock()
	for _, x := range a.s.DB.Locations {
		if x.ID == r.PathValue("id") {
			x.Name, x.Category, x.Lat, x.Lng = l.Name, l.Category, l.Lat, l.Lng
			a.s.MarkDirty()
			writeJSON(w, 200, x.View())
			return
		}
	}
	writeErr(w, 404, "Lokasi tidak ditemukan")
}

func (a *Server) handleAdminDelLocation(w http.ResponseWriter, r *http.Request) {
	a.s.Mu.Lock()
	defer a.s.Mu.Unlock()
	id := r.PathValue("id")
	for i, x := range a.s.DB.Locations {
		if x.ID == id {
			a.s.DB.Locations = append(a.s.DB.Locations[:i], a.s.DB.Locations[i+1:]...)
			a.s.MarkDirty()
			writeJSON(w, 200, map[string]bool{"ok": true})
			return
		}
	}
	writeErr(w, 404, "Lokasi tidak ditemukan")
}

// handleAdminSetLocationImage stores the photo of a campus place (PNG/JPEG/WebP, up to 300 KB).
func (a *Server) handleAdminSetLocationImage(w http.ResponseWriter, r *http.Request) {
	var b struct {
		Image string `json:"image"`
	}
	if !decode(w, r, &b) {
		return
	}
	if !validQris(b.Image) {
		writeErr(w, 400, "Gambar harus PNG, JPG, atau WebP dan maksimal 300 KB")
		return
	}
	a.s.Mu.Lock()
	defer a.s.Mu.Unlock()
	for _, x := range a.s.DB.Locations {
		if x.ID == r.PathValue("id") {
			x.Image = b.Image
			a.s.MarkDirty()
			writeJSON(w, 200, x.View())
			return
		}
	}
	writeErr(w, 404, "Lokasi tidak ditemukan")
}

func (a *Server) handleAdminDelLocationImage(w http.ResponseWriter, r *http.Request) {
	a.s.Mu.Lock()
	defer a.s.Mu.Unlock()
	for _, x := range a.s.DB.Locations {
		if x.ID == r.PathValue("id") {
			x.Image = ""
			a.s.MarkDirty()
			writeJSON(w, 200, x.View())
			return
		}
	}
	writeErr(w, 404, "Lokasi tidak ditemukan")
}

// handleLocationImage serves a place photo as real image bytes so <img> tags can cache it. It is public
// like the location list itself: an <img> cannot send the login token, and the photo shows a campus building.
func (a *Server) handleLocationImage(w http.ResponseWriter, r *http.Request) {
	a.s.Mu.RLock()
	var img string
	for _, x := range a.s.DB.Locations {
		if x.ID == r.PathValue("id") {
			img = x.Image
			break
		}
	}
	a.s.Mu.RUnlock()
	i := strings.Index(img, ",")
	if i < 0 {
		http.NotFound(w, r)
		return
	}
	raw, err := base64.StdEncoding.DecodeString(img[i+1:])
	if err != nil {
		http.NotFound(w, r)
		return
	}
	sum := sha256.Sum256(raw)
	etag := `"` + hex.EncodeToString(sum[:8]) + `"`
	w.Header().Set("ETag", etag)
	w.Header().Set("Cache-Control", "public, no-cache") // always revalidate, so a replaced photo shows up at once
	w.Header().Set("X-Content-Type-Options", "nosniff")
	if r.Header.Get("If-None-Match") == etag {
		w.WriteHeader(http.StatusNotModified)
		return
	}
	w.Header().Set("Content-Type", http.DetectContentType(raw))
	w.Header().Set("Content-Length", strconv.Itoa(len(raw)))
	_, _ = w.Write(raw)
}
