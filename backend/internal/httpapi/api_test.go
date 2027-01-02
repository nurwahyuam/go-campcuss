package httpapi_test

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"gocampcuss/internal/config"
	"gocampcuss/internal/httpapi"
	"gocampcuss/internal/store"
)

type env struct {
	t   *testing.T
	url string
	api *httpapi.Server
}

func newEnv(t *testing.T) *env {
	t.Helper()
	cfg := config.Config{
		DataFile: filepath.Join(t.TempDir(), "db.json"), CORSOrigin: "*",
		AdminEmail: "admin@test.id", AdminPassword: "Admin#12345", SeedDemo: true, TZName: "UTC",
		StaticDir: "/nonexistent",
	}
	st, err := store.Open(cfg.DataFile)
	if err != nil {
		t.Fatal(err)
	}
	api := httpapi.New(st, cfg)
	api.Seed()
	ts := httptest.NewServer(api.Handler())
	t.Cleanup(func() { ts.Close(); st.Close() })
	return &env{t: t, url: ts.URL, api: api}
}

// call performs a JSON request and decodes the response into out (if non-nil). It returns the status code.
func (e *env) call(method, path, token string, body, out any) int {
	e.t.Helper()
	var rd *bytes.Reader
	if body != nil {
		b, _ := json.Marshal(body)
		rd = bytes.NewReader(b)
	} else {
		rd = bytes.NewReader(nil)
	}
	req, _ := http.NewRequest(method, e.url+"/api"+path, rd)
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		e.t.Fatal(err)
	}
	defer res.Body.Close()
	if out != nil {
		_ = json.NewDecoder(res.Body).Decode(out)
	}
	return res.StatusCode
}

func (e *env) login(email, pw string) string {
	e.t.Helper()
	var r struct {
		Token string `json:"token"`
	}
	if c := e.call("POST", "/auth/login", "", map[string]string{"email": email, "password": pw}, &r); c != 200 {
		e.t.Fatalf("login %s: status %d", email, c)
	}
	return r.Token
}

// dues returns the driver's current fee debt (tanggungan).
func (e *env) dues(tok string) int64 {
	e.t.Helper()
	var w struct {
		Dues int64 `json:"dues"`
	}
	e.call("GET", "/wallet", tok, nil, &w)
	return w.Dues
}

var (
	pickup  = map[string]any{"lat": -7.4478, "lng": 112.7183, "address": "Gerbang Utama"}
	dropoff = map[string]any{"lat": -7.4460, "lng": 112.7201, "address": "Kantin Pusat"}
)

func orderBody(payment string) map[string]any {
	return map[string]any{"service": "ride", "pickup": pickup, "dropoff": dropoff, "distance_km": 0.35, "payment": payment}
}

func TestAuthAndRBAC(t *testing.T) {
	e := newEnv(t)
	if c := e.call("POST", "/auth/login", "", map[string]string{"email": "budi@campcuss.id", "password": "salah"}, nil); c != 401 {
		t.Fatalf("wrong password: got %d want 401", c)
	}
	cust := e.login("budi@campcuss.id", "Demo#12345")
	drv := e.login("dewi@campcuss.id", "Demo#12345")
	adm := e.login("admin@test.id", "Admin#12345")

	if c := e.call("GET", "/me", "", nil, nil); c != 401 {
		t.Fatalf("no token: got %d", c)
	}
	if c := e.call("GET", "/admin/stats", cust, nil, nil); c != 403 {
		t.Fatalf("customer on admin route: got %d want 403", c)
	}
	if c := e.call("POST", "/orders", drv, orderBody("cash"), nil); c != 403 {
		t.Fatalf("driver creating order: got %d want 403", c)
	}
	if c := e.call("GET", "/admin/stats", adm, nil, nil); c != 200 {
		t.Fatalf("admin stats: got %d", c)
	}
}

func TestRegisterDriverNeedsApproval(t *testing.T) {
	e := newEnv(t)
	body := map[string]any{"name": "Driver Baru", "email": "baru@test.id", "phone": "081234567890", "password": "password1", "role": "driver",
		"vehicle": map[string]any{"type": "motor", "plate": "L 9 XX", "model": "Vario", "color": "Merah"}}
	var r struct {
		Token string `json:"token"`
		User  struct {
			Status string `json:"status"`
		} `json:"user"`
	}
	if c := e.call("POST", "/auth/register", "", body, &r); c != 201 || r.User.Status != "pending" {
		t.Fatalf("register: code %d status %q", c, r.User.Status)
	}
	if c := e.call("POST", "/driver/status", r.Token, map[string]any{"online": true, "lat": -7.44, "lng": 112.71}, nil); c != 403 {
		t.Fatalf("pending driver going online: got %d want 403", c)
	}
	if c := e.call("POST", "/auth/register", "", body, nil); c != 409 {
		t.Fatalf("duplicate email: got %d want 409", c)
	}
}

// a real 1x1 PNG, so the server's content sniffing accepts it
const tinyPNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="

// enableQris gives the driver an approved QRIS (upload + admin approval).
func (e *env) enableQris(t *testing.T, drv, adm, driverID string) {
	t.Helper()
	if c := e.call("PUT", "/driver/qris", drv, map[string]string{"image": tinyPNG}, nil); c != 200 {
		t.Fatalf("upload QRIS: %d", c)
	}
	if c := e.call("POST", "/admin/users/"+driverID+"/qris", adm, map[string]bool{"approve": true}, nil); c != 200 {
		t.Fatalf("approve QRIS: %d", c)
	}
}

// toPayment drives a QRIS order up to the "waiting for payment" state.
func (e *env) toPayment(t *testing.T, cust, drv string) (id string, fee int64) {
	t.Helper()
	var o struct {
		ID  string
		Fee int64
	}
	if c := e.call("POST", "/orders", cust, orderBody("qris"), &o); c != 201 {
		t.Fatalf("create qris order: %d", c)
	}
	if c := e.call("POST", "/orders/"+o.ID+"/accept", drv, nil, nil); c != 200 {
		t.Fatalf("accept: %d", c)
	}
	for _, st := range []string{"arrived", "ongoing", "payment"} {
		if c := e.call("POST", "/orders/"+o.ID+"/status", drv, map[string]string{"status": st}, nil); c != 200 {
			t.Fatalf("advance to %s: %d", st, c)
		}
	}
	return o.ID, o.Fee
}

func (e *env) driverID(t *testing.T, tok string) string {
	t.Helper()
	var me struct{ ID string }
	e.call("GET", "/me", tok, nil, &me)
	return me.ID
}

