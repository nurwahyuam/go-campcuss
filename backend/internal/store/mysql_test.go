package store

import (
	"context"
	"database/sql"
	"database/sql/driver"
	"io"
	"reflect"
	"regexp"
	"strings"
	"sync"
	"testing"
	"time"

	"gocampcuss/internal/domain"
)

// ---- a tiny fake database/sql driver that records statements and serves canned rows ----

type call struct {
	query string
	args  []driver.Value
}

type fakeDB struct {
	mu     sync.Mutex
	calls  []call
	tables map[string][][]driver.Value // canned SELECT results by table name
}

func (f *fakeDB) record(q string, args []driver.Value) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.calls = append(f.calls, call{q, append([]driver.Value(nil), args...)})
}

func (f *fakeDB) reset() {
	f.mu.Lock()
	f.calls = nil
	f.mu.Unlock()
}

// upserts returns the args of every INSERT into table, in order.
func (f *fakeDB) upserts(table string) [][]driver.Value {
	f.mu.Lock()
	defer f.mu.Unlock()
	var out [][]driver.Value
	for _, c := range f.calls {
		if strings.HasPrefix(c.query, "INSERT INTO `"+table+"`") {
			out = append(out, c.args)
		}
	}
	return out
}

func (f *fakeDB) queries(prefix string) []call {
	f.mu.Lock()
	defer f.mu.Unlock()
	var out []call
	for _, c := range f.calls {
		if strings.HasPrefix(c.query, prefix) {
			out = append(out, c)
		}
	}
	return out
}

type fakeConnector struct{ f *fakeDB }

func (c fakeConnector) Connect(context.Context) (driver.Conn, error) { return &fakeConn{c.f}, nil }
func (c fakeConnector) Driver() driver.Driver                        { return nil }

type fakeConn struct{ f *fakeDB }

func (c *fakeConn) Prepare(q string) (driver.Stmt, error) { return &fakeStmt{c.f, q}, nil }
func (c *fakeConn) Close() error                          { return nil }
func (c *fakeConn) Begin() (driver.Tx, error)             { c.f.record("BEGIN", nil); return &fakeTx{c.f}, nil }

type fakeTx struct{ f *fakeDB }

func (t *fakeTx) Commit() error   { t.f.record("COMMIT", nil); return nil }
func (t *fakeTx) Rollback() error { t.f.record("ROLLBACK", nil); return nil }

type fakeStmt struct {
	f *fakeDB
	q string
}

func (s *fakeStmt) Close() error  { return nil }
func (s *fakeStmt) NumInput() int { return -1 }
func (s *fakeStmt) Exec(args []driver.Value) (driver.Result, error) {
	s.f.record(s.q, args)
	return driver.RowsAffected(1), nil
}

var fromRe = regexp.MustCompile("FROM `(\\w+)`")

func (s *fakeStmt) Query(args []driver.Value) (driver.Rows, error) {
	s.f.record(s.q, args)
	var data [][]driver.Value
	n := 1
	if m := fromRe.FindStringSubmatch(s.q); m != nil {
		data = s.f.tables[m[1]]
		for _, t := range allTables() {
			if t.name == m[1] {
				n = len(t.cols)
			}
		}
	}
	return &fakeRows{n: n, data: data}, nil
}

type fakeRows struct {
	n    int
	data [][]driver.Value
	i    int
}

func (r *fakeRows) Columns() []string {
	c := make([]string, r.n)
	for i := range c {
		c[i] = "c"
	}
	return c
}
func (r *fakeRows) Close() error { return nil }
func (r *fakeRows) Next(dest []driver.Value) error {
	if r.i >= len(r.data) {
		return io.EOF
	}
	copy(dest, r.data[r.i])
	r.i++
	return nil
}

func allTables() []table {
	return []table{tUsers, tOrders, tTxs, tRequests, tLocs, tServices, tSettings, tMeta}
}

func newFake(t *testing.T) (*MySQL, *fakeDB) {
	t.Helper()
	f := &fakeDB{tables: map[string][][]driver.Value{}}
	db := sql.OpenDB(fakeConnector{f})
	t.Cleanup(func() { _ = db.Close() })
	m, err := NewMySQL(db)
	if err != nil {
		t.Fatal(err)
	}
	f.reset()
	return m, f
}

// ---- fixture ----

