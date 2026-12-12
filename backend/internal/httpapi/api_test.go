package httpapi_test

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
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

// Full lifecycle with wallet payment: money moves only on completion, platform fee is 10%.
func TestOrderLifecycleWalletPayment(t *testing.T) {
	e := newEnv(t)
	cust := e.login("budi@campcuss.id", "Demo#12345")
	drv := e.login("dewi@campcuss.id", "Demo#12345")

	if c := e.call("POST", "/driver/status", drv, map[string]any{"online": true, "lat": -7.4470, "lng": 112.7189}, nil); c != 200 {
		t.Fatalf("go online: %d", c)
	}
	custStart, drvStart := e.balance(cust), e.balance(drv)

	var o struct {
		ID, Status    string
		Fare          int64
		DriverEarning int64 `json:"driver_earning"`
	}
	if c := e.call("POST", "/orders", cust, orderBody("wallet"), &o); c != 201 || o.Status != "searching" {
		t.Fatalf("create order: code %d status %q", c, o.Status)
	}
	if got := e.balance(cust); got != custStart-o.Fare {
		t.Fatalf("wallet should be charged up-front: %d -> %d (fare %d)", custStart, got, o.Fare)
	}
	if c := e.call("POST", "/orders", cust, orderBody("wallet"), nil); c != 409 {
		t.Fatalf("second active order: got %d want 409", c)
	}

	var avail []struct{ ID string }
	e.call("GET", "/driver/available", drv, nil, &avail)
	if len(avail) != 1 || avail[0].ID != o.ID {
		t.Fatalf("driver should see the order, got %+v", avail)
	}
	if c := e.call("POST", "/orders/"+o.ID+"/accept", drv, nil, nil); c != 200 {
		t.Fatalf("accept: %d", c)
	}
	// invalid transition: cannot jump from accepted to completed
	if c := e.call("POST", "/orders/"+o.ID+"/status", drv, map[string]string{"status": "completed"}, nil); c != 409 {
		t.Fatalf("skipping states: got %d want 409", c)
	}
	for _, st := range []string{"arrived", "ongoing", "completed"} {
		if c := e.call("POST", "/orders/"+o.ID+"/status", drv, map[string]string{"status": st}, nil); c != 200 {
			t.Fatalf("advance to %s: %d", st, c)
		}
	}
	if got := e.balance(drv); got != drvStart+o.DriverEarning {
		t.Fatalf("driver earning: %d -> %d, want +%d", drvStart, got, o.DriverEarning)
	}
	if o.DriverEarning != o.Fare-o.Fare/10 {
		t.Fatalf("expected 10%% platform fee, fare %d earning %d", o.Fare, o.DriverEarning)
	}
	if c := e.call("POST", "/orders/"+o.ID+"/rate", cust, map[string]any{"rating": 5, "review": "mantap"}, nil); c != 200 {
		t.Fatalf("rate: %d", c)
	}
	if c := e.call("POST", "/orders/"+o.ID+"/rate", cust, map[string]any{"rating": 4}, nil); c != 409 {
		t.Fatalf("double rating: got %d want 409", c)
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

func TestCancelRefundsWallet(t *testing.T) {
	e := newEnv(t)
	cust := e.login("budi@campcuss.id", "Demo#12345")
	start := e.balance(cust)
	var o struct{ ID string }
	if c := e.call("POST", "/orders", cust, orderBody("wallet"), &o); c != 201 {
		t.Fatalf("create: %d", c)
	}
	if e.balance(cust) == start {
		t.Fatal("expected wallet to be charged")
	}
	if c := e.call("POST", "/orders/"+o.ID+"/cancel", cust, map[string]string{"reason": "salah titik"}, nil); c != 200 {
		t.Fatalf("cancel: %d", c)
	}
	if got := e.balance(cust); got != start {
		t.Fatalf("refund expected: %d vs %d", got, start)
	}
}

func TestInsufficientWalletBalance(t *testing.T) {
	e := newEnv(t)
	adm := e.login("admin@test.id", "Admin#12345")
	var users []struct {
		ID, Email string
		Balance   int64
	}
	e.call("GET", "/admin/users?role=customer", adm, nil, &users)
	if len(users) != 1 {
		t.Fatalf("expected the demo customer, got %d", len(users))
	}
	e.call("POST", "/admin/users/"+users[0].ID+"/adjust", adm, map[string]any{"amount": -users[0].Balance, "note": "kosongkan"}, nil)
	cust := e.login("budi@campcuss.id", "Demo#12345")
	if c := e.call("POST", "/orders", cust, orderBody("wallet"), nil); c != 402 {
		t.Fatalf("empty wallet: got %d want 402", c)
	}
	if c := e.call("POST", "/orders", cust, orderBody("cash"), nil); c != 201 {
		t.Fatalf("cash should still work: %d", c)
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