func TestDriverQRISUploadAndApproval(t *testing.T) {
	e := newEnv(t)
	cust := e.login("budi@campcuss.id", "Demo#12345")
	drv := e.login("dewi@campcuss.id", "Demo#12345")
	adm := e.login("admin@test.id", "Admin#12345")
	did := e.driverID(t, drv)
	e.call("POST", "/driver/status", drv, map[string]any{"online": true, "lat": -7.4470, "lng": 112.7189}, nil)

	if c := e.call("POST", "/orders", cust, orderBody("qris"), nil); c != 409 {
		t.Fatalf("QRIS before any driver has one: got %d want 409", c)
	}
	for name, img := range map[string]string{
		"not a data url": "https://evil.example/qris.png",
		"wrong bytes":    "data:image/png;base64,SGVsbG8gd29ybGQ=",
		"svg":            "data:image/svg+xml;base64,PHN2Zy8+",
		"too big":        "data:image/png;base64," + strings.Repeat("A", 450_000),
	} {
		if c := e.call("PUT", "/driver/qris", drv, map[string]string{"image": img}, nil); c != 400 {
			t.Fatalf("%s: got %d want 400", name, c)
		}
	}
	if c := e.call("PUT", "/driver/qris", cust, map[string]string{"image": tinyPNG}, nil); c != 403 {
		t.Fatalf("customer uploading QRIS: got %d want 403", c)
	}
	if c := e.call("PUT", "/driver/qris", drv, map[string]string{"image": tinyPNG}, nil); c != 200 {
		t.Fatalf("upload: %d", c)
	}
	// pending is not enough: no QRIS orders yet, and the status is visible to the driver
	if c := e.call("POST", "/orders", cust, orderBody("qris"), nil); c != 409 {
		t.Fatalf("QRIS with only a pending driver QRIS: got %d want 409", c)
	}
	var mine struct{ Status string }
	e.call("GET", "/qris", drv, nil, &mine)
	if mine.Status != "pending" {
		t.Fatalf("status = %q", mine.Status)
	}
	if c := e.call("GET", "/admin/users/"+did+"/qris", cust, nil, nil); c != 403 {
		t.Fatalf("customer reading a driver QRIS: %d", c)
	}
	if c := e.call("GET", "/admin/users/"+did+"/qris", adm, nil, nil); c != 200 {
		t.Fatalf("admin reading it: %d", c)
	}
	if c := e.call("POST", "/admin/users/"+did+"/qris", drv, map[string]bool{"approve": true}, nil); c != 403 {
		t.Fatalf("driver approving own QRIS: %d", c)
	}
	// reject clears the image and tells the driver to upload again
	e.call("POST", "/admin/users/"+did+"/qris", adm, map[string]bool{"approve": false}, nil)
	if c := e.call("GET", "/qris", drv, nil, nil); c != 404 {
		t.Fatalf("rejected image must be gone: %d", c)
	}
	e.enableQris(t, drv, adm, did)
	var cfg struct {
		Available bool `json:"qris_available"`
	}
	e.call("GET", "/config", "", nil, &cfg)
	if !cfg.Available {
		t.Fatal("config should report QRIS as available")
	}
	// uploading a new image needs a new approval
	e.call("PUT", "/driver/qris", drv, map[string]string{"image": tinyPNG}, nil)
	if c := e.call("POST", "/orders", cust, orderBody("qris"), nil); c != 409 {
		t.Fatalf("re-uploaded QRIS must wait for approval: got %d", c)
	}
}

func TestWalletIsNoLongerAPaymentMethod(t *testing.T) {
	e := newEnv(t)
	cust := e.login("budi@campcuss.id", "Demo#12345")
	if c := e.call("POST", "/orders", cust, orderBody("wallet"), nil); c != 400 {
		t.Fatalf("wallet payment: got %d want 400", c)
	}
}

// QRIS lifecycle: the customer pays the driver's own QRIS at the destination; like cash, the platform fee becomes driver dues.
func TestOrderLifecycleQRIS(t *testing.T) {
	e := newEnv(t)
	cust := e.login("budi@campcuss.id", "Demo#12345")
	drv := e.login("dewi@campcuss.id", "Demo#12345")
	adm := e.login("admin@test.id", "Admin#12345")
	did := e.driverID(t, drv)
	e.enableQris(t, drv, adm, did)
	e.call("POST", "/driver/status", drv, map[string]any{"online": true, "lat": -7.4470, "lng": 112.7189}, nil)
	drvStart := e.dues(drv)

	var o struct {
		ID, Status string
		Fee        int64
	}
	if c := e.call("POST", "/orders", cust, orderBody("qris"), &o); c != 201 || o.Status != "searching" {
		t.Fatalf("create: code %d status %q", c, o.Status)
	}
	// a driver whose QRIS is not (or no longer) approved cannot take it
	e.call("PUT", "/driver/qris", drv, map[string]string{"image": tinyPNG}, nil)
	if c := e.call("POST", "/orders/"+o.ID+"/accept", drv, nil, nil); c != 409 {
		t.Fatalf("driver with a pending QRIS accepting: got %d want 409", c)
	}
	e.call("POST", "/admin/users/"+did+"/qris", adm, map[string]bool{"approve": true}, nil)
	if c := e.call("POST", "/orders/"+o.ID+"/accept", drv, nil, nil); c != 200 {
		t.Fatalf("accept after approval: %d", c)
	}
	e.call("POST", "/orders/"+o.ID+"/status", drv, map[string]string{"status": "arrived"}, nil)
	e.call("POST", "/orders/"+o.ID+"/status", drv, map[string]string{"status": "ongoing"}, nil)
	if c := e.call("POST", "/orders/"+o.ID+"/status", drv, map[string]string{"status": "completed"}, nil); c != 409 {
		t.Fatalf("completing a QRIS order without the payment step: got %d want 409", c)
	}
	if c := e.call("PUT", "/driver/qris", drv, map[string]string{"image": tinyPNG}, nil); c != 409 {
		t.Fatalf("changing QRIS during a QRIS order: got %d want 409", c)
	}
	if c := e.call("POST", "/orders/"+o.ID+"/status", drv, map[string]string{"status": "payment"}, nil); c != 200 {
		t.Fatalf("arrive at destination: %d", c)
	}
	var qr struct {
		Image  string
		Driver string `json:"driver_name"`
	}
	if c := e.call("GET", "/qris", cust, nil, &qr); c != 200 || qr.Image != tinyPNG || qr.Driver == "" {
		t.Fatalf("customer must see the driver's QRIS: %d %+v", c, qr)
	}
	if c := e.call("POST", "/orders/"+o.ID+"/cancel", cust, map[string]string{}, nil); c != 409 {
		t.Fatalf("cancel while paying: got %d want 409", c)
	}
	if c := e.call("POST", "/orders/"+o.ID+"/paid", drv, nil, nil); c != 403 {
		t.Fatalf("driver marking paid: got %d want 403", c)
	}
	if c := e.call("POST", "/orders/"+o.ID+"/paid", cust, nil, nil); c != 200 {
		t.Fatalf("customer marks paid: %d", c)
	}
	if got := e.dues(drv); got != drvStart {
		t.Fatalf("no money may move before completion: %d -> %d", drvStart, got)
	}
	if c := e.call("POST", "/orders/"+o.ID+"/status", drv, map[string]string{"status": "completed"}, nil); c != 200 {
		t.Fatalf("complete: %d", c)
	}
	if got := e.dues(drv); got != drvStart+o.Fee {
		t.Fatalf("platform fee must become dues: %d -> %d, want +%d", drvStart, got, o.Fee)
	}
	if c := e.call("GET", "/qris", cust, nil, nil); c != 404 {
		t.Fatalf("QRIS must be hidden again after completion: %d", c)
	}
	if c := e.call("POST", "/orders/"+o.ID+"/rate", cust, map[string]any{"rating": 5, "review": "mantap"}, nil); c != 200 {
		t.Fatalf("rate: %d", c)
	}
}

// The driver sees the money arrive, so they can finish even if the customer never tapped "paid".
func TestDriverCanCompleteQRISWithoutCustomerTap(t *testing.T) {
	e := newEnv(t)
	cust := e.login("budi@campcuss.id", "Demo#12345")
	drv := e.login("dewi@campcuss.id", "Demo#12345")
	adm := e.login("admin@test.id", "Admin#12345")
	e.enableQris(t, drv, adm, e.driverID(t, drv))
	e.call("POST", "/driver/status", drv, map[string]any{"online": true, "lat": -7.4470, "lng": 112.7189}, nil)
	id, _ := e.toPayment(t, cust, drv)
	if c := e.call("POST", "/orders/"+id+"/status", drv, map[string]string{"status": "completed"}, nil); c != 200 {
		t.Fatalf("complete: %d", c)
	}
}

