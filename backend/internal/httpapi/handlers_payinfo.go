package httpapi

import (
	"net/http"
	"regexp"
	"strings"

	"gocampcuss/internal/domain"
)

var payKinds = map[string]bool{"bank": true, "ovo": true, "dana": true, "shopeepay": true, "gopay": true, "other": true}
var payNumber = regexp.MustCompile(`^[0-9 .-]{3,32}$`)

// handlePayInfo tells a driver where to send the payment for their fee debt.
func (a *Server) handlePayInfo(w http.ResponseWriter, r *http.Request) {
	a.s.Mu.RLock()
	defer a.s.Mu.RUnlock()
	st := a.s.DB.Settings
	methods := st.PayMethods
	if methods == nil {
		methods = []domain.PayMethod{}
	}
	writeJSON(w, 200, map[string]any{"methods": methods, "qris": st.PayQris, "instructions": st.TopupInstructions})
}

// handleAdminPutPayInfo replaces the admin's payment QRIS image and account list.
func (a *Server) handleAdminPutPayInfo(w http.ResponseWriter, r *http.Request) {
	var q struct {
		Qris    string             `json:"qris"`
		Methods []domain.PayMethod `json:"methods"`
	}
	if !decode(w, r, &q) {
		return
	}
	if q.Qris != "" && !validQris(q.Qris) {
		writeErr(w, 400, "QRIS harus gambar PNG, JPEG, atau WebP (maksimal 300 KB)")
		return
	}
	if len(q.Methods) > 10 {
		writeErr(w, 400, "Maksimal 10 rekening / e-wallet")
		return
	}
	for i := range q.Methods {
		m := &q.Methods[i]
		m.Name, m.Holder, m.Number = strings.TrimSpace(m.Name), strings.TrimSpace(m.Holder), strings.TrimSpace(m.Number)
		if !payKinds[m.Kind] || m.Name == "" || len(m.Name) > 30 || len(m.Holder) > 60 || !payNumber.MatchString(m.Number) {
			writeErr(w, 400, "Data rekening / e-wallet ke-"+itoa(int64(i+1))+" tidak valid (nama wajib, nomor 3-32 digit)")
			return
		}
	}
	if q.Methods == nil {
		q.Methods = []domain.PayMethod{}
	}
	a.s.Mu.Lock()
	a.s.DB.Settings.PayQris, a.s.DB.Settings.PayMethods = q.Qris, q.Methods
	a.s.MarkDirty()
	a.s.Mu.Unlock()
	writeJSON(w, 200, map[string]any{"methods": q.Methods, "qris": q.Qris})
}

// handleAdminProof returns the transfer receipt a driver attached to a payment request.
func (a *Server) handleAdminProof(w http.ResponseWriter, r *http.Request) {
	a.s.Mu.RLock()
	defer a.s.Mu.RUnlock()
	rq := a.s.DB.Requests[r.PathValue("id")]
	if rq == nil || rq.Proof == "" {
		writeErr(w, 404, "Bukti transfer tidak ada")
		return
	}
	writeJSON(w, 200, map[string]string{"image": rq.Proof})
}
