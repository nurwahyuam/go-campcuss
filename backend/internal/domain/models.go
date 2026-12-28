// Package domain defines the core entities shared across the application.
package domain

import "time"

type Role string

const (
	RoleCustomer Role = "customer"
	RoleDriver   Role = "driver"
	RoleAdmin    Role = "admin"
)

// Order statuses
const (
	StSearching = "searching"
	StAccepted  = "accepted"
	StArrived   = "arrived"
	StOngoing   = "ongoing"
	StPayment   = "payment" // QRIS orders only: arrived at the destination, waiting for the customer to pay
	StCompleted = "completed"
	StCancelled = "cancelled"
)

type Vehicle struct {
	Type  string `json:"type"` // motor | car
	Plate string `json:"plate"`
	Model string `json:"model"`
	Color string `json:"color"`
}

type User struct {
	ID          string    `json:"id"`
	Name        string    `json:"name"`
	Email       string    `json:"email"`
	Phone       string    `json:"phone"`
	Role        Role      `json:"role"`
	Status      string    `json:"status"` // active | pending | suspended
	PassHash    string    `json:"pass_hash,omitempty"`
	Balance     int64     `json:"balance"`
	Vehicle     *Vehicle  `json:"vehicle,omitempty"`
	Online      bool      `json:"online"`
	Lat         float64   `json:"lat"`
	Lng         float64   `json:"lng"`
	Heading     float64   `json:"heading"`
	LocUpdated  time.Time `json:"loc_updated"`
	ActiveOrder string    `json:"active_order,omitempty"`
	RatingSum   int       `json:"rating_sum"`
	RatingCount int       `json:"rating_count"`
	CreatedAt   time.Time `json:"created_at"`
	// drivers: their own QRIS (data URL). Never part of PublicUser; fetched on demand.
	QrisImage  string `json:"qris_image,omitempty"`
	QrisStatus string `json:"qris_status,omitempty"` // "" | pending | approved | rejected
	// drivers: platform fees owed (tanggungan). Cash and QRIS money goes straight to the driver, so each
	// completed order adds its fee here; the driver pays it to the admin. DueSince is when the debt began.
	Dues     int64      `json:"dues"`
	DueSince *time.Time `json:"due_since,omitempty"`
	// drivers: identity documents (image data URLs), never part of PublicUser. A driver cannot go online
	// until all four are uploaded.
	DocPhoto string `json:"doc_photo,omitempty"`
	DocKTP   string `json:"doc_ktp,omitempty"`
	DocKTM   string `json:"doc_ktm,omitempty"`
	DocSIM   string `json:"doc_sim,omitempty"`
	// customers: profile photo (small data URL) that must exist before ordering. Drivers use DocPhoto instead.
	Avatar string `json:"avatar,omitempty"`
	// admin review of each document, by kind. A document with an image but no entry counts as pending.
	DocReview map[string]DocReview `json:"doc_review,omitempty"`
}

// AvatarImage is the picture shown as the account photo: a driver's profile document, otherwise Avatar.
func (u *User) AvatarImage() string {
	if u.Role == RoleDriver {
		return u.DocPhoto
	}
	return u.Avatar
}

// DocReview is the admin's verdict on one document.
type DocReview struct {
	Status string `json:"status"` // pending | approved | rejected
	Reason string `json:"reason,omitempty"`
}

// DocKinds are the documents a driver must provide, in display order.
var DocKinds = []string{"photo", "ktp", "ktm", "sim"}

// Doc returns a pointer to the stored image for a document kind (nil for an unknown kind).
func (u *User) Doc(kind string) *string {
	switch kind {
	case "photo":
		return &u.DocPhoto
	case "ktp":
		return &u.DocKTP
	case "ktm":
		return &u.DocKTM
	case "sim":
		return &u.DocSIM
	}
	return nil
}

// DocState is "" (not uploaded), "pending", "approved" or "rejected" (rejected documents have their image removed).
func (u *User) DocState(kind string) string {
	img := u.Doc(kind)
	if img == nil {
		return ""
	}
	if r, ok := u.DocReview[kind]; ok && r.Status == "rejected" && *img == "" {
		return "rejected"
	}
	if *img == "" {
		return ""
	}
	if r, ok := u.DocReview[kind]; ok && r.Status == "approved" {
		return "approved"
	}
	return "pending"
}