func TestAdminConfirmsQRISPayment(t *testing.T) {
	e := newEnv(t)
	cust := e.login("budi@campcuss.id", "Demo#12345")
	drv := e.login("dewi@campcuss.id", "Demo#12345")
	adm := e.login("admin@test.id", "Admin#12345")
	e.enableQris(t, drv, adm, e.driverID(t, drv))
	e.call("POST", "/driver/status", drv, map[string]any{"online": true, "lat": -7.4470, "lng": 112.7189}, nil)
	drvStart := e.dues(drv)
	id, fee := e.toPayment(t, cust, drv)

	if c := e.call("POST", "/admin/orders/"+id+"/confirm-payment", cust, nil, nil); c != 403 {
		t.Fatalf("customer confirming: got %d want 403", c)
	}
	if c := e.call("POST", "/admin/orders/"+id+"/confirm-payment", adm, nil, nil); c != 200 {
		t.Fatalf("admin confirm: %d", c)
	}
	if got := e.dues(drv); got != drvStart+fee {
		t.Fatalf("platform fee must become dues: %d -> %d, want +%d", drvStart, got, fee)
	}
	if c := e.call("POST", "/admin/orders/"+id+"/confirm-payment", adm, nil, nil); c != 409 {
		t.Fatalf("confirming twice: got %d want 409", c)
	}
	var me struct {
		ActiveOrder string `json:"active_order"`
	}
	e.call("GET", "/me", drv, nil, &me)
	if me.ActiveOrder != "" {
		t.Fatalf("driver still busy: %q", me.ActiveOrder)
	}
}

func TestCashOrderAddsFeeToDriverDues(t *testing.T) {
	e := newEnv(t)
	cust := e.login("budi@campcuss.id", "Demo#12345")
	drv := e.login("dewi@campcuss.id", "Demo#12345")
	e.call("POST", "/driver/status", drv, map[string]any{"online": true, "lat": -7.4470, "lng": 112.7189}, nil)
	drvStart := e.dues(drv)

	var o struct {
		ID  string
		Fee int64
	}
	e.call("POST", "/orders", cust, orderBody("cash"), &o)
	e.call("POST", "/orders/"+o.ID+"/accept", drv, nil, nil)
	for _, st := range []string{"arrived", "ongoing", "completed"} {
		e.call("POST", "/orders/"+o.ID+"/status", drv, map[string]string{"status": st}, nil)
	}
	if got := e.dues(drv); got != drvStart+o.Fee {
		t.Fatalf("driver should owe fee %d: %d -> %d", o.Fee, drvStart, got)
	}
}

func completeCash(e *env, cust, drv string) int64 {
	var o struct {
		ID  string
		Fee int64
	}
	if c := e.call("POST", "/orders", cust, orderBody("cash"), &o); c != 201 {
		e.t.Fatalf("create: %d", c)
	}
	if c := e.call("POST", "/orders/"+o.ID+"/accept", drv, nil, nil); c != 200 {
		e.t.Fatalf("accept: %d", c)
	}
	for _, st := range []string{"arrived", "ongoing", "completed"} {
		e.call("POST", "/orders/"+o.ID+"/status", drv, map[string]string{"status": st}, nil)
	}
	return o.Fee
}

func TestPayDuesFlow(t *testing.T) {
	e := newEnv(t)
	cust := e.login("budi@campcuss.id", "Demo#12345")
	drv := e.login("dewi@campcuss.id", "Demo#12345")
	adm := e.login("admin@test.id", "Admin#12345")
	e.call("POST", "/driver/status", drv, map[string]any{"online": true, "lat": -7.4470, "lng": 112.7189}, nil)

	if c := e.call("POST", "/wallet/pay-dues", drv, map[string]any{"amount": 1000, "proof": tinyPNG}, nil); c != 409 {
		t.Fatalf("paying with no dues: got %d want 409", c)
	}
	fee := completeCash(e, cust, drv)
	var w struct {
		Dues    int64
		DueAt   string `json:"due_at"`
		Overdue bool
	}
	e.call("GET", "/wallet", drv, nil, &w)
	if w.Dues != fee || w.DueAt == "" || w.Overdue {
		t.Fatalf("after one order: %+v want dues %d with a deadline", w, fee)
	}
	for _, amt := range []int64{fee + 1, fee - 1, 1} {
		if c := e.call("POST", "/wallet/pay-dues", drv, map[string]any{"amount": amt, "proof": tinyPNG}, nil); c != 400 {
			t.Fatalf("paying %d of %d owed (must be exact, no instalments): got %d want 400", amt, fee, c)
		}
	}
	if c := e.call("POST", "/wallet/pay-dues", cust, map[string]any{"amount": fee, "proof": tinyPNG}, nil); c != 403 {
		t.Fatalf("customer paying dues: got %d want 403", c)
	}
	var rq struct{ ID string }
	if c := e.call("POST", "/wallet/pay-dues", drv, map[string]any{"amount": fee, "note": "setor di loket", "proof": tinyPNG}, &rq); c != 201 {
		t.Fatalf("pay dues: %d", c)
	}
	if e.dues(drv) != fee {
		t.Fatal("dues must not change before approval")
	}
	if c := e.call("POST", "/wallet/pay-dues", drv, map[string]any{"amount": fee, "proof": tinyPNG}, nil); c != 409 {
		t.Fatalf("paying the same dues twice while pending: got %d want 409", c)
	}
	if c := e.call("POST", "/wallet/pay-dues", drv, map[string]any{"amount": fee}, nil); c != 400 {
		t.Fatalf("pay-dues without proof: got %d want 400", c)
	}
	if c := e.call("POST", "/admin/requests/"+rq.ID+"/approve", drv, nil, nil); c != 403 {
		t.Fatalf("driver approving own payment: got %d want 403", c)
	}
	if c := e.call("POST", "/admin/requests/"+rq.ID+"/approve", adm, nil, nil); c != 200 {
		t.Fatalf("approve: %d", c)
	}
	w.DueAt = "" // JSON null leaves the old value in place
	e.call("GET", "/wallet", drv, nil, &w)
	if w.Dues != 0 || w.DueAt != "" {
		t.Fatalf("after approval: %+v want zero dues and no deadline", w)
	}
	if c := e.call("POST", "/admin/requests/"+rq.ID+"/approve", adm, nil, nil); c != 409 {
		t.Fatalf("approve twice: got %d want 409", c)
	}
}

func TestTopupAndWithdrawAreGone(t *testing.T) {
	e := newEnv(t)
	drv := e.login("dewi@campcuss.id", "Demo#12345")
	for _, p := range []string{"/wallet/topup", "/wallet/withdraw"} {
		if c := e.call("POST", p, drv, map[string]any{"amount": 50000}, nil); c != 404 && c != 405 {
			t.Fatalf("%s must be gone, got %d", p, c)
		}
	}
}

func TestOverdueDuesBlockNewOrders(t *testing.T) {
	e := newEnv(t)
	cust := e.login("budi@campcuss.id", "Demo#12345")
	drv := e.login("dewi@campcuss.id", "Demo#12345")
	adm := e.login("admin@test.id", "Admin#12345")
	e.call("POST", "/driver/status", drv, map[string]any{"online": true, "lat": -7.4470, "lng": 112.7189}, nil)
	completeCash(e, cust, drv)

	// 29 days: still fine
	e.api.BackdateDues("dewi@campcuss.id", 29)
	var o struct{ ID string }
	e.call("POST", "/orders", cust, orderBody("cash"), &o)
	if c := e.call("POST", "/orders/"+o.ID+"/accept", drv, nil, nil); c != 200 {
		t.Fatalf("accept inside the grace period: %d", c)
	}
	e.call("POST", "/orders/"+o.ID+"/cancel", cust, map[string]string{}, nil)

	// 31 days: blocked
	e.api.BackdateDues("dewi@campcuss.id", 31)
	var w struct{ Overdue bool }
	e.call("GET", "/wallet", drv, nil, &w)
	if !w.Overdue {
		t.Fatal("wallet should report overdue")
	}
	e.call("POST", "/orders", cust, orderBody("cash"), &o)
	if c := e.call("POST", "/orders/"+o.ID+"/accept", drv, nil, nil); c != 402 {
		t.Fatalf("overdue driver accepting: got %d want 402", c)
	}
	// paying the debt unblocks
	var d struct{ Dues int64 }
	e.call("GET", "/wallet", drv, nil, &d)
	var rq struct{ ID string }
	e.call("POST", "/wallet/pay-dues", drv, map[string]any{"amount": d.Dues, "proof": tinyPNG}, &rq)
	e.call("POST", "/admin/requests/"+rq.ID+"/approve", adm, nil, nil)
	if c := e.call("POST", "/orders/"+o.ID+"/accept", drv, nil, nil); c != 200 {
		t.Fatalf("accept after paying: %d", c)
	}
}

