package httpapi

import (
	"net/http"
	"strings"

	"gocampcuss/internal/domain"
	"gocampcuss/internal/realtime"
)

var docLabels = map[string]string{"photo": "Foto profil", "ktp": "KTP", "ktm": "KTM", "sim": "SIM"}

func docLabel(u *domain.User, kind string) string {
	if kind == "sim" {
		return u.SimLabel()
	}
	return docLabels[kind]
}

// docsBlockedMsg explains why a driver cannot work yet.
func docsBlockedMsg(u *domain.User) string {
	if len(u.DocsMissing()) > 0 {
		return "Lengkapi profil dulu: unggah foto, KTP, KTM, dan " + u.SimLabel() + " di menu Akun"
	}
	return "Dokumen kamu sedang diperiksa admin. Kamu bisa online setelah semuanya disetujui"
}

// pushProfileLocked tells a driver's open apps how their documents stand.
func (a *Server) pushProfileLocked(u *domain.User) {
	a.hub.ToUsers(realtime.Event{Type: "profile", Data: map[string]any{
		"docs_missing": u.DocsMissing(), "docs_pending": u.DocsPending(), "doc_states": u.DocStates(),
		"profile_complete": u.DocsApproved(), "sim_label": u.SimLabel(), "online": u.Online}}, u.ID)
}

func docImages(u *domain.User) (map[string]string, map[string]domain.DocReview) {
	docs, rev := map[string]string{}, map[string]domain.DocReview{}
	for _, k := range domain.DocKinds {
		docs[k] = *u.Doc(k)
		if r, ok := u.DocReview[k]; ok {
			rev[k] = r
		}
	}
	return docs, rev
}

// handleDriverGetDocs returns the driver's own documents with their review state (and why one was rejected).
func (a *Server) handleDriverGetDocs(w http.ResponseWriter, r *http.Request) {
	a.s.Mu.RLock()
	defer a.s.Mu.RUnlock()
	u := a.s.DB.Users[uid(r)]
	docs, rev := docImages(u)
	writeJSON(w, 200, map[string]any{"docs": docs, "states": u.DocStates(), "reviews": rev, "sim_label": u.SimLabel()})
}

// handleDriverPutDoc stores one document image and sends it to the admin for review. Allowed while the account
// still awaits approval. Replacing an approved document sends it back to review, so the driver goes offline.
func (a *Server) handleDriverPutDoc(w http.ResponseWriter, r *http.Request) {
	kind := r.PathValue("kind")
	var q struct {
		Image string `json:"image"`
	}
	if !decode(w, r, &q) {
		return
	}
	a.s.Mu.Lock()
	defer a.s.Mu.Unlock()
	u := a.s.DB.Users[uid(r)]
	slot := u.Doc(kind)
	if slot == nil {
		writeErr(w, 404, "Jenis dokumen tidak dikenal")
		return
	}
	if !validQris(q.Image) {
		writeErr(w, 400, docLabel(u, kind)+" harus berupa gambar PNG, JPEG, atau WebP (maksimal 300 KB)")
		return
	}
	*slot = q.Image
	if u.DocReview == nil {
		u.DocReview = map[string]domain.DocReview{}
	}
	u.DocReview[kind] = domain.DocReview{Status: "pending"}
	if u.ActiveOrder == "" {
		u.Online = false
	}
	if len(u.DocsMissing()) == 0 {
		a.notifyAdminsLocked("Dokumen driver menunggu diperiksa", u.Name+" melengkapi foto, KTP, KTM, dan SIM. Periksa di menu Pengguna.")
	}
	a.pushProfileLocked(u)
	a.s.MarkDirty()
	a.hub.ToRole(realtime.Event{Type: "admin_refresh", Data: "users"}, domain.RoleAdmin)
	writeJSON(w, 200, u.Public())
}

// handleAdminGetDocs returns a driver's documents for review.
func (a *Server) handleAdminGetDocs(w http.ResponseWriter, r *http.Request) {
	a.s.Mu.RLock()
	defer a.s.Mu.RUnlock()
	u := a.s.DB.Users[r.PathValue("id")]
	if u == nil || u.Role != domain.RoleDriver {
		writeErr(w, 404, "Driver tidak ditemukan")
		return
	}
	docs, rev := docImages(u)
	writeJSON(w, 200, map[string]any{"name": u.Name, "sim_label": u.SimLabel(), "docs": docs, "states": u.DocStates(), "reviews": rev})
}

// handleAdminReviewDoc approves or rejects one document. A rejected image is removed and the driver is asked
// to upload it again; any change that leaves the profile unapproved takes an idle driver offline.
func (a *Server) handleAdminReviewDoc(w http.ResponseWriter, r *http.Request) {
	var q struct {
		Approve bool   `json:"approve"`
		Reason  string `json:"reason"`
	}
	if !decode(w, r, &q) {
		return
	}
	q.Reason = strings.TrimSpace(q.Reason)
	if len(q.Reason) > 200 {
		writeErr(w, 400, "Alasan maksimal 200 karakter")
		return
	}
	a.s.Mu.Lock()
	defer a.s.Mu.Unlock()
	u := a.s.DB.Users[r.PathValue("id")]
	if u == nil || u.Role != domain.RoleDriver {
		writeErr(w, 404, "Driver tidak ditemukan")
		return
	}
	kind := r.PathValue("kind")
	slot := u.Doc(kind)
	if slot == nil {
		writeErr(w, 404, "Jenis dokumen tidak dikenal")
		return
	}
	if *slot == "" {
		writeErr(w, 409, "Dokumen belum diunggah")
		return
	}
	if u.DocReview == nil {
		u.DocReview = map[string]domain.DocReview{}
	}
	label := docLabel(u, kind)
	if q.Approve {
		u.DocReview[kind] = domain.DocReview{Status: "approved"}
		if u.DocsApproved() {
			a.notifyLocked(u.ID, "Dokumen disetujui", "Semua dokumenmu sudah disetujui. Kamu bisa online dan menerima order.", "success")
		} else {
			a.notifyLocked(u.ID, "Dokumen disetujui", label+" kamu disetujui.", "success")
		}
	} else {
		*slot = ""
		u.DocReview[kind] = domain.DocReview{Status: "rejected", Reason: q.Reason}
		msg := label + " kamu ditolak admin. Unggah ulang di menu Akun."
		if q.Reason != "" {
			msg = label + " kamu ditolak admin: " + q.Reason + ". Unggah ulang di menu Akun."
		}
		a.notifyLocked(u.ID, "Dokumen perlu diunggah ulang", msg, "info")
	}
	if !u.DocsApproved() && u.ActiveOrder == "" {
		u.Online = false
	}
	a.pushProfileLocked(u)
	a.s.MarkDirty()
	a.hub.ToRole(realtime.Event{Type: "admin_refresh", Data: "users"}, domain.RoleAdmin)
	writeJSON(w, 200, u.Public())
}
