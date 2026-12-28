package store

import (
	"database/sql"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"hash/fnv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"gocampcuss/internal/domain"
)

//go:embed schema.sql
var schemaSQL string

// MySQL persists the in-memory working set into a relational MySQL/MariaDB
// schema (see schema.sql).
//
// It is a write-behind cache: Load reads every table once at startup, and each
// flush upserts only the rows whose content changed since the last successful
// write (tracked with a per-row hash) in a single transaction. Reads never hit
// the database while the server is running.
//
// The caller opens *sql.DB (so this package does not import a driver) and must
// use a DSN with parseTime=true and loc=UTC.
type MySQL struct {
	db *sql.DB

	mu     sync.Mutex
	known  map[string]map[string]uint64 // table -> primary key -> hash of last written row
	txDone int                          // number of ledger rows already inserted
}

// NewMySQL creates any missing tables and returns the Persister.
func NewMySQL(db *sql.DB) (*MySQL, error) {
	for _, stmt := range splitSQL(schemaSQL) {
		if _, err := db.Exec(stmt); err != nil {
			return nil, fmt.Errorf("membuat skema: %w", err)
		}
	}
	if err := migrate(db); err != nil {
		return nil, fmt.Errorf("memperbarui skema: %w", err)
	}
	return &MySQL{db: db, known: map[string]map[string]uint64{}}, nil
}

// migrate upgrades databases created by an earlier version (CREATE TABLE IF NOT EXISTS never alters a table).
// Every step is idempotent. Columns are added here and also appear in schema.sql for fresh installs.
func migrate(db *sql.DB) error {
	for _, c := range []struct{ table, column, ddl string }{
		{"orders", "paid_at", "DATETIME(3) NULL"},
		{"users", "qris_image", "MEDIUMTEXT NULL"},
		{"users", "qris_status", "VARCHAR(10) NULL"},
		{"users", "dues", "BIGINT NOT NULL DEFAULT 0"},
		{"users", "due_since", "DATETIME(3) NULL"},
		{"users", "doc_photo", "MEDIUMTEXT NULL"},
		{"users", "doc_ktp", "MEDIUMTEXT NULL"},
		{"users", "doc_ktm", "MEDIUMTEXT NULL"},
		{"users", "doc_sim", "MEDIUMTEXT NULL"},
		{"users", "doc_review", "TEXT NULL"},
		{"users", "avatar", "MEDIUMTEXT NULL"},
		{"locations", "image", "MEDIUMTEXT NULL"},
		{"wallet_requests", "proof", "MEDIUMTEXT NULL"},
		{"settings", "pay_methods", "TEXT NULL"},
		{"settings", "pay_qris", "MEDIUMTEXT NULL"},
	} {
		var n int
		err := db.QueryRow("SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ?", c.table, c.column).Scan(&n)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return err
		}
		if n == 0 {
			if _, err := db.Exec("ALTER TABLE `" + c.table + "` ADD COLUMN `" + c.column + "` " + c.ddl); err != nil {
				return err
			}
		}
	}
	return nil
}

// Close closes the underlying connection pool.
func (m *MySQL) Close() error { return m.db.Close() }

// ---------------------------------------------------------------- tables

type table struct {
	name string
	cols []string // cols[0] is the key used for upsert, delete and diffing
}

func (t table) quoted() string {
	q := make([]string, len(t.cols))
	for i, c := range t.cols {
		q[i] = "`" + c + "`"
	}
	return strings.Join(q, ", ")
}

func (t table) upsert() string {
	ph := strings.TrimSuffix(strings.Repeat("?, ", len(t.cols)), ", ")
	set := make([]string, 0, len(t.cols)-1)
	for _, c := range t.cols[1:] {
		set = append(set, fmt.Sprintf("`%s` = VALUES(`%s`)", c, c))
	}
	return fmt.Sprintf("INSERT INTO `%s` (%s) VALUES (%s) ON DUPLICATE KEY UPDATE %s",
		t.name, t.quoted(), ph, strings.Join(set, ", "))
}

func (t table) selectAll(orderBy string) string {
	q := fmt.Sprintf("SELECT %s FROM `%s`", t.quoted(), t.name)
	if orderBy != "" {
		q += " ORDER BY " + orderBy
	}
	return q
}

