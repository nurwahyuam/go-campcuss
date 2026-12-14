// Package store is an in-memory working set that is loaded from, and written
// back to, a Persister (MySQL or a JSON file).
package store

import (
	"crypto/rand"
	"encoding/base32"
	"encoding/hex"
	"log"
	"strings"
	"sync"
	"time"

	"gocampcuss/internal/domain"
)

// Store keeps the whole data set in memory and persists changes in the
// background through a Persister. Callers take Mu themselves.
type Store struct {
	// Mu guards DB.
	Mu    sync.RWMutex
	DB    *domain.DB
	p     Persister
	dirty chan struct{}
	done  chan struct{}
	wg    sync.WaitGroup
}

// NewID returns a random 16-character hex identifier.
func NewID() string {
	b := make([]byte, 8)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

// NewCode returns a short human-friendly order code such as GC-AB12C.
func NewCode() string {
	b := make([]byte, 4)
	_, _ = rand.Read(b)
	return "GC-" + strings.ToUpper(strings.TrimRight(base32.StdEncoding.EncodeToString(b), "="))[:5]
}

func randomSecret() string {
	b := make([]byte, 32)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func defaultSettings() domain.Settings {
	return domain.Settings{
		CampusName:       "Campcuss Campus",
		CenterLat:        -7.4478,
		CenterLng:        112.7183,
		PlatformFeePct:   10,
		SearchRadiusKm:   5,
		SearchTimeoutSec: 180,
		MaxDistanceKm:    30,
		MinTopup:         10000,
		MinWithdraw:      20000,
		TopupInstructions: "Bayar tanggungan biaya layanan: serahkan uang tunai ke loket admin kampus " +
			"atau transfer sesuai instruksi admin, lalu kirim pembayaran di sini. " +
			"Tanggungan berkurang setelah admin menyetujui.",
		Services: []domain.ServiceCfg{
			{Key: "ride", Name: "Campus Ride", Desc: "Ojek motor antar jemput", Vehicle: "motor", Base: 4000, PerKm: 2500, Min: 8000, Enabled: true},
			{Key: "car", Name: "Campus Car", Desc: "Mobil nyaman untuk berkelompok", Vehicle: "car", Base: 8000, PerKm: 4500, Min: 15000, Enabled: true},
			{Key: "send", Name: "Campus Send", Desc: "Kirim paket & dokumen", Vehicle: "motor", Base: 5000, PerKm: 2500, Min: 9000, Enabled: true},
			{Key: "titip", Name: "Campus Titip", Desc: "Titip beli makanan & barang", Vehicle: "motor", Base: 6000, PerKm: 2500, Min: 10000, Enabled: true},
		},
	}
}

func defaultLocations(s domain.Settings) []*domain.Location {
	// Demo campus points around the map centre. Admin can edit / replace these.
	type p struct {
		n, c   string
		dy, dx float64
	}
	pts := []p{
		{"Gerbang Utama", "Gerbang", 0.0000, 0.0000},
		{"Perpustakaan Pusat", "Gedung", 0.0016, 0.0012},
		{"Kantin Pusat", "Makan", -0.0012, 0.0018},
		{"Fakultas Teknik", "Gedung", 0.0028, -0.0016},
		{"Asrama Mahasiswa", "Asrama", -0.0030, -0.0014},
		{"Gedung Rektorat", "Gedung", 0.0010, 0.0034},
		{"Lapangan Olahraga", "Fasilitas", -0.0022, 0.0036},
		{"Masjid Kampus", "Fasilitas", 0.0036, 0.0020},
	}
	out := make([]*domain.Location, 0, len(pts))
	for _, x := range pts {
		out = append(out, &domain.Location{ID: NewID(), Name: x.n, Category: x.c, Lat: s.CenterLat + x.dy, Lng: s.CenterLng + x.dx})
	}
	return out
}

// Open stores everything in a JSON file at path. It is shorthand for
// OpenWith(NewJSONFile(path)).
func Open(path string) (*Store, error) { return OpenWith(NewJSONFile(path)) }

// OpenWith loads the database from p, fills in defaults for anything missing
// (JWT secret, settings, campus locations) and starts the background saver.
func OpenWith(p Persister) (*Store, error) {
	db, err := p.Load()
	if err != nil {
		return nil, err
	}
	s := &Store{DB: db, p: p, dirty: make(chan struct{}, 1), done: make(chan struct{})}
	d := s.DB
	if d.JWTSecret == "" {
		d.JWTSecret = randomSecret()
	}
	if d.Users == nil {
		d.Users = map[string]*domain.User{}
	}
	if d.Orders == nil {
		d.Orders = map[string]*domain.Order{}
	}
	if d.Requests == nil {
		d.Requests = map[string]*domain.WalletRequest{}
	}
	if len(d.Settings.Services) == 0 {
		d.Settings = defaultSettings()
	}
	if len(d.Locations) == 0 {
		d.Locations = defaultLocations(d.Settings)
	}
	s.wg.Add(1)
	go s.saver()
	s.MarkDirty()
	return s, nil
}

// MarkDirty schedules a debounced write to disk.
func (s *Store) MarkDirty() {
	select {
	case s.dirty <- struct{}{}:
	default:
	}
}

func (s *Store) saver() {
	defer s.wg.Done()
	for {
		select {
		case <-s.dirty:
			time.Sleep(300 * time.Millisecond) // coalesce bursts
			s.flush()
		case <-s.done:
			s.flush()
			return
		}
	}
}

func (s *Store) flush() {
	s.Mu.RLock()
	commit, err := s.p.Prepare(s.DB)
	s.Mu.RUnlock()
	if err != nil {
		log.Printf("store: gagal menyiapkan penyimpanan: %v", err)
		return
	}
	if commit == nil {
		return // nothing changed
	}
	if err := commit(); err != nil {
		log.Printf("store: gagal menyimpan ke database: %v (dicoba lagi dalam 2 detik)", err)
		go func() {
			select {
			case <-time.After(2 * time.Second):
				s.MarkDirty()
			case <-s.done:
			}
		}()
	}
}

// Close flushes pending data, stops the saver and closes the Persister.
func (s *Store) Close() {
	close(s.done)
	s.wg.Wait()
	if err := s.p.Close(); err != nil {
		log.Printf("store: gagal menutup database: %v", err)
	}
}