func TestAdminAdjustsDues(t *testing.T) {
	e := newEnv(t)
	cust := e.login("budi@campcuss.id", "Demo#12345")
	drv := e.login("dewi@campcuss.id", "Demo#12345")
	adm := e.login("admin@test.id", "Admin#12345")
	var me struct{ ID string }
	e.call("GET", "/me", drv, nil, &me)
	var cme struct{ ID string }
	e.call("GET", "/me", cust, nil, &cme)
	if c := e.call("POST", "/admin/users/"+cme.ID+"/adjust", adm, map[string]any{"amount": 1000}, nil); c != 404 {
		t.Fatalf("adjusting a customer: got %d want 404", c)
	}
	if c := e.call("POST", "/admin/users/"+me.ID+"/adjust", adm, map[string]any{"amount": -500}, nil); c != 400 {
		t.Fatalf("dues below zero: got %d want 400", c)
	}
	if c := e.call("POST", "/admin/users/"+me.ID+"/adjust", adm, map[string]any{"amount": 3000, "note": "denda"}, nil); c != 200 {
		t.Fatalf("adjust: %d", c)
	}
	if e.dues(drv) != 3000 {
		t.Fatalf("dues after adjust: %d", e.dues(drv))
	}
}

func TestFareValidation(t *testing.T) {
	e := newEnv(t)
	cust := e.login("budi@campcuss.id", "Demo#12345")
	var f struct {
		Fare int64 `json:"fare"`
	}
	if c := e.call("POST", "/fare", cust, map[string]any{"service": "ride", "pickup": pickup, "dropoff": dropoff, "distance_km": 0.35}, &f); c != 200 || f.Fare < 8000 {
		t.Fatalf("fare: code %d value %d", c, f.Fare)
	}
	bad := map[string]any{"service": "ride", "pickup": pickup, "dropoff": map[string]any{"lat": 0, "lng": 0}}
	if c := e.call("POST", "/fare", cust, bad, nil); c != 400 {
		t.Fatalf("invalid dropoff: got %d want 400", c)
	}
	if c := e.call("POST", "/fare", cust, map[string]any{"service": "nope", "pickup": pickup, "dropoff": dropoff}, nil); c != 400 {
		t.Fatalf("unknown service: got %d want 400", c)
	}
}

func TestDriverTrailIsRecordedAndServed(t *testing.T) {
	e := newEnv(t)
	cust := e.login("budi@campcuss.id", "Demo#12345")
	drv := e.login("dewi@campcuss.id", "Demo#12345")
	adm := e.login("admin@test.id", "Admin#12345")
	e.call("POST", "/driver/status", drv, map[string]any{"online": true, "lat": -7.4470, "lng": 112.7189}, nil)

	var o struct{ ID string }
	if c := e.call("POST", "/orders", cust, orderBody("cash"), &o); c != 201 {
		t.Fatalf("create: %d", c)
	}
	// location updates before the order is accepted must not create a trail
	e.call("POST", "/driver/location", drv, map[string]any{"lat": -7.4471, "lng": 112.7190}, nil)
	e.call("POST", "/orders/"+o.ID+"/accept", drv, nil, nil)

	pts := [][2]float64{{-7.4472, 112.7191}, {-7.4472, 112.71911} /* ~1 m jitter: skipped */, {-7.4480, 112.7200}, {-7.4490, 112.7210}}
	for _, p := range pts {
		if c := e.call("POST", "/driver/location", drv, map[string]any{"lat": p[0], "lng": p[1]}, nil); c != 204 {
			t.Fatalf("location: %d", c)
		}
	}

	var got struct{ Trail [][2]float64 }
	if c := e.call("GET", "/orders/"+o.ID, cust, nil, &got); c != 200 {
		t.Fatalf("get order: %d", c)
	}
	if len(got.Trail) != 3 {
		t.Fatalf("expected 3 trail points (jitter dropped), got %v", got.Trail)
	}
	if got.Trail[0] != pts[0] || got.Trail[2] != pts[3] {
		t.Fatalf("trail order/values wrong: %v", got.Trail)
	}

	var live struct {
		Orders []struct {
			ID    string
			Trail [][2]float64
		}
	}
	e.call("GET", "/admin/live", adm, nil, &live)
	if len(live.Orders) != 1 || len(live.Orders[0].Trail) != 3 {
		t.Fatalf("admin live should carry the trail: %+v", live)
	}

	// once the ride starts the trail is wiped and no longer recorded
	e.call("POST", "/orders/"+o.ID+"/status", drv, map[string]any{"status": "arrived"}, nil)
	e.call("POST", "/orders/"+o.ID+"/status", drv, map[string]any{"status": "ongoing"}, nil)
	e.call("POST", "/driver/location", drv, map[string]any{"lat": -7.4500, "lng": 112.7220}, nil)
	got.Trail = nil // omitted JSON fields keep the old value
	e.call("GET", "/orders/"+o.ID, cust, nil, &got)
	if len(got.Trail) != 0 {
		t.Fatalf("trail must be empty after the ride starts, got %v", got.Trail)
	}
	live.Orders = nil
	e.call("GET", "/admin/live", adm, nil, &live)
	if len(live.Orders) != 1 || len(live.Orders[0].Trail) != 0 {
		t.Fatalf("admin live trail must be empty after the ride starts: %+v", live)
	}

	// list endpoints stay light: no trail
	var list []map[string]any
	e.call("GET", "/orders", cust, nil, &list)
	if len(list) == 0 || list[0]["trail"] != nil {
		t.Fatalf("order list must not include trails: %+v", list)
	}

	// another customer cannot read it
	other := e.login("rahmat@campcuss.id", "Demo#12345")
	if c := e.call("GET", "/orders/"+o.ID, other, nil, nil); c != 404 {
		t.Fatalf("foreign order: %d", c)
	}
}

