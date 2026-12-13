package httpapi

import (
	"encoding/base64"
	"net/http"
	"strings"

	"gocampcuss/internal/domain"
	"gocampcuss/internal/realtime"
)

const (
	maxQrisChars = 400_000 // data URL length
	maxQrisBytes = 300_000 // decoded image
)

var qrisPrefixes = map[string]string{
	"data:image/png;base64,":  "image/png",
	"data:image/jpeg;base64,": "image/jpeg",
	"data:image/webp;base64,": "image/webp",
}

// validQris checks that s is a small PNG/JPEG/WebP data URL whose bytes really are that image type.
func validQris(s string) bool {
	if len(s) > maxQrisChars {
		return false
	}
	for prefix, mime := range qrisPrefixes {
		if !strings.HasPrefix(s, prefix) {
			continue
		}
		raw, err := base64.StdEncoding.DecodeString(s[len(prefix):])
		if err != nil || len(raw) == 0 || len(raw) > maxQrisBytes {
			return false
		}
		return http.DetectContentType(raw) == mime
	}
	return false
}

// handleGetQris returns a QRIS image:
//   - a driver gets their own (any status), so they can preview it;
//   - a customer gets the approved QRIS of the driver of their order, only while that order awaits payment.
func (a *Server) handleGetQris(w http.ResponseWriter, r *http.Request) {
	id := uid(r)
	a.s.Mu.RLock()
	defer a.s.Mu.RUnlock()
	u := a.s.DB.Users[id]
	switch u.Role {
	case domain.RoleDriver:
		if u.QrisImage == "" {
			writeErr(w, 404, "Belum ada QRIS")
			return
		}
		writeJSON(w, 200, map[string]string{"image": u.QrisImage, "status": u.QrisStatus})
		return
	case domain.RoleCustomer:
		o := a.s.DB.Orders[u.ActiveOrder]
		if o != nil && o.CustomerID == id && o.Status == domain.StPayment && o.Payment == "qris" {
			if d := a.s.DB.Users[o.DriverID]; d != nil && d.QrisStatus == "approved" && d.QrisImage != "" {
				writeJSON(w, 200, map[string]string{"image": d.QrisImage, "status": d.QrisStatus, "driver_name": d.Name})
				return
			}
		}
	}
	writeErr(w, 404, "QRIS tidak tersedia")
}

// driver can't change the QRIS while it is being used to pay an order
func (a *Server) driverPayingLocked(u *domain.User) bool {
	o := a.s.DB.Orders[u.ActiveOrder]
	return o != nil && o.Payment == "qris" && isActive(o.Status)
}

func (a *Server) handleDriverPutQris(w http.ResponseWriter, r *http.Request) {
	var q struct {
		Image string `json:"image"`
	}
	if !decode(w, r, &q) {
		return
	}
	if !validQris(q.Image) {
		writeErr(w, 400, "Gambar QRIS harus PNG, JPG, atau WebP dengan ukuran maksimal 300 KB")
		return
	}
	a.s.Mu.Lock()
	defer a.s.Mu.Unlock()
	u := a.s.DB.Users[uid(r)]
	if a.driverPayingLocked(u) {
		writeErr(w, 409, "Selesaikan pesanan QRIS yang berjalan dulu")
		return
	}
	u.QrisImage, u.QrisStatus = q.Image, "pending"
	a.s.MarkDirty()
	a.notifyAdminsLocked("QRIS driver menunggu persetujuan", u.Name+" mengunggah QRIS.")
	a.hub.ToRole(realtime.Event{Type: "admin_refresh", Data: "users"}, domain.RoleAdmin)
	writeJSON(w, 200, map[string]string{"status": u.QrisStatus})
}

func (a *Server) handleDriverDelQris(w http.ResponseWriter, r *http.Request) {
	a.s.Mu.Lock()
	defer a.s.Mu.Unlock()
	u := a.s.DB.Users[uid(r)]
	if a.driverPayingLocked(u) {
		writeErr(w, 409, "Selesaikan pesanan QRIS yang berjalan dulu")
		return
	}
	u.QrisImage, u.QrisStatus = "", ""
	a.s.MarkDirty()
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *Server) handleAdminGetUserQris(w http.ResponseWriter, r *http.Request) {
	a.s.Mu.RLock()
	defer a.s.Mu.RUnlock()
	u := a.s.DB.Users[r.PathValue("id")]
	if u == nil || u.Role != domain.RoleDriver || u.QrisImage == "" {
		writeErr(w, 404, "QRIS tidak ditemukan")
		return
	}
	writeJSON(w, 200, map[string]string{"image": u.QrisImage, "status": u.QrisStatus, "name": u.Name})
}

// handleAdminReviewQris approves or rejects a driver QRIS ({"approve": bool}).
func (a *Server) handleAdminReviewQris(w http.ResponseWriter, r *http.Request) {
	var q struct {
		Approve bool `json:"approve"`
	}
	if !decode(w, r, &q) {
		return
	}
	a.s.Mu.Lock()
	defer a.s.Mu.Unlock()
	u := a.s.DB.Users[r.PathValue("id")]
	if u == nil || u.Role != domain.RoleDriver || u.QrisImage == "" {
		writeErr(w, 404, "QRIS tidak ditemukan")
		return
	}
	if q.Approve {
		u.QrisStatus = "approved"
		a.notifyLocked(u.ID, "QRIS disetujui", "Kamu sekarang bisa menerima pesanan dengan pembayaran QRIS.", "success")
	} else {
		u.QrisStatus, u.QrisImage = "rejected", ""
		a.notifyLocked(u.ID, "QRIS ditolak", "Gambar QRIS tidak sesuai. Unggah ulang QRIS yang benar di menu Akun.", "error")
	}
	a.s.MarkDirty()
	writeJSON(w, 200, map[string]string{"status": u.QrisStatus})
}

// handleAdminConfirmPayment lets the admin complete an order that waits for its QRIS payment
// (for example when the driver cannot do it).
func (a *Server) handleAdminConfirmPayment(w http.ResponseWriter, r *http.Request) {
	a.s.Mu.Lock()
	defer a.s.Mu.Unlock()
	o := a.s.DB.Orders[r.PathValue("id")]
	if o == nil {
		writeErr(w, 404, "Pesanan tidak ditemukan")
		return
	}
	if o.Status != domain.StPayment {
		writeErr(w, 409, "Pesanan tidak sedang menunggu pembayaran")
		return
	}
	d := a.s.DB.Users[o.DriverID]
	a.completeLocked(o, d)
	a.s.MarkDirty()
	a.notifyLocked(o.DriverID, "Pesanan diselesaikan admin", "Pesanan "+o.Code+" ditandai selesai oleh admin.", "info")
	a.pushOrderLocked(o)
	a.hub.ToRole(realtime.Event{Type: "admin_refresh", Data: "orders"}, domain.RoleAdmin)
	writeJSON(w, 200, a.viewOrderLocked(o, domain.RoleAdmin))
}
