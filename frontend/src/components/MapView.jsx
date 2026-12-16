import { useEffect, useRef } from 'react'
import L from 'leaflet'
import { TILE_ATTR, TILE_URL } from '../services/geo'

const VEH = { motor: '🏍️', car: '🚗' }

function iconFor(m) {
  if (m.kind === 'pickup') return L.divIcon({ className: 'gc-marker', iconSize: [36, 36], iconAnchor: [18, 18], html: `<div class="pin pickup"><i></i></div>` })
  if (m.kind === 'drop') return L.divIcon({ className: 'gc-marker', iconSize: [36, 36], iconAnchor: [18, 18], html: `<div class="pin drop"><i></i></div>` })
  if (m.kind === 'me') return L.divIcon({ className: 'gc-marker gc-move', iconSize: [36, 36], iconAnchor: [18, 18], html: `<div class="pin me"><i></i></div>` })
  const sm = m.small ? ' sm' : ''
  const busy = m.busy ? ' busy' : ''
  const label = m.label ? `<span class="pin-label">${String(m.label).replace(/[<>&"]/g, '')}</span>` : ''
  const size = m.small ? 30 : 40
  return L.divIcon({
    className: 'gc-marker gc-move', iconSize: [size, size], iconAnchor: [size / 2, size / 2],
    html: `<div style="position:relative">${label}<div class="veh${sm}${busy}">${VEH[m.vehicle] || VEH.motor}</div></div>`,
  })
}

/**
 * Imperative Leaflet wrapper.
 * markers: [{id, lat, lng, kind: pickup|drop|me|driver, vehicle, busy, small, label}]
 * route: [[lat,lng],...] planned route (blue)
 * route2: [[lat,lng],...] second leg (dashed violet), e.g. pickup -> destination
 * trails: [{id, coords:[[lat,lng],...]}] path a driver actually drove (amber, with a start dot)
 * fit: array of {lat,lng} to frame   padding: {top,bottom} px of UI overlays; on desktop `bottom` means the left panel
 */