func ts(min int) time.Time { return time.Date(2026, 12, 11, 8, min, 30, 123_000_000, time.UTC) }
func tp(min int) *time.Time {
	t := ts(min)
	return &t
}

func fixture() *domain.DB {
	st := defaultSettings()
	st.PayQris = strings.Repeat("q", 30000)
	st.PayMethods = []domain.PayMethod{{Kind: "bank", Name: "BCA", Number: "1234567890", Holder: "Koperasi Kampus"}, {Kind: "dana", Name: "DANA", Number: "0812-3456-7890", Holder: "Admin"}}
	return &domain.DB{
		JWTSecret: "s3cret",
		Settings:  st,
		Users: map[string]*domain.User{
			"u1": {ID: "u1", Name: "Budi", Email: "budi@x.id", Phone: "0812", Role: domain.RoleCustomer, Status: "active",
				PassHash: "pbkdf2$1$a$b", Balance: 92000, CreatedAt: ts(0), ActiveOrder: "o2", Avatar: "data:image/png;base64,AAAV"},
			"u2": {ID: "u2", Name: "Dewi", Email: "dewi@x.id", Phone: "0813", Role: domain.RoleDriver, Status: "active",
				PassHash: "pbkdf2$1$c$d", Balance: 57200, Dues: 4200, DueSince: tp(3), DocPhoto: "data:image/png;base64,AAA1", DocKTP: strings.Repeat("k", 15000), DocKTM: "data:image/png;base64,AAA3", DocSIM: "data:image/png;base64,AAA4",
				DocReview: map[string]domain.DocReview{"photo": {Status: "approved"}, "ktp": {Status: "rejected", Reason: "buram"}}, CreatedAt: ts(1), Online: true, Lat: -7.44, Lng: 112.71, Heading: 90,
				LocUpdated: ts(5), RatingSum: 9, RatingCount: 2,
				QrisImage: "data:image/png;base64," + strings.Repeat("QUJD", 5000), QrisStatus: "approved", // 20 KB: must never be clipped
				Vehicle: &domain.Vehicle{Type: "motor", Plate: "L 1 AB", Model: "Beat", Color: "Hitam"}},
		},
		Orders: map[string]*domain.Order{
			"o1": {ID: "o1", Code: "GC-AAAAA", CustomerID: "u1", DriverID: "u2", Service: "ride",
				Pickup: domain.Place{Lat: -7.4478, Lng: 112.7183, Address: "Gerbang"}, Dropoff: domain.Place{Lat: -7.446, Lng: 112.72, Address: "Kantin"},
				DistanceKm: 0.35, DurationMin: 2, Fare: 8000, Fee: 800, DriverEarning: 7200, Payment: "qris", Status: "completed",
				Rating: 5, Review: "mantap", CreatedAt: ts(2), AcceptedAt: tp(3), ArrivedAt: tp(4), StartedAt: tp(5), CompletedAt: tp(6), PaidAt: tp(6)},
			"o2": {ID: "o2", Code: "GC-BBBBB", CustomerID: "u1", Service: "ride", Pickup: domain.Place{Lat: -7.4478, Lng: 112.7183, Address: "Gerbang"},
				Dropoff: domain.Place{Lat: -7.446, Lng: 112.72, Address: "Kantin"}, DistanceKm: 0.4, DurationMin: 3, Fare: 8000, Fee: 800,
				DriverEarning: 7200, Payment: "cash", Notes: "depan gerbang", Status: "searching", CreatedAt: ts(7)},
		},
		Txs: []*domain.Transaction{
			{ID: "t1", UserID: "u1", Type: "order_payment", Amount: -8000, Balance: 92000, OrderID: "o1", Note: "Bayar", CreatedAt: ts(2)},
			{ID: "t2", UserID: "u1", Type: "adjust", Amount: 1000, Balance: 93000, Note: "koreksi", CreatedAt: ts(8)},
		},
		Requests: map[string]*domain.WalletRequest{
			"r1": {ID: "r1", UserID: "u1", Type: "topup", Amount: 50000, Note: "setor", Status: "approved", ResolveNote: "ok", CreatedAt: ts(9), ResolvedAt: tp(10), Proof: strings.Repeat("p", 20000)},
			"r2": {ID: "r2", UserID: "u2", Type: "withdraw", Amount: 20000, Status: "pending", CreatedAt: ts(11)},
		},
		Locations: []*domain.Location{
			{ID: "l1", Name: "Gerbang", Category: "Gerbang", Lat: -7.4478, Lng: 112.7183, Image: "data:image/png;base64,AAAV"},
			{ID: "l2", Name: "Kantin", Category: "Makan", Lat: -7.449, Lng: 112.72},
		},
	}
}