func (t table) deleteByKey() string {
	return fmt.Sprintf("DELETE FROM `%s` WHERE `%s` = ?", t.name, t.cols[0])
}

// The column order here is the order used by both the row builders and the scanners.
var (
	tUsers = table{"users", []string{"id", "name", "email", "phone", "role", "status", "pass_hash", "balance",
		"vehicle_type", "vehicle_plate", "vehicle_model", "vehicle_color", "online", "lat", "lng", "heading",
		"loc_updated", "active_order", "rating_sum", "rating_count", "created_at", "qris_image", "qris_status", "dues", "due_since",
		"doc_photo", "doc_ktp", "doc_ktm", "doc_sim", "doc_review", "avatar"}}
	tOrders = table{"orders", []string{"id", "code", "customer_id", "driver_id", "service",
		"pickup_lat", "pickup_lng", "pickup_address", "dropoff_lat", "dropoff_lng", "dropoff_address",
		"distance_km", "duration_min", "fare", "fee", "driver_earning", "payment", "notes", "status",
		"rating", "review", "cancel_reason", "cancelled_by",
		"created_at", "accepted_at", "arrived_at", "started_at", "completed_at", "paid_at", "cancelled_at"}}
	tTxs      = table{"transactions", []string{"id", "user_id", "type", "amount", "balance", "order_id", "note", "created_at"}}
	tRequests = table{"wallet_requests", []string{"id", "user_id", "type", "amount", "note", "status", "resolve_note", "created_at", "resolved_at", "proof"}}
	tLocs     = table{"locations", []string{"id", "name", "category", "lat", "lng", "sort_order", "image"}}
	tServices = table{"services", []string{"service_key", "name", "description", "vehicle", "base_fare", "per_km", "min_fare", "enabled", "sort_order"}}
	tSettings = table{"settings", []string{"id", "campus_name", "center_lat", "center_lng", "platform_fee_pct",
		"search_radius_km", "search_timeout_sec", "max_distance_km", "min_topup", "min_withdraw", "topup_instructions", "pay_methods", "pay_qris"}}
	tMeta = table{"meta", []string{"k", "v"}}
)

const jwtSecretKey = "jwt_secret"

// ---------------------------------------------------------------- value helpers

type row []any

// tm normalises a time to what DATETIME(3) can hold: UTC, millisecond precision, no monotonic clock.
func tm(t time.Time) time.Time { return t.Round(0).UTC().Truncate(time.Millisecond) }

func ntime(t time.Time) any {
	if t.IsZero() {
		return nil
	}
	return tm(t)
}

func ntimeP(t *time.Time) any {
	if t == nil || t.IsZero() {
		return nil
	}
	return tm(*t)
}

// payMethodsJSON stores the payment accounts as one JSON text value (they are only ever read and written together).
func payMethodsJSON(p []domain.PayMethod) any {
	if len(p) == 0 {
		return nil
	}
	b, _ := json.Marshal(p)
	return string(b)
}

func docReviewJSON(m map[string]domain.DocReview) any {
	if len(m) == 0 {
		return nil
	}
	b, _ := json.Marshal(m)
	return string(b)
}

func nstr(s string) any {
	if s == "" {
		return nil
	}
	return s
}

// clip shortens s to at most n characters so a long free-text value can never
// make a whole batch fail under MySQL strict mode.
func clip(s string, n int) string {
	if utf8.RuneCountInString(s) <= n {
		return s
	}
	return string([]rune(s)[:n])
}

func ptrTime(n sql.NullTime) *time.Time {
	if !n.Valid {
		return nil
	}
	t := n.Time.UTC()
	return &t
}

// ---------------------------------------------------------------- row builders

