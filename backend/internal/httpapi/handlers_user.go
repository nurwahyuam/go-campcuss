package httpapi

import (
	"net/http"
	"net/mail"
	"regexp"
	"sort"
	"strings"
	"time"
	"unicode/utf8"

	"gocampcuss/internal/auth"
	"gocampcuss/internal/domain"
	"gocampcuss/internal/realtime"
	"gocampcuss/internal/store"
)

var phoneRe = regexp.MustCompile(`^[0-9+][0-9 \-]{7,16}$`)

func (a *Server) handleConfig(w http.ResponseWriter, r *http.Request) {
	a.s.Mu.RLock()
	defer a.s.Mu.RUnlock()
	st := a.s.DB.Settings
	svcs := []domain.ServiceCfg{}
	for _, s := range st.Services {
		if s.Enabled {
			svcs = append(svcs, s)
		}
	}
	writeJSON(w, 200, map[string]any{
		"campus_name": st.CampusName, "center": map[string]float64{"lat": st.CenterLat, "lng": st.CenterLng},
		"services": svcs, "locations": domain.LocationViews(a.s.DB.Locations),
		"min_topup": st.MinTopup, "min_withdraw": st.MinWithdraw,
		"topup_instructions": st.TopupInstructions, "fee_pct": st.PlatformFeePct,
		"qris_available": a.qrisAvailableLocked(),
	})
}

type registerReq struct {
	Name     string          `json:"name"`
	Email    string          `json:"email"`
	Phone    string          `json:"phone"`
	Password string          `json:"password"`
	Role     domain.Role     `json:"role"`
	Vehicle  *domain.Vehicle `json:"vehicle"`
}

func (a *Server) handleRegister(w http.ResponseWriter, r *http.Request) {
	if !a.authLim.Allow(auth.ClientIP(r)) {
		writeErr(w, 429, "Terlalu banyak percobaan. Coba lagi sebentar.")
		return
	}
	var q registerReq
	if !decode(w, r, &q) {
		return
	}
	q.Name = strings.TrimSpace(q.Name)
	q.Email = strings.ToLower(strings.TrimSpace(q.Email))
	q.Phone = strings.TrimSpace(q.Phone)
	if n := utf8.RuneCountInString(q.Name); n < 2 || n > 60 {
		writeErr(w, 400, "Nama harus 2–60 karakter")
		return
	}
	if _, err := mail.ParseAddress(q.Email); err != nil || len(q.Email) > 120 {
		writeErr(w, 400, "Format email tidak valid")
		return
	}
	if !phoneRe.MatchString(q.Phone) {
		writeErr(w, 400, "Nomor HP tidak valid")
		return
	}
	if len(q.Password) < 8 || len(q.Password) > 100 {
		writeErr(w, 400, "Password minimal 8 karakter")
		return
	}
	if q.Role != domain.RoleCustomer && q.Role != domain.RoleDriver {
		writeErr(w, 400, "Role harus customer atau driver")
		return
	}
	u := &domain.User{ID: store.NewID(), Name: q.Name, Email: q.Email, Phone: q.Phone, Role: q.Role,
		Status: "active", PassHash: auth.HashPassword(q.Password), CreatedAt: time.Now()}
	if q.Role == domain.RoleDriver {
		if q.Vehicle == nil || (q.Vehicle.Type != "motor" && q.Vehicle.Type != "car") {
			writeErr(w, 400, "Pilih jenis kendaraan (motor/mobil)")
			return
		}
		v := *q.Vehicle
		v.Plate = strings.ToUpper(strings.TrimSpace(v.Plate))
		v.Model = strings.TrimSpace(v.Model)
		v.Color = strings.TrimSpace(v.Color)
		if len(v.Plate) < 3 || len(v.Plate) > 12 || v.Model == "" || len(v.Model) > 40 || len(v.Color) > 20 {
			writeErr(w, 400, "Lengkapi data kendaraan (plat & model)")
			return
		}
		u.Vehicle = &v
		u.Status = "pending" // admin must approve drivers
	}
	a.s.Mu.Lock()
	for _, x := range a.s.DB.Users {
		if x.Email == q.Email {
			a.s.Mu.Unlock()
			writeErr(w, 409, "Email sudah terdaftar")
			return
		}
	}
	a.s.DB.Users[u.ID] = u
	a.s.MarkDirty()
	if u.Role == domain.RoleDriver {
		a.hub.ToRole(realtime.Event{Type: "admin_refresh", Data: "users"}, domain.RoleAdmin)
	}
	pub := u.Self()
	a.s.Mu.Unlock()
	writeJSON(w, 201, a.authResp(&pub))
}