// DocsMissing lists the documents the driver still has to upload (never uploaded, or rejected). Nil for non-drivers.
func (u *User) DocsMissing() []string {
	if u.Role != RoleDriver {
		return nil
	}
	var m []string
	for _, k := range DocKinds {
		if st := u.DocState(k); st == "" || st == "rejected" {
			m = append(m, k)
		}
	}
	return m
}

// DocsPending lists uploaded documents that wait for admin review.
func (u *User) DocsPending() []string {
	if u.Role != RoleDriver {
		return nil
	}
	var m []string
	for _, k := range DocKinds {
		if u.DocState(k) == "pending" {
			m = append(m, k)
		}
	}
	return m
}

// DocsApproved reports whether every required document is uploaded and approved by an admin. Drivers
// need this to go online or accept orders.
func (u *User) DocsApproved() bool {
	for _, k := range DocKinds {
		if u.DocState(k) != "approved" {
			return false
		}
	}
	return true
}

// DocStates maps every kind to its state, for the UI.
func (u *User) DocStates() map[string]string {
	m := map[string]string{}
	for _, k := range DocKinds {
		m[k] = u.DocState(k)
	}
	return m
}

// SimLabel names the licence class a driver needs for their vehicle.
func (u *User) SimLabel() string {
	if u.Vehicle != nil && u.Vehicle.Type == "car" {
		return "SIM A"
	}
	return "SIM C"
}

// DueDays is how long a driver may carry a fee debt, counted from the first unpaid fee.
const DueDays = 30

// DueAt is the deadline for paying the current debt (nil when there is none).
func (u *User) DueAt() *time.Time {
	if u.Dues <= 0 || u.DueSince == nil {
		return nil
	}
	t := u.DueSince.AddDate(0, 0, DueDays)
	return &t
}

// Overdue reports whether the driver's fee debt is past its deadline.
func (u *User) Overdue(now time.Time) bool {
	t := u.DueAt()
	return t != nil && now.After(*t)
}

// PublicUser is what the API returns (never includes the password hash).
type PublicUser struct {
	ID          string     `json:"id"`
	Name        string     `json:"name"`
	Email       string     `json:"email"`
	Phone       string     `json:"phone"`
	Role        Role       `json:"role"`
	Status      string     `json:"status"`
	Balance     int64      `json:"balance"`
	Vehicle     *Vehicle   `json:"vehicle,omitempty"`
	Online      bool       `json:"online"`
	Lat         float64    `json:"lat,omitempty"`
	Lng         float64    `json:"lng,omitempty"`
	ActiveOrder string     `json:"active_order,omitempty"`
	Rating      float64    `json:"rating"`
	RatingCount int        `json:"rating_count"`
	CreatedAt   time.Time  `json:"created_at"`
	QrisStatus  string     `json:"qris_status,omitempty"`
	Dues        int64      `json:"dues"`
	DueAt       *time.Time `json:"due_at,omitempty"`
	Overdue     bool       `json:"overdue"`
	// drivers: which required documents are still missing; empty means the profile is complete
	DocsMissing     []string          `json:"docs_missing,omitempty"` // still to upload (or re-upload)
	DocsPending     []string          `json:"docs_pending,omitempty"` // uploaded, waiting for the admin
	DocStates       map[string]string `json:"doc_states,omitempty"`
	ProfileComplete bool              `json:"profile_complete"` // every document approved
	SimLabel        string            `json:"sim_label,omitempty"`
	HasAvatar       bool              `json:"has_avatar"`       // an account photo exists (customers cannot order without one)
	Avatar          string            `json:"avatar,omitempty"` // the photo itself, only in a user's own responses (see Self)
}