func userRow(u *domain.User) row {
	var vt, vp, vm, vc any
	if v := u.Vehicle; v != nil {
		vt, vp, vm, vc = clip(v.Type, 8), clip(v.Plate, 16), clip(v.Model, 40), clip(v.Color, 20)
	}
	return row{u.ID, clip(u.Name, 60), clip(u.Email, 120), clip(u.Phone, 20), string(u.Role), clip(u.Status, 16),
		clip(u.PassHash, 255), u.Balance, vt, vp, vm, vc, u.Online, u.Lat, u.Lng, u.Heading,
		ntime(u.LocUpdated), nstr(u.ActiveOrder), u.RatingSum, u.RatingCount, tm(u.CreatedAt),
		nstr(u.QrisImage), nstr(u.QrisStatus), u.Dues, ntimeP(u.DueSince),
		nstr(u.DocPhoto), nstr(u.DocKTP), nstr(u.DocKTM), nstr(u.DocSIM), docReviewJSON(u.DocReview), nstr(u.Avatar)}
}

func orderRow(o *domain.Order) row {
	return row{o.ID, clip(o.Code, 16), o.CustomerID, nstr(o.DriverID), clip(o.Service, 20),
		o.Pickup.Lat, o.Pickup.Lng, clip(o.Pickup.Address, 255),
		o.Dropoff.Lat, o.Dropoff.Lng, clip(o.Dropoff.Address, 255),
		o.DistanceKm, o.DurationMin, o.Fare, o.Fee, o.DriverEarning, clip(o.Payment, 8), clip(o.Notes, 300), clip(o.Status, 12),
		o.Rating, clip(o.Review, 300), clip(o.CancelReason, 255), clip(o.CancelledBy, 16),
		tm(o.CreatedAt), ntimeP(o.AcceptedAt), ntimeP(o.ArrivedAt), ntimeP(o.StartedAt), ntimeP(o.CompletedAt), ntimeP(o.PaidAt), ntimeP(o.CancelledAt)}
}

func txRow(t *domain.Transaction) row {
	return row{t.ID, t.UserID, clip(t.Type, 16), t.Amount, t.Balance, nstr(t.OrderID), clip(t.Note, 255), tm(t.CreatedAt)}
}

func requestRow(r *domain.WalletRequest) row {
	return row{r.ID, r.UserID, clip(r.Type, 10), r.Amount, clip(r.Note, 200), clip(r.Status, 10), clip(r.ResolveNote, 200),
		tm(r.CreatedAt), ntimeP(r.ResolvedAt), nstr(r.Proof)}
}

type tableRows struct {
	t         table
	rows      []row
	deletable bool // rows missing from memory are deleted from the database
}

// rowsOf renders every diffable table in foreign-key-safe order.
// The append-only ledger is handled separately.
func rowsOf(db *domain.DB) []tableRows {
	users := tableRows{t: tUsers}
	for _, u := range db.Users {
		users.rows = append(users.rows, userRow(u))
	}
	orders := tableRows{t: tOrders}
	for _, o := range db.Orders {
		orders.rows = append(orders.rows, orderRow(o))
	}
	reqs := tableRows{t: tRequests}
	for _, r := range db.Requests {
		reqs.rows = append(reqs.rows, requestRow(r))
	}
	locs := tableRows{t: tLocs, deletable: true}
	for i, l := range db.Locations {
		locs.rows = append(locs.rows, row{l.ID, clip(l.Name, 60), clip(l.Category, 30), l.Lat, l.Lng, i, nstr(l.Image)})
	}
	svcs := tableRows{t: tServices, deletable: true}
	for i, s := range db.Settings.Services {
		svcs.rows = append(svcs.rows, row{clip(s.Key, 20), clip(s.Name, 40), clip(s.Desc, 255), clip(s.Vehicle, 8), s.Base, s.PerKm, s.Min, s.Enabled, i})
	}
	st := db.Settings
	settings := tableRows{t: tSettings, rows: []row{{1, clip(st.CampusName, 60), st.CenterLat, st.CenterLng, st.PlatformFeePct,
		st.SearchRadiusKm, st.SearchTimeoutSec, st.MaxDistanceKm, st.MinTopup, st.MinWithdraw, st.TopupInstructions,
		payMethodsJSON(st.PayMethods), nstr(st.PayQris)}}}
	meta := tableRows{t: tMeta, rows: []row{{jwtSecretKey, clip(db.JWTSecret, 255)}}}
	return []tableRows{users, orders, reqs, locs, svcs, settings, meta}
}