func TestPayInfoAndProof(t *testing.T) {
	e := newEnv(t)
	cust := e.login("budi@campcuss.id", "Demo#12345")
	drv := e.login("dewi@campcuss.id", "Demo#12345")
	adm := e.login("admin@test.id", "Admin#12345")
	e.call("POST", "/driver/status", drv, map[string]any{"online": true, "lat": -7.4470, "lng": 112.7189}, nil)

	good := map[string]any{"qris": tinyPNG, "methods": []map[string]string{
		{"kind": "bank", "name": "BCA", "number": "1234567890", "holder": "Koperasi Kampus"},
		{"kind": "dana", "name": "DANA", "number": "0812-3456-7890", "holder": "Admin"},
	}}
	if c := e.call("PUT", "/admin/pay-info", drv, good, nil); c != 403 {
		t.Fatalf("driver editing pay info: got %d want 403", c)
	}
	bad := []map[string]any{
		{"methods": []map[string]string{{"kind": "crypto", "name": "X", "number": "123"}}},
		{"methods": []map[string]string{{"kind": "bank", "name": "", "number": "123"}}},
		{"methods": []map[string]string{{"kind": "bank", "name": "BCA", "number": "abc"}}},
		{"qris": "data:image/png;base64,AAAA"},
	}
	for i, b := range bad {
		if c := e.call("PUT", "/admin/pay-info", adm, b, nil); c != 400 {
			t.Fatalf("bad pay info #%d: got %d want 400", i, c)
		}
	}
	if c := e.call("PUT", "/admin/pay-info", adm, good, nil); c != 200 {
		t.Fatalf("save pay info: %d", c)
	}
	var info struct {
		Methods []struct{ Name, Number string }
		Qris    string
	}
	if c := e.call("GET", "/wallet/pay-info", drv, nil, &info); c != 200 || len(info.Methods) != 2 || info.Qris != tinyPNG {
		t.Fatalf("driver pay info: %d %+v", c, info)
	}
	if c := e.call("GET", "/wallet/pay-info", cust, nil, nil); c != 403 {
		t.Fatalf("customer reading pay info: got %d want 403", c)
	}
	// saving general settings must not wipe the payment accounts
	var st struct {
		Settings map[string]any `json:"settings"`
	}
	e.call("GET", "/admin/settings", adm, nil, &st)
	if c := e.call("PUT", "/admin/settings", adm, st.Settings, nil); c != 200 {
		t.Fatalf("save settings: %d", c)
	}
	info.Methods = nil
	e.call("GET", "/wallet/pay-info", drv, nil, &info)
	if len(info.Methods) != 2 {
		t.Fatal("settings save wiped payment accounts")
	}
	var cfg map[string]any
	e.call("GET", "/config", "", nil, &cfg)
	if _, leak := cfg["pay_qris"]; leak || cfg["pay_methods"] != nil {
		t.Fatal("public config leaks payment info")
	}

	// proof is kept out of lists but admin can fetch it
	completeCash(e, cust, drv)
	var rq struct {
		ID       string
		HasProof bool `json:"has_proof"`
		Proof    string
	}
	if c := e.call("POST", "/wallet/pay-dues", drv, map[string]any{"amount": e.dues(drv), "proof": tinyPNG}, &rq); c != 201 || rq.Proof != "" {
		t.Fatalf("pay-dues: %d proof echoed=%q", c, rq.Proof)
	}
	var list []struct {
		ID       string
		HasProof bool `json:"has_proof"`
		Proof    string
	}
	e.call("GET", "/admin/requests?status=pending", adm, nil, &list)
	if len(list) != 1 || !list[0].HasProof || list[0].Proof != "" {
		t.Fatalf("admin list must flag proof without embedding it: %+v", list)
	}
	var pr struct{ Image string }
	if c := e.call("GET", "/admin/requests/"+rq.ID+"/proof", adm, nil, &pr); c != 200 || pr.Image != tinyPNG {
		t.Fatalf("admin proof: %d", c)
	}
	if c := e.call("GET", "/admin/requests/"+rq.ID+"/proof", drv, nil, nil); c != 403 {
		t.Fatalf("driver reading proof: got %d want 403", c)
	}
	var mine struct{ Requests []struct{ Proof string } }
	e.call("GET", "/wallet", drv, nil, &mine)
	if len(mine.Requests) != 1 || mine.Requests[0].Proof != "" {
		t.Fatal("driver wallet must not embed proof")
	}
}

// A driver standing exactly on the pickup point has distance 0; the field must still be sent (the UI formats it).
func TestOfferAtExactPickupSendsZeroDistance(t *testing.T) {
	e := newEnv(t)
	cust := e.login("budi@campcuss.id", "Demo#12345")
	drv := e.login("dewi@campcuss.id", "Demo#12345")
	e.call("POST", "/driver/status", drv, map[string]any{"online": true, "lat": -7.4478, "lng": 112.7183}, nil)
	var o struct{ ID string }
	if c := e.call("POST", "/orders", cust, orderBody("cash"), &o); c != 201 {
		t.Fatalf("create: %d", c)
	}
	var list []map[string]any
	e.call("GET", "/driver/available", drv, nil, &list)
	if len(list) != 1 {
		t.Fatalf("offers: %d", len(list))
	}
	if v, ok := list[0]["pickup_distance_km"]; !ok || v.(float64) != 0 {
		t.Fatalf("pickup_distance_km must be present and 0, got %v (present=%v)", v, ok)
	}
}

// Fees earned while a payment awaits approval stay owed, with a fresh deadline that starts at the request.
func TestDuesAccruedWhilePendingKeepOwedAndRestartClock(t *testing.T) {
	e := newEnv(t)
	cust := e.login("budi@campcuss.id", "Demo#12345")
	drv := e.login("dewi@campcuss.id", "Demo#12345")
	adm := e.login("admin@test.id", "Admin#12345")
	e.call("POST", "/driver/status", drv, map[string]any{"online": true, "lat": -7.4470, "lng": 112.7189}, nil)
	fee := completeCash(e, cust, drv)
	e.api.BackdateDues("dewi@campcuss.id", 20)
	var rq struct{ ID string }
	if c := e.call("POST", "/wallet/pay-dues", drv, map[string]any{"amount": fee, "proof": tinyPNG}, &rq); c != 201 {
		t.Fatalf("pay: %d", c)
	}
	completeCash(e, cust, drv) // a new fee arrives before the admin looks
	e.call("POST", "/admin/requests/"+rq.ID+"/approve", adm, nil, nil)
	var w struct {
		Dues  int64
		DueAt string `json:"due_at"`
	}
	e.call("GET", "/wallet", drv, nil, &w)
	if w.Dues != fee || w.DueAt == "" {
		t.Fatalf("after approval: %+v want dues %d with a deadline", w, fee)
	}
	due, _ := time.Parse(time.RFC3339Nano, w.DueAt)
	if days := time.Until(due).Hours() / 24; days < 29 {
		t.Fatalf("leftover debt must get a fresh 30 days, has %.1f", days)
	}
}

// registerDriver signs up a new motor driver and returns its token and id (account still pending approval).
func registerDriver(e *env, email string) (string, string) {
	body := map[string]any{"name": "Driver Baru", "email": email, "phone": "081234567890", "password": "password1", "role": "driver",
		"vehicle": map[string]any{"type": "motor", "plate": "L 9 XX", "model": "Vario", "color": "Merah"}}
	var r struct {
		Token string `json:"token"`
		User  struct {
			ID string `json:"id"`
		} `json:"user"`
	}
	if c := e.call("POST", "/auth/register", "", body, &r); c != 201 {
		e.t.Fatalf("register: %d", c)
	}
	return r.Token, r.User.ID
}