func (u *User) Public() PublicUser {
	r := 0.0
	if u.RatingCount > 0 {
		r = float64(u.RatingSum) / float64(u.RatingCount)
	}
	pu := PublicUser{
		ID: u.ID, Name: u.Name, Email: u.Email, Phone: u.Phone, Role: u.Role,
		Status: u.Status, Balance: u.Balance, Vehicle: u.Vehicle, Online: u.Online,
		Lat: u.Lat, Lng: u.Lng, ActiveOrder: u.ActiveOrder,
		Rating: r, RatingCount: u.RatingCount, CreatedAt: u.CreatedAt, QrisStatus: u.QrisStatus,
		Dues: u.Dues, DueAt: u.DueAt(), Overdue: u.Overdue(time.Now()),
		DocsMissing: u.DocsMissing(), DocsPending: u.DocsPending(), ProfileComplete: u.Role != RoleDriver || u.DocsApproved(),
	}
	pu.HasAvatar = u.AvatarImage() != ""
	if u.Role == RoleDriver {
		pu.SimLabel = u.SimLabel()
		pu.DocStates = u.DocStates()
	}
	return pu
}

// Self is Public plus the account photo; only for responses that go back to the user themself.
func (u *User) Self() PublicUser {
	p := u.Public()
	p.Avatar = u.AvatarImage()
	return p
}

type Place struct {
	Lat     float64 `json:"lat"`
	Lng     float64 `json:"lng"`
	Address string  `json:"address"`
}

type Order struct {
	ID            string     `json:"id"`
	Code          string     `json:"code"`
	CustomerID    string     `json:"customer_id"`
	DriverID      string     `json:"driver_id,omitempty"`
	Service       string     `json:"service"`
	Pickup        Place      `json:"pickup"`
	Dropoff       Place      `json:"dropoff"`
	DistanceKm    float64    `json:"distance_km"`
	DurationMin   int        `json:"duration_min"`
	Fare          int64      `json:"fare"`
	Fee           int64      `json:"fee"`
	DriverEarning int64      `json:"driver_earning"`
	Payment       string     `json:"payment"` // cash | qris, both paid straight to the driver (legacy orders may say wallet)
	Notes         string     `json:"notes,omitempty"`
	Status        string     `json:"status"`
	Rating        int        `json:"rating,omitempty"`
	Review        string     `json:"review,omitempty"`
	CancelReason  string     `json:"cancel_reason,omitempty"`
	CancelledBy   string     `json:"cancelled_by,omitempty"`
	CreatedAt     time.Time  `json:"created_at"`
	AcceptedAt    *time.Time `json:"accepted_at,omitempty"`
	ArrivedAt     *time.Time `json:"arrived_at,omitempty"`
	StartedAt     *time.Time `json:"started_at,omitempty"`
	CompletedAt   *time.Time `json:"completed_at,omitempty"`
	PaidAt        *time.Time `json:"paid_at,omitempty"` // QRIS: when the customer said they paid
	CancelledAt   *time.Time `json:"cancelled_at,omitempty"`
}

type Brief struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Phone string `json:"phone,omitempty"`
}

type DriverBrief struct {
	ID          string   `json:"id"`
	Name        string   `json:"name"`
	Phone       string   `json:"phone,omitempty"`
	Vehicle     *Vehicle `json:"vehicle,omitempty"`
	Rating      float64  `json:"rating"`
	RatingCount int      `json:"rating_count"`
	Lat         float64  `json:"lat"`
	Lng         float64  `json:"lng"`
	Heading     float64  `json:"heading"`
}

type OrderView struct {
	*Order
	Customer         *Brief       `json:"customer,omitempty"`
	Driver           *DriverBrief `json:"driver,omitempty"`
	PickupDistanceKm *float64     `json:"pickup_distance_km,omitempty"` // driver -> pickup (drivers only); a pointer so an exact 0 is still sent
	Trail            [][2]float64 `json:"trail,omitempty"`              // [lat,lng] points the driver actually drove (single-order and admin-live views only)
}

type Transaction struct {
	ID        string    `json:"id"`
	UserID    string    `json:"user_id"`
	Type      string    `json:"type"` // order_fee (dues +) | dues_payment (dues -) | adjust | legacy: topup | withdraw | order_payment | order_earning | refund
	Amount    int64     `json:"amount"`
	Balance   int64     `json:"balance"`
	OrderID   string    `json:"order_id,omitempty"`
	Note      string    `json:"note,omitempty"`
	CreatedAt time.Time `json:"created_at"`
}