func hashRow(r row) uint64 {
	h := fnv.New64a()
	for _, v := range r {
		fmt.Fprintf(h, "%v\x1f", v)
	}
	return h.Sum64()
}

func keyOf(r row) string { return fmt.Sprint(r[0]) }

// ---------------------------------------------------------------- Load

// Load implements Persister.
func (m *MySQL) Load() (*domain.DB, error) {
	out := &domain.DB{
		Users:    map[string]*domain.User{},
		Orders:   map[string]*domain.Order{},
		Requests: map[string]*domain.WalletRequest{},
	}
	wrap := func(name string, err error) error { return fmt.Errorf("membaca tabel %s: %w", name, err) }

	if err := m.each(tUsers.selectAll(""), func(r *sql.Rows) error {
		var u domain.User
		var role string
		var vt, vp, vm, vc, ao, qi, qs sql.NullString
		var lu, ds sql.NullTime
		var dp, dk, dm, dsim, drv, av sql.NullString
		if err := r.Scan(&u.ID, &u.Name, &u.Email, &u.Phone, &role, &u.Status, &u.PassHash, &u.Balance,
			&vt, &vp, &vm, &vc, &u.Online, &u.Lat, &u.Lng, &u.Heading, &lu, &ao,
			&u.RatingSum, &u.RatingCount, &u.CreatedAt, &qi, &qs, &u.Dues, &ds, &dp, &dk, &dm, &dsim, &drv, &av); err != nil {
			return err
		}
		u.Role = domain.Role(role)
		if vt.Valid {
			u.Vehicle = &domain.Vehicle{Type: vt.String, Plate: vp.String, Model: vm.String, Color: vc.String}
		}
		if lu.Valid {
			u.LocUpdated = lu.Time.UTC()
		}
		u.ActiveOrder = ao.String
		u.QrisImage, u.QrisStatus = qi.String, qs.String
		u.DocPhoto, u.DocKTP, u.DocKTM, u.DocSIM = dp.String, dk.String, dm.String, dsim.String
		u.Avatar = av.String
		if drv.Valid && drv.String != "" {
			if jerr := json.Unmarshal([]byte(drv.String), &u.DocReview); jerr != nil {
				return wrap("users", jerr)
			}
		}
		if ds.Valid {
			t := ds.Time.UTC()
			u.DueSince = &t
		}
		u.CreatedAt = u.CreatedAt.UTC()
		out.Users[u.ID] = &u
		return nil
	}); err != nil {
		return nil, wrap("users", err)
	}

	if err := m.each(tOrders.selectAll(""), func(r *sql.Rows) error {
		var o domain.Order
		var drv sql.NullString
		var acc, arr, sta, com, pai, can sql.NullTime
		if err := r.Scan(&o.ID, &o.Code, &o.CustomerID, &drv, &o.Service,
			&o.Pickup.Lat, &o.Pickup.Lng, &o.Pickup.Address, &o.Dropoff.Lat, &o.Dropoff.Lng, &o.Dropoff.Address,
			&o.DistanceKm, &o.DurationMin, &o.Fare, &o.Fee, &o.DriverEarning, &o.Payment, &o.Notes, &o.Status,
			&o.Rating, &o.Review, &o.CancelReason, &o.CancelledBy,
			&o.CreatedAt, &acc, &arr, &sta, &com, &pai, &can); err != nil {
			return err
		}
		o.DriverID = drv.String
		o.CreatedAt = o.CreatedAt.UTC()
		o.AcceptedAt, o.ArrivedAt, o.StartedAt, o.CompletedAt, o.CancelledAt = ptrTime(acc), ptrTime(arr), ptrTime(sta), ptrTime(com), ptrTime(can)
		o.PaidAt = ptrTime(pai)
		out.Orders[o.ID] = &o
		return nil
	}); err != nil {
		return nil, wrap("orders", err)
	}

	if err := m.each(tTxs.selectAll("`seq`"), func(r *sql.Rows) error {
		var t domain.Transaction
		var oid sql.NullString
		if err := r.Scan(&t.ID, &t.UserID, &t.Type, &t.Amount, &t.Balance, &oid, &t.Note, &t.CreatedAt); err != nil {
			return err
		}
		t.OrderID = oid.String
		t.CreatedAt = t.CreatedAt.UTC()
		out.Txs = append(out.Txs, &t)
		return nil
	}); err != nil {
		return nil, wrap("transactions", err)
	}

	if err := m.each(tRequests.selectAll(""), func(r *sql.Rows) error {
		var q domain.WalletRequest
		var res sql.NullTime
		var pf sql.NullString
		if err := r.Scan(&q.ID, &q.UserID, &q.Type, &q.Amount, &q.Note, &q.Status, &q.ResolveNote, &q.CreatedAt, &res, &pf); err != nil {
			return err
		}
		q.CreatedAt = q.CreatedAt.UTC()
		q.ResolvedAt = ptrTime(res)
		q.Proof = pf.String
		out.Requests[q.ID] = &q
		return nil
	}); err != nil {
		return nil, wrap("wallet_requests", err)
	}

	if err := m.each(tLocs.selectAll("`sort_order`, `id`"), func(r *sql.Rows) error {
		var l domain.Location
		var order int
		var img sql.NullString
		if err := r.Scan(&l.ID, &l.Name, &l.Category, &l.Lat, &l.Lng, &order, &img); err != nil {
			return err
		}
		l.Image = img.String
		out.Locations = append(out.Locations, &l)
		return nil
	}); err != nil {
		return nil, wrap("locations", err)
	}

	if err := m.each(tServices.selectAll("`sort_order`, `service_key`"), func(r *sql.Rows) error {
		var s domain.ServiceCfg
		var order int
		if err := r.Scan(&s.Key, &s.Name, &s.Desc, &s.Vehicle, &s.Base, &s.PerKm, &s.Min, &s.Enabled, &order); err != nil {
			return err
		}
		out.Settings.Services = append(out.Settings.Services, s)
		return nil
	}); err != nil {
		return nil, wrap("services", err)
	}

	haveSettings := false
	st := &out.Settings
	var pm, pq sql.NullString
	err := m.db.QueryRow(tSettings.selectAll("")+" LIMIT 1").Scan(new(int), &st.CampusName, &st.CenterLat, &st.CenterLng,
		&st.PlatformFeePct, &st.SearchRadiusKm, &st.SearchTimeoutSec, &st.MaxDistanceKm, &st.MinTopup, &st.MinWithdraw, &st.TopupInstructions, &pm, &pq)
	switch {
	case err == nil:
		haveSettings = true
		st.PayQris = pq.String
		if pm.Valid && pm.String != "" {
			if jerr := json.Unmarshal([]byte(pm.String), &st.PayMethods); jerr != nil {
				return nil, wrap("settings", jerr)
			}
		}
	case errors.Is(err, sql.ErrNoRows):
	default:
		return nil, wrap("settings", err)
	}

	metaPresent := map[string]bool{}
	if err := m.each(tMeta.selectAll(""), func(r *sql.Rows) error {
		var k, v string
		if err := r.Scan(&k, &v); err != nil {
			return err
		}
		metaPresent[k] = true
		if k == jwtSecretKey {
			out.JWTSecret = v
		}
		return nil
	}); err != nil {
		return nil, wrap("meta", err)
	}

	// Remember what is already in the database so the first flush only writes the difference.
	m.mu.Lock()
	defer m.mu.Unlock()
	m.known = map[string]map[string]uint64{}
	for _, tr := range rowsOf(out) {
		if tr.t.name == tSettings.name && !haveSettings {
			continue
		}
		k := make(map[string]uint64, len(tr.rows))
		for _, r := range tr.rows {
			if tr.t.name == tMeta.name && !metaPresent[keyOf(r)] {
				continue // not stored yet: the first flush must write it
			}
			k[keyOf(r)] = hashRow(r)
		}
		m.known[tr.t.name] = k
	}
	m.txDone = len(out.Txs)
	return out, nil
}