func TestDriverMustCompleteProfileBeforeGoingOnline(t *testing.T) {
	e := newEnv(t)
	adm := e.login("admin@test.id", "Admin#12345")
	cust := e.login("budi@campcuss.id", "Demo#12345")
	tok, id := registerDriver(e, "baru@test.id")
	if c := e.call("PATCH", "/admin/users/"+id, adm, map[string]string{"status": "active"}, nil); c != 200 {
		t.Fatalf("approve driver: %d", c)
	}
	online := map[string]any{"online": true, "lat": -7.44, "lng": 112.71}

	var me struct {
		ProfileComplete bool     `json:"profile_complete"`
		DocsMissing     []string `json:"docs_missing"`
		DocsPending     []string `json:"docs_pending"`
		Online          bool     `json:"online"`
		SimLabel        string   `json:"sim_label"`
	}
	e.call("GET", "/me", tok, nil, &me)
	if me.ProfileComplete || len(me.DocsMissing) != 4 || me.SimLabel != "SIM C" {
		t.Fatalf("fresh driver profile: %+v", me)
	}
	if c := e.call("POST", "/driver/status", tok, online, nil); c != 403 {
		t.Fatalf("online without documents: got %d want 403", c)
	}
	if c := e.call("PUT", "/driver/docs/passport", tok, map[string]string{"image": tinyPNG}, nil); c != 404 {
		t.Fatalf("unknown document kind: got %d want 404", c)
	}
	if c := e.call("PUT", "/driver/docs/ktp", tok, map[string]string{"image": "data:image/png;base64,AAAA"}, nil); c != 400 {
		t.Fatalf("fake image: got %d want 400", c)
	}
	if c := e.call("PUT", "/driver/docs/ktp", cust, map[string]string{"image": tinyPNG}, nil); c != 403 {
		t.Fatalf("customer uploading a driver document: got %d want 403", c)
	}
	kinds := []string{"photo", "ktp", "ktm", "sim"}
	for _, k := range kinds {
		if c := e.call("PUT", "/driver/docs/"+k, tok, map[string]string{"image": tinyPNG}, nil); c != 200 {
			t.Fatalf("upload %s: %d", k, c)
		}
	}
	// uploaded is not enough: the admin has to approve every document
	me.DocsMissing, me.DocsPending = nil, nil // omitted JSON fields would keep the old values
	e.call("GET", "/me", tok, nil, &me)
	if me.ProfileComplete || len(me.DocsMissing) != 0 || len(me.DocsPending) != 4 {
		t.Fatalf("after upload: %+v", me)
	}
	if c := e.call("POST", "/driver/status", tok, online, nil); c != 403 {
		t.Fatalf("online with documents still pending: got %d want 403", c)
	}
	if c := e.call("POST", "/admin/users/"+id+"/docs/ktp", tok, map[string]any{"approve": true}, nil); c != 403 {
		t.Fatalf("driver approving own document: got %d want 403", c)
	}
	if c := e.call("POST", "/admin/users/"+id+"/docs/passport", adm, map[string]any{"approve": true}, nil); c != 404 {
		t.Fatalf("review unknown kind: got %d want 404", c)
	}
	for i, k := range kinds {
		if c := e.call("POST", "/admin/users/"+id+"/docs/"+k, adm, map[string]any{"approve": true}, nil); c != 200 {
			t.Fatalf("approve %s: %d", k, c)
		}
		if c := e.call("POST", "/driver/status", tok, online, nil); i < 3 && c != 403 {
			t.Fatalf("online after %d of 4 approvals: got %d want 403", i+1, c)
		}
	}
	if c := e.call("POST", "/driver/status", tok, online, nil); c != 200 {
		t.Fatalf("online with all documents approved: %d", c)
	}

	// the images themselves never ride along on profile responses
	var raw map[string]any
	e.call("GET", "/me", tok, nil, &raw)
	for _, k := range []string{"doc_photo", "doc_ktp", "doc_ktm", "doc_sim"} {
		if _, leak := raw[k]; leak {
			t.Fatalf("/me leaks %s", k)
		}
	}
	var users []map[string]any
	e.call("GET", "/admin/users", adm, nil, &users)
	for _, u := range users {
		if _, leak := u["doc_ktp"]; leak {
			t.Fatal("admin user list leaks documents")
		}
	}

	// admin review: view, reject one -> driver goes offline and is blocked until re-upload and re-approval
	var docs struct {
		Docs   map[string]string `json:"docs"`
		States map[string]string `json:"states"`
	}
	if c := e.call("GET", "/admin/users/"+id+"/docs", adm, nil, &docs); c != 200 || docs.Docs["ktp"] != tinyPNG || docs.States["ktp"] != "approved" {
		t.Fatalf("admin docs: %d %+v", c, docs.States)
	}
	if c := e.call("GET", "/admin/users/"+id+"/docs", tok, nil, nil); c != 403 {
		t.Fatalf("driver reading admin docs endpoint: got %d want 403", c)
	}
	if c := e.call("POST", "/admin/users/"+id+"/docs/ktm", adm, map[string]any{"approve": false, "reason": "buram"}, nil); c != 200 {
		t.Fatalf("reject: %d", c)
	}
	if c := e.call("POST", "/admin/users/"+id+"/docs/ktm", adm, map[string]any{"approve": false}, nil); c != 409 {
		t.Fatalf("reject twice: got %d want 409", c)
	}
	me.DocsMissing, me.DocsPending = nil, nil
	e.call("GET", "/me", tok, nil, &me)
	if me.ProfileComplete || len(me.DocsMissing) != 1 || me.DocsMissing[0] != "ktm" || me.Online {
		t.Fatalf("after reject: %+v", me)
	}
	var own struct {
		States  map[string]string `json:"states"`
		Reviews map[string]struct{ Reason string }
	}
	e.call("GET", "/driver/docs", tok, nil, &own)
	if own.States["ktm"] != "rejected" || own.Reviews["ktm"].Reason != "buram" {
		t.Fatalf("driver must see why: %+v", own)
	}
	if c := e.call("POST", "/driver/status", tok, online, nil); c != 403 {
		t.Fatalf("online after rejection: got %d want 403", c)
	}
	// re-upload goes back to pending, not straight to approved
	e.call("PUT", "/driver/docs/ktm", tok, map[string]string{"image": tinyPNG}, nil)
	if c := e.call("POST", "/driver/status", tok, online, nil); c != 403 {
		t.Fatalf("online with re-uploaded document pending: got %d want 403", c)
	}
	e.call("POST", "/admin/users/"+id+"/docs/ktm", adm, map[string]any{"approve": true}, nil)
	if c := e.call("POST", "/driver/status", tok, online, nil); c != 200 {
		t.Fatalf("online after re-approval: %d", c)
	}
	// replacing an approved document needs review again and takes the driver offline
	e.call("PUT", "/driver/docs/sim", tok, map[string]string{"image": tinyPNG}, nil)
	me.DocsMissing, me.DocsPending, me.Online = nil, nil, true
	e.call("GET", "/me", tok, nil, &me)
	if me.Online || me.ProfileComplete || len(me.DocsPending) != 1 {
		t.Fatalf("after replacing an approved document: %+v", me)
	}
}

func TestDriverWithMissingDocsGetsNoOrders(t *testing.T) {
	e := newEnv(t)
	adm := e.login("admin@test.id", "Admin#12345")
	cust := e.login("budi@campcuss.id", "Demo#12345")
	drv := e.login("dewi@campcuss.id", "Demo#12345")
	e.call("POST", "/driver/status", drv, map[string]any{"online": true, "lat": -7.4470, "lng": 112.7189}, nil)
	did := e.driverID(t, drv)
	e.call("POST", "/admin/users/"+did+"/docs/sim", adm, map[string]any{"approve": false, "reason": "tidak sesuai"}, nil)
	var o struct{ ID string }
	e.call("POST", "/orders", cust, orderBody("cash"), &o)
	if c := e.call("POST", "/orders/"+o.ID+"/accept", drv, nil, nil); c != 403 {
		t.Fatalf("accept with a missing document: got %d want 403", c)
	}
	var list []map[string]any
	e.call("GET", "/driver/available", drv, nil, &list)
	if len(list) != 0 {
		t.Fatalf("driver with missing docs sees %d offers", len(list))
	}
}

