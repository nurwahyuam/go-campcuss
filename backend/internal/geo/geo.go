// Package geo contains distance and fare calculations.
package geo

import (
	"math"

	"gocampcuss/internal/domain"
)

// Haversine returns the great-circle distance in kilometres.
func Haversine(lat1, lng1, lat2, lng2 float64) float64 {
	const earthRadiusKm = 6371.0
	rad := math.Pi / 180
	dLat := (lat2 - lat1) * rad
	dLng := (lng2 - lng1) * rad
	a := math.Sin(dLat/2)*math.Sin(dLat/2) +
		math.Cos(lat1*rad)*math.Cos(lat2*rad)*math.Sin(dLng/2)*math.Sin(dLng/2)
	return 2 * earthRadiusKm * math.Asin(math.Sqrt(a))
}

// ValidLatLng reports whether the coordinates are real, non-null-island values.
func ValidLatLng(lat, lng float64) bool {
	return lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180 && !(lat == 0 && lng == 0) &&
		!math.IsNaN(lat) && !math.IsNaN(lng)
}

// RoundUp500 rounds v up to the next multiple of Rp500.
func RoundUp500(v float64) int64 {
	return int64(math.Ceil(v/500.0)) * 500
}

// CalcFare returns the fare for a service over km kilometres.
func CalcFare(sc domain.ServiceCfg, km float64) int64 {
	f := RoundUp500(float64(sc.Base) + float64(sc.PerKm)*km)
	if f < sc.Min {
		f = sc.Min
	}
	return f
}

// SaneDistance trusts the client's routed distance only when it is plausible
// compared with the straight-line distance; otherwise it falls back to an estimate.
func SaneDistance(clientKm, straightKm float64) float64 {
	if clientKm <= 0 || math.IsNaN(clientKm) || clientKm < straightKm*0.95 || clientKm > straightKm*4+0.5 {
		return math.Round(straightKm*1.3*100) / 100
	}
	return math.Round(clientKm*100) / 100
}

// RoundTo rounds v to n decimal places.
func RoundTo(v float64, n int) float64 {
	p := math.Pow(10, float64(n))
	return math.Round(v*p) / p
}