func (m *MySQL) each(query string, fn func(*sql.Rows) error) error {
	rows, err := m.db.Query(query)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		if err := fn(rows); err != nil {
			return err
		}
	}
	return rows.Err()
}

// ---------------------------------------------------------------- Save

type upRow struct {
	key  string
	hash uint64
	row  row
}

type tablePlan struct {
	t       table
	up      []upRow
	del     []string
	noTrack bool // append-only ledger: progress is tracked by count instead of per-row hash
}

// Prepare implements Persister. It runs under the Store read lock and only
// reads db; the returned commit performs all SQL.
func (m *MySQL) Prepare(db *domain.DB) (func() error, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	var plans []tablePlan
	for _, tr := range rowsOf(db) {
		p := tablePlan{t: tr.t}
		known := m.known[tr.t.name]
		seen := make(map[string]struct{}, len(tr.rows))
		for _, r := range tr.rows {
			k := keyOf(r)
			seen[k] = struct{}{}
			h := hashRow(r)
			if old, ok := known[k]; !ok || old != h {
				p.up = append(p.up, upRow{key: k, hash: h, row: r})
			}
		}
		if tr.deletable {
			for k := range known {
				if _, ok := seen[k]; !ok {
					p.del = append(p.del, k)
				}
			}
		}
		if len(p.up) > 0 || len(p.del) > 0 {
			plans = append(plans, p)
		}
	}

	txDone := m.txDone
	if txDone > len(db.Txs) {
		txDone = len(db.Txs)
	}
	newTxDone := len(db.Txs)
	if txDone < newTxDone {
		p := tablePlan{t: tTxs, noTrack: true}
		for _, t := range db.Txs[txDone:] {
			p.up = append(p.up, upRow{row: txRow(t)})
		}
		// ledger rows reference users, so insert them right after users/orders
		plans = append(plans, p)
	}
	if len(plans) == 0 {
		return nil, nil
	}
	sortPlans(plans)

	return func() error {
		tx, err := m.db.Begin()
		if err != nil {
			return err
		}
		for _, p := range plans {
			for _, k := range p.del {
				if _, err := tx.Exec(p.t.deleteByKey(), k); err != nil {
					_ = tx.Rollback()
					return fmt.Errorf("hapus dari %s: %w", p.t.name, err)
				}
			}
			if len(p.up) == 0 {
				continue
			}
			stmt, err := tx.Prepare(p.t.upsert())
			if err != nil {
				_ = tx.Rollback()
				return fmt.Errorf("siapkan upsert %s: %w", p.t.name, err)
			}
			for _, u := range p.up {
				if _, err := stmt.Exec(u.row...); err != nil {
					_ = stmt.Close()
					_ = tx.Rollback()
					return fmt.Errorf("simpan ke %s: %w", p.t.name, err)
				}
			}
			_ = stmt.Close()
		}
		if err := tx.Commit(); err != nil {
			return err
		}
		m.mu.Lock()
		defer m.mu.Unlock()
		for _, p := range plans {
			if p.noTrack {
				m.txDone = newTxDone
				continue
			}
			k := m.known[p.t.name]
			if k == nil {
				k = map[string]uint64{}
				m.known[p.t.name] = k
			}
			for _, u := range p.up {
				k[u.key] = u.hash
			}
			for _, d := range p.del {
				delete(k, d)
			}
		}
		return nil
	}, nil
}

// sortPlans orders the plans so foreign keys are always satisfied.
func sortPlans(plans []tablePlan) {
	rank := map[string]int{"users": 0, "orders": 1, "transactions": 2, "wallet_requests": 3,
		"locations": 4, "services": 5, "settings": 6, "meta": 7}
	for i := 1; i < len(plans); i++ {
		for j := i; j > 0 && rank[plans[j].t.name] < rank[plans[j-1].t.name]; j-- {
			plans[j], plans[j-1] = plans[j-1], plans[j]
		}
	}
}

// splitSQL removes "--" comment lines and splits the script into statements.
func splitSQL(src string) []string {
	var b strings.Builder
	for _, line := range strings.Split(src, "\n") {
		if strings.HasPrefix(strings.TrimSpace(line), "--") {
			continue
		}
		b.WriteString(line)
		b.WriteByte('\n')
	}
	var out []string
	for _, s := range strings.Split(b.String(), ";") {
		if s = strings.TrimSpace(s); s != "" {
			out = append(out, s)
		}
	}
	return out
}