func TestCustomerNeedsProfilePhotoToOrder(t *testing.T) {
	e := newEnv(t)
	body := map[string]any{"name": "Siti Baru", "email": "siti@test.id", "phone": "081234567891", "password": "password1", "role": "customer"}
	var r struct {
		Token string `json:"token"`
		User  struct {
			HasAvatar bool   `json:"has_avatar"`
			Avatar    string `json:"avatar"`
		} `json:"user"`
	}
	if c := e.call("POST", "/auth/register", "", body, &r); c != 201 || r.User.HasAvatar {
		t.Fatalf("register: code %d has_avatar %v", c, r.User.HasAvatar)
	}
	if c := e.call("POST", "/orders", r.Token, orderBody("cash"), nil); c != 403 {
		t.Fatalf("order without photo: got %d want 403", c)
	}
	if c := e.call("PUT", "/me/avatar", r.Token, map[string]string{"image": "data:text/html;base64,PGI+"}, nil); c != 400 {
		t.Fatalf("non-image avatar: got %d want 400", c)
	}
	var me struct {
		HasAvatar bool   `json:"has_avatar"`
		Avatar    string `json:"avatar"`
	}
	if c := e.call("PUT", "/me/avatar", r.Token, map[string]string{"image": tinyPNG}, &me); c != 200 || !me.HasAvatar || me.Avatar != tinyPNG {
		t.Fatalf("set avatar: code %d %+v", c, me)
	}
	if c := e.call("POST", "/orders", r.Token, orderBody("cash"), nil); c != 201 {
		t.Fatalf("order with photo: got %d want 201", c)
	}
	// photo survives /me, and drivers cannot use this endpoint
	me.Avatar = ""
	if c := e.call("GET", "/me", r.Token, nil, &me); c != 200 || me.Avatar != tinyPNG {
		t.Fatalf("/me avatar: code %d", c)
	}
	drv := e.login("dewi@campcuss.id", "Demo#12345")
	if c := e.call("PUT", "/me/avatar", drv, map[string]string{"image": tinyPNG}, nil); c != 403 {
		t.Fatalf("driver avatar endpoint: got %d want 403", c)
	}
	// a driver's account photo is their profile document
	var dm struct {
		HasAvatar bool   `json:"has_avatar"`
		Avatar    string `json:"avatar"`
	}
	if c := e.call("GET", "/me", drv, nil, &dm); c != 200 || !dm.HasAvatar || dm.Avatar == "" {
		t.Fatalf("driver /me: code %d %+v", c, dm)
	}
}

func TestChangePassword(t *testing.T) {
	e := newEnv(t)
	tok := e.login("budi@campcuss.id", "Demo#12345")
	chg := func(cur, nw string) int {
		return e.call("PUT", "/me/password", tok, map[string]string{"current": cur, "new": nw}, nil)
	}
	if c := chg("salah-banget", "BaruAman#123"); c != 403 {
		t.Fatalf("wrong current password: got %d want 403", c)
	}
	if c := chg("Demo#12345", "pendek"); c != 400 {
		t.Fatalf("short new password: got %d want 400", c)
	}
	if c := chg("Demo#12345", "Demo#12345"); c != 400 {
		t.Fatalf("same password: got %d want 400", c)
	}
	if c := chg("Demo#12345", "BaruAman#123"); c != 200 {
		t.Fatalf("change: got %d want 200", c)
	}
	if c := e.call("POST", "/auth/login", "", map[string]string{"email": "budi@campcuss.id", "password": "Demo#12345"}, nil); c != 401 {
		t.Fatalf("old password still works: got %d", c)
	}
	if c := e.call("POST", "/auth/login", "", map[string]string{"email": "budi@campcuss.id", "password": "BaruAman#123"}, nil); c != 200 {
		t.Fatalf("new password rejected: got %d", c)
	}
}

func TestOrderChatLivesOnlyWhileOrderIsActive(t *testing.T) {
	e := newEnv(t)
	cust := e.login("budi@campcuss.id", "Demo#12345")
	drv := e.login("dewi@campcuss.id", "Demo#12345")
	other := e.login("rahmat@campcuss.id", "Demo#12345")
	e.call("POST", "/driver/status", drv, map[string]any{"online": true, "lat": -7.4470, "lng": 112.7189}, nil)

	var o struct{ ID string }
	e.call("POST", "/orders", cust, orderBody("cash"), &o)
	chat := "/orders/" + o.ID + "/chat"
	if c := e.call("GET", chat, cust, nil, nil); c != 409 {
		t.Fatalf("chat before a driver accepts: got %d want 409", c)
	}
	e.call("POST", "/orders/"+o.ID+"/accept", drv, nil, nil)

	send := func(tok string, body map[string]any) int { return e.call("POST", chat, tok, body, nil) }
	if c := send(cust, map[string]any{"kind": "text", "text": "Saya di depan gerbang barat"}); c != 201 {
		t.Fatalf("customer text: %d", c)
	}
	if c := send(drv, map[string]any{"kind": "image", "image": tinyPNG}); c != 201 {
		t.Fatalf("driver image: %d", c)
	}
	if c := send(cust, map[string]any{"kind": "location", "lat": -7.4478, "lng": 112.7183, "acc": 8.4}); c != 201 {
		t.Fatalf("location: %d", c)
	}
	for name, body := range map[string]map[string]any{
		"empty text":   {"kind": "text", "text": "   "},
		"fake image":   {"kind": "image", "image": "data:text/html;base64,PGI+"},
		"bad location": {"kind": "location", "lat": 123, "lng": 10},
		"unknown kind": {"kind": "video"},
	} {
		if c := send(cust, body); c != 400 {
			t.Fatalf("%s: got %d want 400", name, c)
		}
	}
	if c := send(other, map[string]any{"kind": "text", "text": "halo"}); c != 404 {
		t.Fatalf("outsider may not chat: got %d want 404", c)
	}

	var meta struct{ Unread int }
	e.call("GET", chat+"/meta", drv, nil, &meta)
	if meta.Unread != 1 {
		t.Fatalf("driver unread = %d want 1 (the location sent after their own reply)", meta.Unread)
	}
	var list struct {
		Messages []struct {
			Kind, From string
			Image      string
			Acc        float64
		}
	}
	if c := e.call("GET", chat, drv, nil, &list); c != 200 || len(list.Messages) != 3 || list.Messages[1].Image != tinyPNG || list.Messages[2].Acc != 8 {
		t.Fatalf("list: code %d %+v", c, list)
	}
	e.call("GET", chat+"/meta", drv, nil, &meta)
	if meta.Unread != 0 {
		t.Fatalf("opening the chat should mark it read, unread = %d", meta.Unread)
	}
	if e.api.ChatRooms() != 1 {
		t.Fatalf("expected one chat room in memory, got %d", e.api.ChatRooms())
	}

	for _, st := range []string{"arrived", "ongoing", "completed"} {
		e.call("POST", "/orders/"+o.ID+"/status", drv, map[string]string{"status": st}, nil)
	}
	if e.api.ChatRooms() != 0 {
		t.Fatalf("chat (with its photos) must be deleted when the order completes, rooms = %d", e.api.ChatRooms())
	}
	if c := e.call("GET", chat, cust, nil, nil); c != 409 {
		t.Fatalf("chat after completion: got %d want 409", c)
	}

	// cancelling also deletes it
	var o2 struct{ ID string }
	e.call("POST", "/orders", cust, orderBody("cash"), &o2)
	e.call("POST", "/orders/"+o2.ID+"/accept", drv, nil, nil)
	e.call("POST", "/orders/"+o2.ID+"/chat", cust, map[string]any{"kind": "text", "text": "tes"}, nil)
	e.call("POST", "/orders/"+o2.ID+"/cancel", cust, map[string]string{"reason": "batal"}, nil)
	if e.api.ChatRooms() != 0 {
		t.Fatalf("chat must be deleted when the order is cancelled, rooms = %d", e.api.ChatRooms())
	}
}