func (a *Server) authResp(p *domain.PublicUser) map[string]any {
	now := time.Now()
	tok := auth.SignToken(a.s.DB.JWTSecret, auth.Claims{Sub: p.ID, Role: p.Role, Iat: now.Unix(), Exp: now.Add(7 * 24 * time.Hour).Unix()})
	return map[string]any{"token": tok, "user": p}
}

func (a *Server) handleLogin(w http.ResponseWriter, r *http.Request) {
	if !a.authLim.Allow(auth.ClientIP(r)) {
		writeErr(w, 429, "Terlalu banyak percobaan. Coba lagi sebentar.")
		return
	}
	var q struct{ Email, Password string }
	if !decode(w, r, &q) {
		return
	}
	email := strings.ToLower(strings.TrimSpace(q.Email))
	a.s.Mu.RLock()
	var found *domain.User
	for _, u := range a.s.DB.Users {
		if u.Email == email {
			cp := *u
			found = &cp
			break
		}
	}
	a.s.Mu.RUnlock()
	// always run a hash to keep timing similar
	hash := ""
	if found != nil {
		hash = found.PassHash
	}
	ok := auth.CheckPassword(q.Password, hash)
	if found == nil || !ok {
		writeErr(w, 401, "Email atau password salah")
		return
	}
	if found.Status == "suspended" {
		writeErr(w, 403, "Akun ditangguhkan. Hubungi admin.")
		return
	}
	pub := found.Self()
	writeJSON(w, 200, a.authResp(&pub))
}

// handleChangePassword lets a signed-in user pick a new password after proving they know the current one.
func (a *Server) handleChangePassword(w http.ResponseWriter, r *http.Request) {
	var q struct {
		Current string `json:"current"`
		New     string `json:"new"`
	}
	if !decode(w, r, &q) {
		return
	}
	if !a.authLim.Allow(auth.ClientIP(r)) {
		writeErr(w, 429, "Terlalu banyak percobaan, coba lagi sebentar")
		return
	}
	if len(q.New) < 8 || len(q.New) > 100 {
		writeErr(w, 400, "Kata sandi baru minimal 8 karakter")
		return
	}
	if q.New == q.Current {
		writeErr(w, 400, "Kata sandi baru harus berbeda dari yang lama")
		return
	}
	a.s.Mu.Lock()
	defer a.s.Mu.Unlock()
	u := a.s.DB.Users[uid(r)]
	if !auth.CheckPassword(q.Current, u.PassHash) {
		writeErr(w, 403, "Kata sandi lama salah")
		return
	}
	u.PassHash = auth.HashPassword(q.New)
	a.s.MarkDirty()
	writeJSON(w, 200, map[string]bool{"ok": true})
}

// handleSetAvatar stores a customer's profile photo (drivers use their "photo" document instead).
func (a *Server) handleSetAvatar(w http.ResponseWriter, r *http.Request) {
	var q struct {
		Image string `json:"image"`
	}
	if !decode(w, r, &q) {
		return
	}
	if !validQris(q.Image) {
		writeErr(w, 400, "Foto profil harus berupa gambar PNG, JPEG, atau WebP (maksimal 300 KB)")
		return
	}
	a.s.Mu.Lock()
	defer a.s.Mu.Unlock()
	u := a.s.DB.Users[uid(r)]
	if u.Role != domain.RoleCustomer {
		writeErr(w, 403, "Driver mengunggah foto lewat dokumen Foto profil")
		return
	}
	u.Avatar = q.Image
	a.s.MarkDirty()
	writeJSON(w, 200, u.Self())
}

func (a *Server) handleMe(w http.ResponseWriter, r *http.Request) {
	a.s.Mu.RLock()
	u := a.s.DB.Users[uid(r)]
	pub := u.Self()
	a.s.Mu.RUnlock()
	writeJSON(w, 200, pub)
}

func (a *Server) handleUpdateMe(w http.ResponseWriter, r *http.Request) {
	var q struct {
		Name    *string         `json:"name"`
		Phone   *string         `json:"phone"`
		Vehicle *domain.Vehicle `json:"vehicle"`
	}
	if !decode(w, r, &q) {
		return
	}
	a.s.Mu.Lock()
	defer a.s.Mu.Unlock()
	u := a.s.DB.Users[uid(r)]
	if q.Name != nil {
		n := strings.TrimSpace(*q.Name)
		if c := utf8.RuneCountInString(n); c < 2 || c > 60 {
			writeErr(w, 400, "Nama harus 2–60 karakter")
			return
		}
		u.Name = n
	}
	if q.Phone != nil {
		p := strings.TrimSpace(*q.Phone)
		if !phoneRe.MatchString(p) {
			writeErr(w, 400, "Nomor HP tidak valid")
			return
		}
		u.Phone = p
	}
	if q.Vehicle != nil && u.Role == domain.RoleDriver {
		if u.ActiveOrder != "" {
			writeErr(w, 409, "Tidak bisa ubah kendaraan saat ada pesanan aktif")
			return
		}
		v := *q.Vehicle
		if v.Type != "motor" && v.Type != "car" {
			writeErr(w, 400, "Jenis kendaraan tidak valid")
			return
		}
		v.Plate = strings.ToUpper(strings.TrimSpace(v.Plate))
		v.Model = strings.TrimSpace(v.Model)
		if len(v.Plate) < 3 || len(v.Plate) > 12 || v.Model == "" || len(v.Model) > 40 || len(v.Color) > 20 {
			writeErr(w, 400, "Data kendaraan tidak valid")
			return
		}
		u.Vehicle = &v
	}
	a.s.MarkDirty()
	writeJSON(w, 200, u.Self())
}