export default function MapView({ center, zoom = 16, markers = [], route, fit, padding = {}, onClick, onMove, className = '', controls = false, focus, trails, route2 }) {
  const el = useRef(null)
  const map = useRef(null)
  const layer = useRef(null)
  const markerRefs = useRef(new Map())
  const routeRef = useRef(null)
  const trailRef = useRef(null)
  const route2Ref = useRef(null)
  const clickRef = useRef(onClick)
  const moveRef = useRef(onMove)
  clickRef.current = onClick
  moveRef.current = onMove

  useEffect(() => {
    const m = L.map(el.current, { zoomControl: false, attributionControl: true, zoomSnap: 0.5, tap: true }).setView([center.lat, center.lng], zoom)
    L.tileLayer(TILE_URL, { attribution: TILE_ATTR, maxZoom: 19 }).addTo(m)
    if (controls) L.control.zoom({ position: 'topright' }).addTo(m)
    layer.current = L.layerGroup().addTo(m)
    m.on('click', (e) => clickRef.current?.({ lat: e.latlng.lat, lng: e.latlng.lng }))
    m.on('moveend', () => { const c = m.getCenter(); moveRef.current?.({ lat: c.lat, lng: c.lng }) })
    map.current = m
    const ro = new ResizeObserver(() => m.invalidateSize())
    ro.observe(el.current)
    return () => { ro.disconnect(); m.remove(); map.current = null; markerRefs.current.clear() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // markers (diffed by id so moving vehicles glide instead of re-mounting)
  useEffect(() => {
    const refs = markerRefs.current
    const seen = new Set()
    markers.forEach((m) => {
      if (m.lat == null || m.lng == null) return
      seen.add(m.id)
      const sig = [m.kind, m.vehicle, m.busy, m.label, m.small].join('|')
      const cur = refs.get(m.id)
      if (cur) {
        cur.marker.setLatLng([m.lat, m.lng])
        if (cur.sig !== sig) { cur.marker.setIcon(iconFor(m)); cur.sig = sig }
      } else {
        const marker = L.marker([m.lat, m.lng], { icon: iconFor(m), keyboard: false, zIndexOffset: m.kind === 'driver' || m.kind === 'me' ? 1000 : 0 }).addTo(layer.current)
        refs.set(m.id, { marker, sig })
      }
    })
    for (const [id, cur] of refs) if (!seen.has(id)) { layer.current.removeLayer(cur.marker); refs.delete(id) }
  }, [markers])

  useEffect(() => {
    if (routeRef.current) { routeRef.current.remove(); routeRef.current = null }
    if (route && route.length > 1 && map.current) {
      const g = L.layerGroup()
      L.polyline(route, { color: '#151A3D', weight: 9, opacity: 0.16, lineCap: 'round' }).addTo(g)
      L.polyline(route, { color: '#3A46F5', weight: 5, opacity: 1, lineCap: 'round', lineJoin: 'round' }).addTo(g)
      g.addTo(map.current)
      routeRef.current = g
    }
  }, [route])

  useEffect(() => {
    if (route2Ref.current) { route2Ref.current.remove(); route2Ref.current = null }
    if (route2 && route2.length > 1 && map.current) {
      const g = L.layerGroup()
      L.polyline(route2, { color: '#fff', weight: 9, opacity: 0.85, lineCap: 'round' }).addTo(g)
      L.polyline(route2, { color: '#8B5CF6', weight: 5, opacity: 1, dashArray: '2 10', lineCap: 'round', lineJoin: 'round' }).addTo(g)
      g.addTo(map.current)
      route2Ref.current = g
    }
  }, [route2])

  // trails: where the driver has actually been
  const trailSig = trails ? trails.map((t) => `${t.id}:${t.coords.length}`).join('|') : ''
  useEffect(() => {
    if (trailRef.current) { trailRef.current.remove(); trailRef.current = null }
    if (!trails || !map.current) return
    const g = L.layerGroup()
    trails.forEach((t) => {
      if (!t.coords || t.coords.length < 2) return
      L.polyline(t.coords, { color: '#fff', weight: 9, opacity: 0.9, lineCap: 'round', lineJoin: 'round' }).addTo(g)
      L.polyline(t.coords, { color: '#FFB020', weight: 5, opacity: 1, lineCap: 'round', lineJoin: 'round' }).addTo(g)
      L.circleMarker(t.coords[0], { radius: 6, color: '#fff', weight: 3, fillColor: '#FFB020', fillOpacity: 1 }).addTo(g)
    })
    g.addTo(map.current)
    trailRef.current = g
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trailSig])

  const fitKey = fit ? fit.map((p) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`).join('|') : ''
  const padKey = `${padding.top || 0}/${padding.bottom || 0}`
  useEffect(() => {
    const m = map.current
    if (!m || !fit || fit.length === 0) return
    // desktop (lg+): the info panel floats on the left, so reserve width there instead of height at the bottom
    const desk = typeof window !== 'undefined' && window.matchMedia?.('(min-width: 1024px)').matches && padding.bottom
    const opts = {
      paddingTopLeft: [desk ? 470 : 40, (padding.top || 0) + 40],
      paddingBottomRight: [40, desk ? 60 : (padding.bottom || 0) + 40],
      maxZoom: 17, animate: true,
    }
    if (fit.length === 1) m.setView([fit[0].lat, fit[0].lng], Math.max(m.getZoom(), 16), { animate: true })
    else m.fitBounds(L.latLngBounds(fit.map((p) => [p.lat, p.lng])), opts)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey, padKey])

  const focusKey = focus ? `${focus.lat},${focus.lng},${focus.n || 0}` : ''
  useEffect(() => {
    if (map.current && focus) map.current.flyTo([focus.lat, focus.lng], focus.zoom || 17, { duration: 0.6 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusKey])

  return <div ref={el} className={'h-full w-full ' + className} />
}