func TestCampusLocationPhoto(t *testing.T) {
	e := newEnv(t)
	adm := e.login("admin@test.id", "Admin#12345")
	cust := e.login("budi@campcuss.id", "Demo#12345")

	var loc map[string]any
	if c := e.call("POST", "/admin/locations", adm, map[string]any{"name": "Gedung Rektorat", "category": "Gedung", "lat": -7.4478, "lng": 112.7183, "image": tinyPNG}, &loc); c != 201 {
		t.Fatalf("add location: %d", c)
	}
	id := loc["id"].(string)
	if loc["has_image"] != false || loc["image"] != nil {
		t.Fatalf("a photo sent while creating must be ignored (it goes through the validated endpoint): %v", loc)
	}
	if c := e.call("PUT", "/admin/locations/"+id+"/image", cust, map[string]string{"image": tinyPNG}, nil); c != 403 {
		t.Fatalf("customer must not set a photo: %d", c)
	}
	for name, img := range map[string]string{"text": "data:image/png;base64,SGVsbG8gd29ybGQ=", "svg": "data:image/svg+xml;base64,PHN2Zy8+", "empty": ""} {
		if c := e.call("PUT", "/admin/locations/"+id+"/image", adm, map[string]string{"image": img}, nil); c != 400 {
			t.Fatalf("%s accepted: %d", name, c)
		}
	}
	if c := e.call("PUT", "/admin/locations/nope/image", adm, map[string]string{"image": tinyPNG}, nil); c != 404 {
		t.Fatalf("unknown location: %d", c)
	}
	if c := e.call("PUT", "/admin/locations/"+id+"/image", adm, map[string]string{"image": tinyPNG}, &loc); c != 200 || loc["has_image"] != true {
		t.Fatalf("set photo: %d %v", c, loc)
	}

	// list responses carry a flag, never the photo itself
	var cfg struct {
		Locations []map[string]any `json:"locations"`
	}
	e.call("GET", "/config", "", nil, &cfg)
	found := false
	for _, l := range cfg.Locations {
		if _, heavy := l["image"]; heavy {
			t.Fatalf("config leaks the photo: %v", l)
		}
		if l["id"] == id {
			found = l["has_image"] == true
		}
	}
	if !found {
		t.Fatal("config should flag the location as having a photo")
	}

	// served as real bytes, public, revalidated with an ETag
	res, err := http.Get(e.url + "/api/locations/" + id + "/image")
	if err != nil {
		t.Fatal(err)
	}
	body, _ := io.ReadAll(res.Body)
	res.Body.Close()
	if res.StatusCode != 200 || res.Header.Get("Content-Type") != "image/png" || len(body) == 0 || res.Header.Get("ETag") == "" {
		t.Fatalf("image: %d %s len=%d etag=%q", res.StatusCode, res.Header.Get("Content-Type"), len(body), res.Header.Get("ETag"))
	}
	req, _ := http.NewRequest("GET", e.url+"/api/locations/"+id+"/image", nil)
	req.Header.Set("If-None-Match", res.Header.Get("ETag"))
	res2, _ := http.DefaultClient.Do(req)
	res2.Body.Close()
	if res2.StatusCode != 304 {
		t.Fatalf("unchanged photo should answer 304, got %d", res2.StatusCode)
	}

	// editing the text keeps the photo; deleting the photo removes it
	if c := e.call("PUT", "/admin/locations/"+id, adm, map[string]any{"name": "Rektorat", "category": "Gedung", "lat": -7.4478, "lng": 112.7183}, &loc); c != 200 || loc["has_image"] != true {
		t.Fatalf("edit must keep the photo: %d %v", c, loc)
	}
	if c := e.call("DELETE", "/admin/locations/"+id+"/image", adm, nil, &loc); c != 200 || loc["has_image"] != false {
		t.Fatalf("delete photo: %d %v", c, loc)
	}
	res3, _ := http.Get(e.url + "/api/locations/" + id + "/image")
	res3.Body.Close()
	if res3.StatusCode != 404 {
		t.Fatalf("removed photo should be 404, got %d", res3.StatusCode)
	}
}

// The mobile app picks fixed campus points by id; the server must use ITS coordinates, not the client's.
func TestOrderFixedCampusPoints(t *testing.T) {
	e := newEnv(t)
	cust := e.login("budi@campcuss.id", "Demo#12345")
	var cfg struct {
		Locations []struct {
			ID   string  `json:"id"`
			Name string  `json:"name"`
			Lat  float64 `json:"lat"`
			Lng  float64 `json:"lng"`
		} `json:"locations"`
	}
	e.call("GET", "/config", "", nil, &cfg)
	if len(cfg.Locations) < 2 {
		t.Fatalf("need 2 locations, got %d", len(cfg.Locations))
	}
	a, b := cfg.Locations[0], cfg.Locations[1]
	forged := map[string]any{"lat": 0.0, "lng": 0.0, "address": "forged"}
	var f struct {
		Fare       int64   `json:"fare"`
		DistanceKm float64 `json:"distance_km"`
	}
	if c := e.call("POST", "/fare", cust, map[string]any{"service": "ride", "pickup_id": a.ID, "dropoff_id": b.ID, "pickup": forged, "dropoff": forged}, &f); c != 200 || f.Fare <= 0 || f.DistanceKm <= 0 {
		t.Fatalf("fare by id: %d %+v", c, f)
	}
	if c := e.call("POST", "/fare", cust, map[string]any{"service": "ride", "pickup_id": a.ID, "dropoff_id": a.ID}, nil); c != 400 {
		t.Fatalf("same point: %d", c)
	}
	if c := e.call("POST", "/fare", cust, map[string]any{"service": "ride", "pickup_id": a.ID, "dropoff_id": "nope"}, nil); c != 400 {
		t.Fatalf("unknown id: %d", c)
	}
	var o struct {
		ID     string `json:"id"`
		Pickup struct {
			Lat     float64
			Address string
		} `json:"pickup"`
		Dropoff struct{ Address string } `json:"dropoff"`
	}
	if c := e.call("POST", "/orders", cust, map[string]any{"service": "ride", "pickup_id": a.ID, "dropoff_id": b.ID, "pickup": forged, "dropoff": forged, "payment": "cash"}, &o); c != 201 {
		t.Fatalf("order by id: %d", c)
	}
	if o.Pickup.Address != a.Name || o.Dropoff.Address != b.Name || o.Pickup.Lat == 0 {
		t.Fatalf("client coordinates were not ignored: %+v", o)
	}

	if c := e.call("POST", "/orders/"+o.ID+"/cancel", cust, map[string]any{}, nil); c != 200 {
		t.Fatalf("cancel: %d", c)
	}
	// pickup from the customer's own GPS (a point ~300 m from location a), destination a fixed campus point
	gps := map[string]any{"lat": a.Lat + 0.0027, "lng": a.Lng, "address": "Lokasi saya (dekat " + a.Name + ")"}
	var g struct {
		Fare       int64   `json:"fare"`
		DistanceKm float64 `json:"distance_km"`
	}
	if c := e.call("POST", "/fare", cust, map[string]any{"service": "ride", "pickup": gps, "dropoff_id": b.ID}, &g); c != 200 || g.Fare <= 0 {
		t.Fatalf("fare from GPS: %d %+v", c, g)
	}
	var og struct {
		Pickup struct {
			Lat     float64
			Address string
		} `json:"pickup"`
		Dropoff struct{ Address string } `json:"dropoff"`
	}
	if c := e.call("POST", "/orders", cust, map[string]any{"service": "ride", "pickup": gps, "dropoff_id": b.ID, "dropoff": forged, "payment": "cash"}, &og); c != 201 {
		t.Fatalf("order from GPS: %d", c)
	}
	if og.Pickup.Lat != a.Lat+0.0027 || og.Dropoff.Address != b.Name {
		t.Fatalf("GPS pickup / fixed dropoff wrong: %+v", og)
	}
	for name, bad := range map[string]map[string]any{"zero": {"lat": 0.0, "lng": 0.0}, "range": {"lat": 200.0, "lng": 10.0}} {
		if c := e.call("POST", "/fare", cust, map[string]any{"service": "ride", "pickup": bad, "dropoff_id": b.ID}, nil); c != 400 {
			t.Fatalf("%s GPS accepted: %d", name, c)
		}
	}
	if c := e.call("POST", "/fare", cust, map[string]any{"service": "ride", "pickup": gps, "dropoff_id": "nope"}, nil); c != 400 {
		t.Fatalf("unknown dropoff: %d", c)
	}
}
