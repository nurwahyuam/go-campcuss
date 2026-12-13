package httpapi_test

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"gocampcuss/internal/config"
	"gocampcuss/internal/httpapi"
	"gocampcuss/internal/store"
)

type env struct {
	t   *testing.T
	url string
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
	return &env{t: t, url: ts.URL}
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

func (e *env) balance(tok string) int64 {
	e.t.Helper()
	var w struct {
		Balance int64 `json:"balance"`
	}
	e.call("GET", "/wallet", tok, nil, &w)
	return w.Balance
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

// QRIS lifecycle: the customer pays the driver's own QRIS at the destination; like cash, the platform fee comes from the driver wallet.
func TestOrderLifecycleQRIS(t *testing.T) {
	e := newEnv(t)
	cust := e.login("budi@campcuss.id", "Demo#12345")
	drv := e.login("dewi@campcuss.id", "Demo#12345")
	adm := e.login("admin@test.id", "Admin#12345")
	did := e.driverID(t, drv)
	e.enableQris(t, drv, adm, did)
	e.call("POST", "/driver/status", drv, map[string]any{"online": true, "lat": -7.4470, "lng": 112.7189}, nil)
	custStart, drvStart := e.balance(cust), e.balance(drv)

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
	if got := e.balance(drv); got != drvStart {
		t.Fatalf("no money may move before completion: %d -> %d", drvStart, got)
	}
	if c := e.call("POST", "/orders/"+o.ID+"/status", drv, map[string]string{"status": "completed"}, nil); c != 200 {
		t.Fatalf("complete: %d", c)
	}
	if got := e.balance(drv); got != drvStart-o.Fee {
		t.Fatalf("platform fee: %d -> %d, want -%d", drvStart, got, o.Fee)
	}
	if got := e.balance(cust); got != custStart {
		t.Fatalf("customer wallet must be untouched: %d -> %d", custStart, got)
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
	drvStart := e.balance(drv)
	id, fee := e.toPayment(t, cust, drv)

	if c := e.call("POST", "/admin/orders/"+id+"/confirm-payment", cust, nil, nil); c != 403 {
		t.Fatalf("customer confirming: got %d want 403", c)
	}
	if c := e.call("POST", "/admin/orders/"+id+"/confirm-payment", adm, nil, nil); c != 200 {
		t.Fatalf("admin confirm: %d", c)
	}
	if got := e.balance(drv); got != drvStart-fee {
		t.Fatalf("platform fee: %d -> %d, want -%d", drvStart, got, fee)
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

func TestCashOrderDeductsFeeFromDriver(t *testing.T) {
	e := newEnv(t)
	cust := e.login("budi@campcuss.id", "Demo#12345")
	drv := e.login("dewi@campcuss.id", "Demo#12345")
	e.call("POST", "/driver/status", drv, map[string]any{"online": true, "lat": -7.4470, "lng": 112.7189}, nil)
	custStart, drvStart := e.balance(cust), e.balance(drv)

	var o struct {
		ID  string
		Fee int64
	}
	e.call("POST", "/orders", cust, orderBody("cash"), &o)
	e.call("POST", "/orders/"+o.ID+"/accept", drv, nil, nil)
	for _, st := range []string{"arrived", "ongoing", "completed"} {
		e.call("POST", "/orders/"+o.ID+"/status", drv, map[string]string{"status": st}, nil)
	}
	if got := e.balance(cust); got != custStart {
		t.Fatalf("cash order must not touch customer wallet: %d -> %d", custStart, got)
	}
	if got := e.balance(drv); got != drvStart-o.Fee {
		t.Fatalf("driver should pay fee %d: %d -> %d", o.Fee, drvStart, got)
	}
}

func TestTopupRequestFlow(t *testing.T) {
	e := newEnv(t)
	cust := e.login("budi@campcuss.id", "Demo#12345")
	adm := e.login("admin@test.id", "Admin#12345")
	start := e.balance(cust)

	if c := e.call("POST", "/wallet/topup", cust, map[string]any{"amount": 500}, nil); c != 400 {
		t.Fatalf("below minimum: got %d want 400", c)
	}
	var rq struct{ ID string }
	if c := e.call("POST", "/wallet/topup", cust, map[string]any{"amount": 50000, "note": "setor tunai"}, &rq); c != 201 {
		t.Fatalf("topup request: %d", c)
	}
	if e.balance(cust) != start {
		t.Fatal("balance must not change before approval")
	}
	if c := e.call("POST", "/admin/requests/"+rq.ID+"/approve", cust, nil, nil); c != 403 {
		t.Fatalf("customer approving own top up: got %d want 403", c)
	}
	if c := e.call("POST", "/admin/requests/"+rq.ID+"/approve", adm, nil, nil); c != 200 {
		t.Fatalf("approve: %d", c)
	}
	if got := e.balance(cust); got != start+50000 {
		t.Fatalf("after approval: %d want %d", got, start+50000)
	}
	if c := e.call("POST", "/admin/requests/"+rq.ID+"/approve", adm, nil, nil); c != 409 {
		t.Fatalf("approve twice: got %d want 409", c)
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