// ---------- wallet (manual: no payment gateway) ----------

func (a *Server) handleWallet(w http.ResponseWriter, r *http.Request) {
	id := uid(r)
	a.s.Mu.RLock()
	defer a.s.Mu.RUnlock()
	u := a.s.DB.Users[id]
	txs := []*domain.Transaction{}
	for i := len(a.s.DB.Txs) - 1; i >= 0 && len(txs) < 50; i-- {
		if a.s.DB.Txs[i].UserID == id {
			txs = append(txs, a.s.DB.Txs[i])
		}
	}
	reqs := []*domain.WalletRequest{}
	pending := int64(0)
	for _, rq := range a.s.DB.Requests {
		if rq.UserID == id {
			reqs = append(reqs, rq.Public())
			if rq.Type == "dues" && rq.Status == "pending" {
				pending += rq.Amount
			}
		}
	}
	sort.Slice(reqs, func(i, j int) bool { return reqs[i].CreatedAt.After(reqs[j].CreatedAt) })
	if len(reqs) > 20 {
		reqs = reqs[:20]
	}
	writeJSON(w, 200, map[string]any{"dues": u.Dues, "due_at": u.DueAt(), "overdue": u.Overdue(time.Now()),
		"due_days": domain.DueDays, "pending": pending, "transactions": txs, "requests": reqs})
}

// handlePayDues lets a driver report a payment of (part of) their fee debt; an admin approves it after receiving the money.
func (a *Server) handlePayDues(w http.ResponseWriter, r *http.Request) {
	var q struct {
		Amount int64  `json:"amount"`
		Note   string `json:"note"`
		Proof  string `json:"proof"`
	}
	if !decode(w, r, &q) {
		return
	}
	if !validQris(q.Proof) {
		writeErr(w, 400, "Unggah bukti transfer berupa gambar PNG, JPEG, atau WebP (maksimal 300 KB)")
		return
	}
	q.Note = strings.TrimSpace(q.Note)
	if len(q.Note) > 200 {
		writeErr(w, 400, "Catatan maksimal 200 karakter")
		return
	}
	a.s.Mu.Lock()
	defer a.s.Mu.Unlock()
	u := a.s.DB.Users[uid(r)]
	for _, rq := range a.s.DB.Requests {
		if rq.UserID == u.ID && rq.Type == "dues" && rq.Status == "pending" {
			writeErr(w, 409, "Pembayaran sebelumnya masih menunggu persetujuan admin")
			return
		}
	}
	if u.Dues <= 0 {
		writeErr(w, 409, "Tidak ada tanggungan yang perlu dibayar")
		return
	}
	// the debt is settled in one payment: no instalments
	if q.Amount != u.Dues {
		writeErr(w, 400, "Tanggungan harus dibayar lunas sekaligus (Rp"+fmtIDR(u.Dues)+")")
		return
	}
	rq := &domain.WalletRequest{ID: store.NewID(), UserID: u.ID, Type: "dues", Amount: q.Amount, Note: q.Note, Proof: q.Proof, Status: "pending", CreatedAt: time.Now()}
	a.s.DB.Requests[rq.ID] = rq
	a.s.MarkDirty()
	a.hub.ToRole(realtime.Event{Type: "admin_refresh", Data: "requests"}, domain.RoleAdmin)
	writeJSON(w, 201, rq.Public())
}

func fmtIDR(v int64) string {
	s := ""
	n := v
	if n == 0 {
		return "0"
	}
	for n > 0 {
		part := n % 1000
		n /= 1000
		if n > 0 {
			s = "." + pad3(part) + s
		} else {
			s = itoa(part) + s
		}
	}
	return s
}

func pad3(n int64) string {
	s := itoa(n)
	for len(s) < 3 {
		s = "0" + s
	}
	return s
}

func itoa(n int64) string {
	if n == 0 {
		return "0"
	}
	b := []byte{}
	for n > 0 {
		b = append([]byte{byte('0' + n%10)}, b...)
		n /= 10
	}
	return string(b)
}