// commitAll runs Prepare+commit and fails the test on error.
func commitAll(t *testing.T, m *MySQL, db *domain.DB) bool {
	t.Helper()
	commit, err := m.Prepare(db)
	if err != nil {
		t.Fatal(err)
	}
	if commit == nil {
		return false
	}
	if err := commit(); err != nil {
		t.Fatal(err)
	}
	return true
}

// cannedFromUpserts turns recorded INSERT args into SELECT results (column order is shared).
func cannedFromUpserts(f *fakeDB) map[string][][]driver.Value {
	out := map[string][][]driver.Value{}
	for _, tb := range allTables() {
		for _, a := range f.upserts(tb.name) {
			out[tb.name] = append(out[tb.name], a)
		}
	}
	return out
}

func TestMySQLRoundTrip(t *testing.T) {
	m, f := newFake(t)
	want := fixture()
	if !commitAll(t, m, want) {
		t.Fatal("first flush must write everything")
	}

	// Serve exactly what was written back to a fresh persister.
	m2, f2 := newFake(t)
	f2.tables = cannedFromUpserts(f)
	got, err := m2.Load()
	if err != nil {
		t.Fatal(err)
	}
	// Load returns Settings.Services only; settings scalars come from the settings row.
	if !reflect.DeepEqual(got.Users, want.Users) {
		t.Errorf("users differ:\n got %+v\nwant %+v", got.Users["u2"], want.Users["u2"])
	}
	if !reflect.DeepEqual(got.Orders, want.Orders) {
		t.Errorf("orders differ:\n got %+v\nwant %+v", got.Orders["o1"], want.Orders["o1"])
	}
	if !reflect.DeepEqual(got.Txs, want.Txs) {
		t.Errorf("transactions differ")
	}
	if !reflect.DeepEqual(got.Requests, want.Requests) {
		t.Errorf("wallet requests differ")
	}
	if !reflect.DeepEqual(got.Locations, want.Locations) {
		t.Errorf("locations differ")
	}
	if !reflect.DeepEqual(got.Settings, want.Settings) {
		t.Errorf("settings differ:\n got %+v\nwant %+v", got.Settings, want.Settings)
	}
	if got.JWTSecret != "s3cret" {
		t.Errorf("jwt secret = %q", got.JWTSecret)
	}
	if got.Users["u2"].QrisImage != want.Users["u2"].QrisImage || got.Users["u2"].QrisStatus != "approved" {
		t.Errorf("driver qris changed on the way: %d chars, want %d", len(got.Users["u2"].QrisImage), len(want.Users["u2"].QrisImage))
	}

	// Nothing changed since loading, so the next flush must be a no-op.
	if commitAll(t, m2, got) {
		t.Fatal("unchanged database must not be rewritten")
	}
}

func TestMySQLOnlyWritesChanges(t *testing.T) {
	m, f := newFake(t)
	db := fixture()
	commitAll(t, m, db)

	if commitAll(t, m, db) {
		t.Fatal("second flush with no changes must do nothing")
	}

	// change one user
	f.reset()
	db.Users["u1"].Balance = 12345
	if !commitAll(t, m, db) {
		t.Fatal("expected a write")
	}
	if n := len(f.upserts("users")); n != 1 {
		t.Fatalf("expected 1 user upsert, got %d", n)
	}
	for _, other := range []string{"orders", "transactions", "wallet_requests", "locations", "services", "settings", "meta"} {
		if n := len(f.upserts(other)); n != 0 {
			t.Fatalf("%s should be untouched, got %d upserts", other, n)
		}
	}
	if len(f.queries("BEGIN")) != 1 || len(f.queries("COMMIT")) != 1 {
		t.Fatal("writes must be one transaction")
	}

	// append to the ledger: only the new row is inserted
	f.reset()
	db.Txs = append(db.Txs, &domain.Transaction{ID: "t3", UserID: "u1", Type: "refund", Amount: 500, Balance: 12845, CreatedAt: ts(12)})
	commitAll(t, m, db)
	if n := len(f.upserts("transactions")); n != 1 {
		t.Fatalf("expected 1 ledger insert, got %d", n)
	}

	// delete a location and reorder services
	f.reset()
	db.Locations = db.Locations[:1]
	commitAll(t, m, db)
	del := f.queries("DELETE FROM `locations`")
	if len(del) != 1 || del[0].args[0] != "l2" {
		t.Fatalf("expected delete of l2, got %+v", del)
	}
}

