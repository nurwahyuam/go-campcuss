// Package httpapi wires the REST + SSE API: routing, middleware and handlers.
package httpapi

import (
	"log"
	"net/http"
	"time"

	"gocampcuss/internal/auth"
	"gocampcuss/internal/config"
	"gocampcuss/internal/domain"
	"gocampcuss/internal/realtime"
	"gocampcuss/internal/store"
)

// Server holds the dependencies shared by all handlers.
type Server struct {
	s       *store.Store
	hub     *realtime.Hub
	tickets *auth.TicketStore
	authLim *auth.Limiter
	loc     *time.Location
	cfg     config.Config
	trails  *trailStore
	chats   *chatStore
}

// New creates a Server. Call Seed once before serving and RunHousekeeping in a goroutine.
func New(st *store.Store, cfg config.Config) *Server {
	return &Server{
		s:       st,
		hub:     realtime.NewHub(),
		tickets: auth.NewTicketStore(),
		authLim: auth.NewLimiter(20, time.Minute),
		loc:     cfg.Location(),
		cfg:     cfg,
		trails:  newTrailStore(),
		chats:   newChatStore(),
	}
}

// Handler returns the fully configured HTTP handler.
func (a *Server) Handler() http.Handler {
	mux := http.NewServeMux()
	cust := a.authed(domain.RoleCustomer)
	drv := a.authed(domain.RoleDriver)
	adm := a.authed(domain.RoleAdmin)
	anyRole := a.authed()
	cd := a.authed(domain.RoleCustomer, domain.RoleDriver)

	mux.HandleFunc("GET /api/health", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, 200, map[string]string{"status": "ok"})
	})

	// public
	mux.HandleFunc("GET /api/config", a.handleConfig)
	mux.HandleFunc("GET /api/locations/{id}/image", a.handleLocationImage)
	mux.HandleFunc("POST /api/auth/register", a.handleRegister)
	mux.HandleFunc("POST /api/auth/login", a.handleLogin)

	// any logged-in user
	mux.HandleFunc("GET /api/me", anyRole(a.handleMe))
	mux.HandleFunc("PATCH /api/me", anyRole(a.handleUpdateMe))
	mux.HandleFunc("PUT /api/me/avatar", cust(a.handleSetAvatar))
	mux.HandleFunc("PUT /api/me/password", anyRole(a.handleChangePassword))
	mux.HandleFunc("POST /api/events/ticket", anyRole(a.handleTicket))
	mux.HandleFunc("GET /api/events", a.handleEvents)
	mux.HandleFunc("GET /api/wallet", drv(a.handleWallet))
	mux.HandleFunc("POST /api/wallet/pay-dues", drv(a.handlePayDues))
	mux.HandleFunc("GET /api/driver/docs", drv(a.handleDriverGetDocs))
	mux.HandleFunc("PUT /api/driver/docs/{kind}", drv(a.handleDriverPutDoc))
	mux.HandleFunc("GET /api/admin/users/{id}/docs", adm(a.handleAdminGetDocs))
	mux.HandleFunc("POST /api/admin/users/{id}/docs/{kind}", adm(a.handleAdminReviewDoc))
	mux.HandleFunc("GET /api/wallet/pay-info", drv(a.handlePayInfo))
	mux.HandleFunc("PUT /api/admin/pay-info", adm(a.handleAdminPutPayInfo))
	mux.HandleFunc("GET /api/admin/requests/{id}/proof", adm(a.handleAdminProof))
	mux.HandleFunc("GET /api/orders", cd(a.handleListOrders))
	mux.HandleFunc("GET /api/orders/{id}", anyRole(a.handleGetOrder))
	mux.HandleFunc("GET /api/orders/{id}/chat", cd(a.handleChatList))
	mux.HandleFunc("POST /api/orders/{id}/chat", cd(a.handleChatSend))
	mux.HandleFunc("GET /api/orders/{id}/chat/meta", cd(a.handleChatMeta))
	mux.HandleFunc("POST /api/orders/{id}/chat/read", cd(a.handleChatRead))

	// customer
	mux.HandleFunc("POST /api/fare", cust(a.handleFare))
	mux.HandleFunc("POST /api/orders", cust(a.handleCreateOrder))
	mux.HandleFunc("POST /api/orders/{id}/rate", cust(a.handleRate))
	mux.HandleFunc("POST /api/orders/{id}/paid", cust(a.handleMarkPaid))
	mux.HandleFunc("GET /api/qris", anyRole(a.handleGetQris))

	// both parties
	mux.HandleFunc("POST /api/orders/{id}/cancel", cd(a.handleCancel))

	// driver
	mux.HandleFunc("POST /api/driver/status", drv(a.handleDriverStatus))
	mux.HandleFunc("PUT /api/driver/qris", drv(a.handleDriverPutQris))
	mux.HandleFunc("DELETE /api/driver/qris", drv(a.handleDriverDelQris))
	mux.HandleFunc("POST /api/driver/location", drv(a.handleDriverLocation))
	mux.HandleFunc("GET /api/driver/available", drv(a.handleAvailable))
	mux.HandleFunc("GET /api/driver/stats", drv(a.handleDriverStats))
	mux.HandleFunc("POST /api/orders/{id}/accept", drv(a.handleAccept))
	mux.HandleFunc("POST /api/orders/{id}/status", drv(a.handleAdvance))

	// admin
	mux.HandleFunc("GET /api/admin/stats", adm(a.handleAdminStats))
	mux.HandleFunc("GET /api/admin/live", adm(a.handleAdminLive))
	mux.HandleFunc("GET /api/admin/users", adm(a.handleAdminUsers))
	mux.HandleFunc("PATCH /api/admin/users/{id}", adm(a.handleAdminPatchUser))
	mux.HandleFunc("POST /api/admin/users/{id}/adjust", adm(a.handleAdminAdjust))
	mux.HandleFunc("GET /api/admin/orders", adm(a.handleAdminOrders))
	mux.HandleFunc("POST /api/admin/orders/{id}/cancel", adm(a.handleAdminCancel))
	mux.HandleFunc("POST /api/admin/orders/{id}/confirm-payment", adm(a.handleAdminConfirmPayment))
	mux.HandleFunc("GET /api/admin/users/{id}/qris", adm(a.handleAdminGetUserQris))
	mux.HandleFunc("POST /api/admin/users/{id}/qris", adm(a.handleAdminReviewQris))
	mux.HandleFunc("GET /api/admin/requests", adm(a.handleAdminRequests))
	mux.HandleFunc("POST /api/admin/requests/{id}/{action}", adm(a.handleAdminResolve))
	mux.HandleFunc("GET /api/admin/settings", adm(a.handleAdminGetSettings))
	mux.HandleFunc("PUT /api/admin/settings", adm(a.handleAdminPutSettings))
	mux.HandleFunc("POST /api/admin/locations", adm(a.handleAdminAddLocation))
	mux.HandleFunc("PUT /api/admin/locations/{id}", adm(a.handleAdminEditLocation))
	mux.HandleFunc("DELETE /api/admin/locations/{id}", adm(a.handleAdminDelLocation))
	mux.HandleFunc("PUT /api/admin/locations/{id}/image", adm(a.handleAdminSetLocationImage))
	mux.HandleFunc("DELETE /api/admin/locations/{id}/image", adm(a.handleAdminDelLocationImage))

	mux.HandleFunc("/api/", func(w http.ResponseWriter, r *http.Request) {
		writeErr(w, 404, "Endpoint tidak ditemukan")
	})

	// optional: serve the built React app (SPA fallback)
	if dir := a.cfg.StaticDir; dirExists(dir) {
		log.Printf("serving frontend from %s", dir)
		mux.Handle("/", spaHandler(dir))
	} else {
		mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "text/plain; charset=utf-8")
			_, _ = w.Write([]byte("Go Campcuss API berjalan. Frontend: jalankan `npm run dev` di folder frontend, atau build ke frontend/dist.\n"))
		})
	}
	return withCommon(a.cfg.CORSOrigin, mux)
}