type WalletRequest struct {
	ID          string     `json:"id"`
	UserID      string     `json:"user_id"`
	Type        string     `json:"type"` // dues (pay fee debt) | legacy: topup | withdraw
	Amount      int64      `json:"amount"`
	Note        string     `json:"note,omitempty"`
	Status      string     `json:"status"` // pending | approved | rejected
	ResolveNote string     `json:"resolve_note,omitempty"`
	CreatedAt   time.Time  `json:"created_at"`
	ResolvedAt  *time.Time `json:"resolved_at,omitempty"`
	// Proof is the transfer receipt (image data URL). It is stripped from list responses (HasProof tells it exists)
	// and served on its own to admins.
	Proof    string `json:"proof,omitempty"`
	HasProof bool   `json:"has_proof,omitempty"`
}

// Public is a copy that is safe for list responses (no heavy proof image).
func (r *WalletRequest) Public() *WalletRequest {
	c := *r
	c.HasProof = r.Proof != ""
	c.Proof = ""
	return &c
}

type WalletRequestView struct {
	*WalletRequest
	UserName  string `json:"user_name"`
	UserRole  Role   `json:"user_role"`
	UserPhone string `json:"user_phone"`
}

type Location struct {
	ID       string  `json:"id"`
	Name     string  `json:"name"`
	Category string  `json:"category"`
	Lat      float64 `json:"lat"`
	Lng      float64 `json:"lng"`
	Image    string  `json:"image,omitempty"` // photo of the place as a data URL, served by GET /api/locations/{id}/image
}

// LocationView is what list responses carry: never the heavy photo itself, only whether there is one.
type LocationView struct {
	ID       string  `json:"id"`
	Name     string  `json:"name"`
	Category string  `json:"category"`
	Lat      float64 `json:"lat"`
	Lng      float64 `json:"lng"`
	HasImage bool    `json:"has_image"`
}

func (l *Location) View() LocationView {
	return LocationView{ID: l.ID, Name: l.Name, Category: l.Category, Lat: l.Lat, Lng: l.Lng, HasImage: l.Image != ""}
}

// LocationViews converts a slice for a list response (never nil, so JSON shows []).
func LocationViews(in []*Location) []LocationView {
	out := make([]LocationView, 0, len(in))
	for _, l := range in {
		out = append(out, l.View())
	}
	return out
}

type ServiceCfg struct {
	Key     string `json:"key"`
	Name    string `json:"name"`
	Desc    string `json:"desc"`
	Vehicle string `json:"vehicle"` // motor | car
	Base    int64  `json:"base"`
	PerKm   int64  `json:"per_km"`
	Min     int64  `json:"min"`
	Enabled bool   `json:"enabled"`
}

type Settings struct {
	CampusName        string       `json:"campus_name"`
	CenterLat         float64      `json:"center_lat"`
	CenterLng         float64      `json:"center_lng"`
	PlatformFeePct    int          `json:"platform_fee_pct"`
	SearchRadiusKm    float64      `json:"search_radius_km"`
	SearchTimeoutSec  int          `json:"search_timeout_sec"`
	MaxDistanceKm     float64      `json:"max_distance_km"`
	MinTopup          int64        `json:"min_topup"`
	MinWithdraw       int64        `json:"min_withdraw"`
	TopupInstructions string       `json:"topup_instructions"`
	Services          []ServiceCfg `json:"services"`
	// where drivers pay their fee debt: an admin QRIS image and bank / e-wallet accounts
	PayQris    string      `json:"pay_qris,omitempty"`
	PayMethods []PayMethod `json:"pay_methods"`
}

// PayMethod is one account drivers can transfer to.
type PayMethod struct {
	Kind   string `json:"kind"`   // bank | ovo | dana | shopeepay | gopay | other
	Name   string `json:"name"`   // bank or wallet name, e.g. "BCA"
	Number string `json:"number"` // account or phone number
	Holder string `json:"holder"` // account holder name
}

type DB struct {
	JWTSecret string                    `json:"jwt_secret"`
	Users     map[string]*User          `json:"users"`
	Orders    map[string]*Order         `json:"orders"`
	Txs       []*Transaction            `json:"txs"`
	Requests  map[string]*WalletRequest `json:"requests"`
	Locations []*Location               `json:"locations"`
	Settings  Settings                  `json:"settings"`
}