func TestMySQLInsertsParentsFirst(t *testing.T) {
	m, f := newFake(t)
	commitAll(t, m, fixture())
	order := []string{}
	for _, c := range f.calls {
		if m := regexp.MustCompile("^INSERT INTO `(\\w+)`").FindStringSubmatch(c.query); m != nil {
			if len(order) == 0 || order[len(order)-1] != m[1] {
				order = append(order, m[1])
			}
		}
	}
	want := []string{"users", "orders", "transactions", "wallet_requests", "locations", "services", "settings", "meta"}
	if !reflect.DeepEqual(order, want) {
		t.Fatalf("insert order = %v, want %v", order, want)
	}
}

func TestMySQLClipsLongText(t *testing.T) {
	m, f := newFake(t)
	db := fixture()
	db.Txs[0].Note = strings.Repeat("é", 1000)
	db.Settings.Services[0].Desc = strings.Repeat("x", 1000)
	commitAll(t, m, db)
	for _, a := range f.upserts("transactions") {
		if n := len([]rune(a[6].(string))); n > 255 {
			t.Fatalf("ledger note not clipped: %d chars", n)
		}
	}
	for _, a := range f.upserts("services") {
		if n := len(a[2].(string)); n > 255 {
			t.Fatalf("service description not clipped: %d", n)
		}
	}
}

func TestMySQLStatements(t *testing.T) {
	up := tUsers.upsert()
	if !strings.HasPrefix(up, "INSERT INTO `users` (`id`, `name`") || !strings.Contains(up, "ON DUPLICATE KEY UPDATE `name` = VALUES(`name`)") {
		t.Fatalf("unexpected upsert: %s", up)
	}
	if strings.Contains(up, "`id` = VALUES") {
		t.Fatal("primary key must not be in the UPDATE list")
	}
	if got := strings.Count(up, "?"); got != len(tUsers.cols) {
		t.Fatalf("placeholders = %d, columns = %d", got, len(tUsers.cols))
	}
	stmts := splitSQL(schemaSQL)
	if len(stmts) != 8 {
		t.Fatalf("expected 8 CREATE TABLE statements, got %d", len(stmts))
	}
	for _, s := range stmts {
		if !strings.HasPrefix(s, "CREATE TABLE IF NOT EXISTS") {
			t.Fatalf("unexpected statement: %.40s", s)
		}
	}
	// Every column the code reads or writes must exist in schema.sql.
	for _, tb := range allTables() {
		var ddl string
		for _, s := range stmts {
			if strings.HasPrefix(s, "CREATE TABLE IF NOT EXISTS "+tb.name+" ") {
				ddl = s
			}
		}
		if ddl == "" {
			t.Fatalf("table %s missing from schema.sql", tb.name)
		}
		for _, c := range tb.cols {
			if !regexp.MustCompile(`(?m)^\s+` + c + `\s`).MatchString(ddl) {
				t.Errorf("column %s.%s missing from schema.sql", tb.name, c)
			}
		}
	}
}

func TestMySQLMigratesOlderDatabases(t *testing.T) {
	f := &fakeDB{tables: map[string][][]driver.Value{}}
	db := sql.OpenDB(fakeConnector{f})
	defer db.Close()
	if _, err := NewMySQL(db); err != nil {
		t.Fatal(err)
	}
	// the fake reports no information_schema rows, i.e. an old database without the newer columns
	var alters []string
	for _, c := range f.calls {
		if strings.HasPrefix(c.query, "ALTER TABLE") {
			alters = append(alters, c.query)
		}
	}
	want := []string{"paid_at", "qris_image", "qris_status", "dues", "due_since", "doc_photo", "doc_ktp", "doc_ktm", "doc_sim", "doc_review", "avatar", "image", "proof", "pay_methods", "pay_qris"}
	ok := len(alters) == len(want)
	for i := 0; ok && i < len(want); i++ {
		ok = strings.Contains(alters[i], want[i])
	}
	if !ok {
		t.Fatalf("expected migrations %v, got %v", want, alters)
	}
}
