package geo

import (
	"math"
	"testing"

	"gocampcuss/internal/domain"
)

func TestHaversine(t *testing.T) {
	// Jakarta (Monas) to Bandung (Gedung Sate) is roughly 116 km in a straight line.
	d := Haversine(-6.1754, 106.8272, -6.9025, 107.6186)
	if d < 110 || d > 122 {
		t.Fatalf("unexpected distance %.1f km", d)
	}
	if Haversine(1, 1, 1, 1) != 0 {
		t.Fatal("distance to self must be 0")
	}
}

func TestValidLatLng(t *testing.T) {
	cases := []struct {
		lat, lng float64
		ok       bool
	}{
		{-7.44, 112.71, true},
		{0, 0, false},
		{91, 10, false},
		{10, 181, false},
		{math.NaN(), 10, false},
	}
	for _, c := range cases {
		if got := ValidLatLng(c.lat, c.lng); got != c.ok {
			t.Errorf("ValidLatLng(%v,%v)=%v want %v", c.lat, c.lng, got, c.ok)
		}
	}
}

func TestCalcFare(t *testing.T) {
	sc := domain.ServiceCfg{Base: 4000, PerKm: 2500, Min: 8000}
	if got := CalcFare(sc, 0.3); got != 8000 { // 4750 -> below minimum
		t.Errorf("short trip: got %d want 8000", got)
	}
	if got := CalcFare(sc, 3); got != 11500 { // 4000+7500
		t.Errorf("3 km: got %d want 11500", got)
	}
	if got := CalcFare(sc, 3.1); got != 12000 { // 11750 rounds up to 12000
		t.Errorf("3.1 km: got %d want 12000", got)
	}
}

func TestSaneDistance(t *testing.T) {
	if got := SaneDistance(1.2, 1.0); got != 1.2 {
		t.Errorf("plausible route should be kept, got %v", got)
	}
	if got := SaneDistance(0.1, 5); got != 6.5 { // shorter than straight line: use estimate
		t.Errorf("implausibly short route: got %v", got)
	}
	if got := SaneDistance(500, 5); got != 6.5 {
		t.Errorf("implausibly long route: got %v", got)
	}
	if got := SaneDistance(math.NaN(), 5); got != 6.5 {
		t.Errorf("NaN: got %v", got)
	}
}
