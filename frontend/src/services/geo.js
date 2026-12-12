// Free map services only: OpenStreetMap tiles, OSRM routing, Nominatim geocoding. No API keys.

export const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
export const TILE_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'

export function haversine(a, b) {
  const R = 6371, rad = Math.PI / 180
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(x))
}

const routeCache = new Map()

// returns { coords: [[lat,lng],...], km, min, approx }
export async function getRoute(a, b, signal) {
  const key = [a.lat, a.lng, b.lat, b.lng].map((n) => n.toFixed(5)).join(',')
  if (routeCache.has(key)) return routeCache.get(key)
  const fallback = () => {
    const km = haversine(a, b) * 1.3
    return { coords: [[a.lat, a.lng], [b.lat, b.lng]], km, min: Math.max(1, Math.round((km / 25) * 60)), approx: true }
  }
  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${a.lng},${a.lat};${b.lng},${b.lat}?overview=full&geometries=geojson`
    const res = await fetch(url, { signal })
    if (!res.ok) throw new Error('osrm')
    const data = await res.json()
    const r = data.routes?.[0]
    if (!r) throw new Error('no route')
    const out = {
      coords: r.geometry.coordinates.map(([lng, lat]) => [lat, lng]),
      km: r.distance / 1000,
      min: Math.max(1, Math.round(r.duration / 60)),
      approx: false,
    }
    routeCache.set(key, out)
    return out
  } catch (e) {
    if (e.name === 'AbortError') throw e
    return fallback()
  }
}

export async function searchPlaces(q, center, signal) {
  const d = 0.15
  const vb = `${center.lng - d},${center.lat + d},${center.lng + d},${center.lat - d}`
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&countrycodes=id&accept-language=id&viewbox=${vb}&q=${encodeURIComponent(q)}`
  const res = await fetch(url, { signal })
  if (!res.ok) return []
  const data = await res.json()
  return data.map((p) => ({
    id: 'osm' + p.place_id,
    name: (p.name || p.display_name.split(',')[0]).trim(),
    address: p.display_name.split(',').slice(0, 3).join(',').trim(),
    lat: parseFloat(p.lat),
    lng: parseFloat(p.lon),
  }))
}

export async function reverseGeocode(lat, lng, signal) {
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&accept-language=id&lat=${lat}&lon=${lng}`
    const res = await fetch(url, { signal })
    if (!res.ok) throw new Error('rev')
    const p = await res.json()
    const a = p.address || {}
    const road = a.road || a.pedestrian || a.neighbourhood || a.suburb
    const name = p.name || road
    return name ? [name, a.suburb || a.village].filter(Boolean).filter((v, i, arr) => arr.indexOf(v) === i).join(', ') : 'Titik di peta'
  } catch (e) {
    if (e.name === 'AbortError') throw e
    return 'Titik di peta'
  }
}

export function getPosition(opts = {}) {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('GPS tidak didukung di perangkat ini'))
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, heading: p.coords.heading || 0 }),
      (e) => reject(new Error(e.code === 1 ? 'Izin lokasi ditolak. Aktifkan di pengaturan browser.' : 'Lokasi belum tersedia, coba lagi.')),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 5000, ...opts },
    )
  })
}
