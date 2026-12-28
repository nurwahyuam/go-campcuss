import { memo, useEffect, useMemo, useRef, useState } from 'react'
import Icon from './Icon'

/* ---------- isometric projection (world units are tiles) ---------- */
const S = 34
const A = S * 0.866
const B = S * 0.5
const Z = 30
const P = (x, y, z = 0) => [(x - y) * A, (x + y) * B - z * Z]
const pts = (list) => list.map(([x, y, z]) => P(x, y, z).map((n) => n.toFixed(1)).join(',')).join(' ')
const WORLD = 16

const rng = (seed) => () => {
  seed |= 0; seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

const PALETTES = {
  white: { top: '#FFFFFF', left: '#E4E7F8', right: '#CFD4EE', win: 'rgba(58,70,245,.17)' },
  brand: { top: '#6B75FF', left: '#3A46F5', right: '#2E39D6', win: 'rgba(255,255,255,.3)' },
  sun: { top: '#FFD27A', left: '#FFB020', right: '#E59500', win: 'rgba(255,255,255,.4)' },
  lav: { top: '#F6F7FF', left: '#DCE0F8', right: '#C5CBEF', win: 'rgba(58,70,245,.2)' },
  mint: { top: '#EAFBF4', left: '#C2ECDD', right: '#A0DDC8', win: 'rgba(11,138,100,.2)' },
  peach: { top: '#FFF4E8', left: '#FBDABD', right: '#F1C39C', win: 'rgba(229,149,0,.25)' },
  pad: { top: '#F7F8FD', left: '#DADEF1', right: '#C8CDE7' },
  lawn: { top: '#D7F5EA', left: '#BFE8D8', right: '#A9DAC7' },
  ink: { top: '#4A5190', left: '#2B315E', right: '#151A3D', win: 'rgba(255,255,255,.18)' },
}

function Windows({ x, y, w, d, h, pal, z0 = 0 }) {
  const out = []
  const rows = Math.floor((h - 0.3) / 0.62)
  const cell = (key, f, u0, u1, v0, v1) => out.push(<polygon key={key} points={pts([f(u0, v0), f(u1, v0), f(u1, v1), f(u0, v1)])} fill={pal.win} />)
  const left = (u, v) => [x + u * w, y + d, v] // face toward +y
  const right = (u, v) => [x + w, y + u * d, v] // face toward +x
  const cols = Math.max(2, Math.round(w / 0.55))
  for (let r = 0; r < rows; r++) {
    const v0 = z0 + 0.32 + r * 0.62, v1 = v0 + 0.32
    for (let c = 0; c < cols; c++) {
      const u0 = (c + 0.2) / cols, u1 = (c + 0.8) / cols
      cell(`l${r}-${c}`, left, u0, u1, v0, v1)
    }
    const colsR = Math.max(2, Math.round(d / 0.55))
    for (let c = 0; c < colsR; c++) {
      const u0 = (c + 0.2) / colsR, u1 = (c + 0.8) / colsR
      cell(`r${r}-${c}`, right, u0, u1, v0, v1)
    }
  }
  return <>{out}</>
}

function Box({ x, y, w, d, h, pal, windows = true, z0 = 0 }) {
  const t = z0 + h
  return (
    <>
      <polygon points={pts([[x, y + d, z0], [x + w, y + d, z0], [x + w, y + d, t], [x, y + d, t]])} fill={pal.left} />
      <polygon points={pts([[x + w, y, z0], [x + w, y + d, z0], [x + w, y + d, t], [x + w, y, t]])} fill={pal.right} />
      {windows && h > 1 && <Windows x={x} y={y} w={w} d={d} h={h} pal={pal} z0={z0} />}
      <polygon points={pts([[x, y, t], [x + w, y, t], [x + w, y + d, t], [x, y + d, t]])} fill={pal.top} />
    </>
  )
}

function Tree({ x, y, s = 1, tone = 0 }) {
  const [px, py] = P(x, y)
  const g = tone ? ['#0B8A64', '#12B886'] : ['#12B886', '#4CD9A8']
  return (
    <g transform={`translate(${px.toFixed(1)},${py.toFixed(1)}) scale(${s})`}>
      <ellipse cx="0" cy="1" rx="11" ry="5" fill="rgba(21,26,61,.16)" />
      <rect x="-1.5" y="-14" width="3" height="14" rx="1.5" fill="#8A6A4F" />
      <circle cx="0" cy="-24" r="12" fill={g[0]} />
      <circle cx="-4" cy="-28" r="6" fill={g[1]} opacity=".8" />
    </g>
  )
}

/* ---------- static city ---------- */
function Lamp({ x, y }) {
  const [px, py] = P(x, y)
  return (
    <g transform={`translate(${px.toFixed(1)},${py.toFixed(1)})`}>
      <ellipse cx="0" cy="1" rx="5" ry="2.4" fill="rgba(21,26,61,.18)" />
      <line x1="0" y1="0" x2="0" y2="-30" stroke="#2B315E" strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="0" cy="-32" r="8" fill="#FFD27A" opacity=".3" />
      <circle cx="0" cy="-32" r="3.4" fill="#FFB020" />
    </g>
  )
}

function Roof({ x, y, w, d, h, r }) {
  const k = r()
  if (h < 1.1) return null
  if (k < 0.34) return <Box x={x + 0.2 + r() * (w - 0.8)} y={y + 0.2 + r() * (d - 0.8)} w={0.42} d={0.42} h={0.22} z0={h} pal={PALETTES.pad} windows={false} />
  if (k < 0.55) return <Box x={x + w * 0.2} y={y + d * 0.2} w={w * 0.6} d={d * 0.6} h={0.55} z0={h} pal={PALETTES.pad} windows={false} />
  return null
}

function buildCity() {
  const items = []
  const shadows = []
  const r = rng(11)
  const pool = ['white', 'white', 'lav', 'lav', 'mint', 'peach', 'peach']
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    const x0 = 1 + i * 5, y0 = 1 + j * 5
    if (i === 1 && j === 1) continue // park
    for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) {
      const x = x0 + a * 2 + 0.15, y = y0 + b * 2 + 0.15
      let h = 0.7 + r() * 1.6
      if ((j === 2 && b === 0) || (i === 2 && j === 1 && a === 0) || (i === 2 && j === 0 && a === 0 && b === 1)) h = Math.min(h, 0.9) // keep the roads the bike uses in view
      let pal = PALETTES[pool[Math.floor(r() * pool.length)]]
      const roll = r()
      if (roll > 0.9) pal = PALETTES.sun
      else if (roll > 0.8) pal = PALETTES.ink
      let extra = null
      if (i === 2 && j === 0 && a === 0 && b === 0) { // the campus building at the destination
        h = 3.2; pal = PALETTES.brand
        extra = <Box x={x + 0.45} y={y + 0.45} w={0.8} d={0.8} h={0.5} z0={3.2} pal={PALETTES.sun} windows={false} />
      } else extra = <Roof x={x} y={y} w={1.7} d={1.7} h={h} r={r} />
      { const sv = h * 0.5, vy = h * 0.28
        shadows.push(<polygon key={`s${i}${j}${a}${b}`} points={pts([[x, y, 0.11], [x + 1.7, y, 0.11], [x + 1.7 + sv, y + vy, 0.11], [x + 1.7 + sv, y + 1.7 + vy, 0.11], [x + sv, y + 1.7 + vy, 0.11], [x, y + 1.7, 0.11]])} fill="rgba(21,26,61,.13)" className="lp-grow" style={{ animationDelay: `${(x + y) * 38}ms` }} />) }
      items.push({ d: x + 0.85 + y + 0.85, key: `b${i}${j}${a}${b}`, node: <g className="lp-grow" style={{ animationDelay: `${(x + y) * 38}ms` }}><Box x={x} y={y} w={1.7} d={1.7} h={h} pal={pal} z0={0.1} />{extra && <g transform={`translate(0,${(-0.1 * Z).toFixed(1)})`}>{extra}</g>}</g> })
    }
  }
  const tr = rng(21)
  const pond = [8.2, 8.5]
  let k = 0
  for (let n = 0; n < 16 && k < 11; n++) {
    const x = 6.6 + (n % 4) * 0.9 + tr() * 0.4, y = 6.9 + Math.floor(n / 4) * 0.95 + tr() * 0.4
    if (Math.hypot(x - pond[0], (y - pond[1]) * 1.1) < 1.15) continue
    items.push({ d: x + y, key: `t${n}`, node: <g className="lp-grow" style={{ animationDelay: `${(x + y) * 38}ms` }}><Tree x={x} y={y} s={0.85 + tr() * 0.35} tone={k % 3 === 0 ? 1 : 0} /></g> })
    k++
  }
  // street lamps at a few corners
  ;[[5.62, 10.62], [10.62, 10.62], [10.62, 5.62], [5.62, 5.62], [0.62, 5.62], [15.38, 10.38], [5.38, 15.38], [10.38, 0.62]].forEach(([x, y], n) => items.push({ d: x + y, key: `l${n}`, node: <g><Lamp x={x} y={y} /></g> }))
  return { items: items.sort((p, q) => p.d - q.d), shadows }
}

/* ---------- routes ---------- */
function smooth(wp, r = 0.85, n = 9) {
  const out = [wp[0]]
  for (let i = 1; i < wp.length - 1; i++) {
    const [a, b, c] = [wp[i - 1], wp[i], wp[i + 1]]
    const l1 = Math.hypot(a[0] - b[0], a[1] - b[1]), l2 = Math.hypot(c[0] - b[0], c[1] - b[1])
    const rr = Math.min(r, l1 / 2, l2 / 2)
    const p1 = [b[0] + ((a[0] - b[0]) / l1) * rr, b[1] + ((a[1] - b[1]) / l1) * rr]
    const p2 = [b[0] + ((c[0] - b[0]) / l2) * rr, b[1] + ((c[1] - b[1]) / l2) * rr]
    for (let k = 0; k <= n; k++) {
      const t = k / n, u = 1 - t
      out.push([u * u * p1[0] + 2 * u * t * b[0] + t * t * p2[0], u * u * p1[1] + 2 * u * t * b[1] + t * t * p2[1]])
    }
  }
  out.push(wp[wp.length - 1])
  const cum = [0]
  for (let i = 1; i < out.length; i++) cum.push(cum[i - 1] + Math.hypot(out[i][0] - out[i - 1][0], out[i][1] - out[i - 1][1]))
  return { p: out, cum, len: cum[cum.length - 1] }
}
function at(path, dist) {
  const d = Math.max(0, Math.min(path.len, dist))
  let i = 1
  while (i < path.cum.length - 1 && path.cum[i] < d) i++
  const seg = path.cum[i] - path.cum[i - 1] || 1
  const t = (d - path.cum[i - 1]) / seg
  const [a, b] = [path.p[i - 1], path.p[i]]
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
}
function upTo(path, dist) {
  const d = Math.max(0, Math.min(path.len, dist))
  const out = []
  for (let i = 0; i < path.p.length && path.cum[i] <= d; i++) out.push(path.p[i])
  out.push(at(path, d))
  return out
}
const toStr = (list) => list.map(([x, y]) => P(x, y).map((n) => n.toFixed(1)).join(',')).join(' ')

const CUSTOMER = [5.5, 7.5]
const WAIT = [5.88, 7.5]
const DEST = [10.5, 3.4]
const LEG1 = smooth([[16, 10.5], [5.5, 10.5], CUSTOMER])
const LEG2 = smooth([CUSTOMER, [5.5, 5.5], [10.5, 5.5], DEST])
const T_A = 4400, T_B = 1700, T_C = 3800, T_D = 2400
const CYCLE = T_A + T_B + T_C + T_D
const ease = (u) => 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, u)))
const easeOut = (u) => 1 - Math.pow(1 - Math.min(1, Math.max(0, u)), 2.2)

function Car({ axis, color }) {
  const l = axis === 'x' ? 0.95 : 0.5, w = axis === 'x' ? 0.5 : 0.95
  return (
    <>
      <ellipse cx="0" cy="3" rx="17" ry="7" fill="rgba(21,26,61,.2)" />
      <Box x={-l / 2} y={-w / 2} w={l} d={w} h={0.3} pal={color} windows={false} />
      <Box x={-l / 2 + (axis === 'x' ? 0.2 : 0.08)} y={-w / 2 + (axis === 'x' ? 0.08 : 0.2)} w={axis === 'x' ? 0.5 : 0.34} d={axis === 'x' ? 0.34 : 0.5} h={0.25} z0={0.3} pal={PALETTES.white} windows={false} />
    </>
  )
}

function Bike() {
  return (
    <g>
      <ellipse cx="0" cy="2" rx="21" ry="5" fill="rgba(21,26,61,.28)" />
      <g data-ref="speed" style={{ opacity: 0 }} stroke="#3A46F5" strokeWidth="2.4" strokeLinecap="round" opacity=".55">
        <line x1="-26" y1="-30" x2="-42" y2="-30" /><line x1="-24" y1="-20" x2="-46" y2="-20" /><line x1="-26" y1="-10" x2="-38" y2="-10" />
      </g>
      <polygon points="18,-19 44,-27 44,-11" fill="#FFD27A" opacity=".28" />
      {[-12, 13].map((cx) => (
        <g key={cx}>
          <circle cx={cx} cy="-7" r="7" fill="#151A3D" />
          <circle cx={cx} cy="-7" r="3.2" fill="#C9CEEA" />
          <g data-ref="spin"><line x1={cx - 3} y1="-7" x2={cx + 3} y2="-7" stroke="#151A3D" strokeWidth="1.4" /><line x1={cx} y1="-10" x2={cx} y2="-4" stroke="#151A3D" strokeWidth="1.4" /></g>
        </g>
      ))}
      <path d="M-19 -13 Q-17 -21 -8 -21 L5 -21 Q9 -21 10 -14 L14 -7 L11 -6 L6 -12 L-14 -12 Z" fill="#3A46F5" />
      <path d="M-8 -21 L8 -21 L8 -24 Q2 -26 -8 -24 Z" fill="#2E39D6" />
      <line x1="10" y1="-14" x2="14" y2="-27" stroke="#151A3D" strokeWidth="2.4" strokeLinecap="round" />
      <line x1="14" y1="-27" x2="18" y2="-27" stroke="#151A3D" strokeWidth="2.4" strokeLinecap="round" />
      <circle cx="16" cy="-19" r="2.6" fill="#FFB020" />
      <g data-ref="pax" style={{ opacity: 0 }}>
        <path d="M-13 -23 Q-14 -31 -11 -35" stroke="#F2545B" strokeWidth="7" strokeLinecap="round" fill="none" />
        <circle cx="-11" cy="-41" r="5.6" fill="#12B886" />
        <rect x="-12" y="-42" width="9" height="3.2" rx="1.6" fill="#fff" opacity=".85" />
      </g>
      <path d="M-2 -23 Q-3 -32 -1 -36" stroke="#151A3D" strokeWidth="7.5" strokeLinecap="round" fill="none" />
      <line x1="-1" y1="-22" x2="8" y2="-14" stroke="#2B315E" strokeWidth="4" strokeLinecap="round" />
      <line x1="0" y1="-32" x2="13" y2="-27" stroke="#151A3D" strokeWidth="3.4" strokeLinecap="round" />
      <circle cx="0" cy="-42" r="6.4" fill="#fff" stroke="#151A3D" strokeWidth="1.2" />
      <path d="M1 -44 L6 -44 L6 -40 L2 -40 Z" fill="#3A46F5" opacity=".75" />
    </g>
  )
}

function Pill({ w, children, tone = 'white', refName, x = 0, y = 0 }) {
  const dark = tone === 'ink'
  return (
    <g data-ref={refName} transform={`translate(${x},${y})`}>
      <rect x={-w / 2} y="-33" width={w} height="28" rx="14" fill={dark ? '#151A3D' : '#fff'} stroke={dark ? 'none' : '#E4E6F2'} />
      <path d="M-6 -5.5 L0 1 L6 -5.5z" fill={dark ? '#151A3D' : '#fff'} />
      <text textAnchor="middle" y="-14.5" fontSize="12.5" fontWeight="700" fill={dark ? '#fff' : '#3A46F5'} fontFamily="'Plus Jakarta Sans', system-ui, sans-serif">{children}</text>
    </g>
  )
}

const Scene = memo(function Scene({ onHud, still }) {
  const root = useRef(null)
  const { items: city, shadows } = useMemo(buildCity, [])
  const roadsV = [0.5, 5.5, 10.5, 15.5]
  const [cx, cy] = P(...CUSTOMER)
  const [wx, wy] = P(...WAIT)
  const [dx, dy] = P(...DEST)

  useEffect(() => {
    const svg = root.current
    if (!svg) return
    const q = (k) => svg.querySelector(`[data-ref="${k}"]`)
    const bike = q('bike'), speed = bike.querySelector('[data-ref="speed"]'), pax = bike.querySelector('[data-ref="pax"]'), spins = [...bike.querySelectorAll('[data-ref="spin"]')]
    const person = q('person'), pLabel = q('plabel'), dLabel = q('dlabel'), dText = dLabel.querySelector('text')
    const done = q('done'), confetti = q('confetti'), bar = document.querySelector('[data-ref="hudbar"]')
    const cars = [
      { el: q('car1'), f: (t) => { const k = (t * 1.7 + 2) % 19; return [k - 1.5, 15.2, k] } },
      { el: q('car2'), f: (t) => { const k = (t * 1.3 + 9) % 19; return [0.82, k - 1.5, k] } },
      { el: q('car3'), f: (t) => { const k = (t * 1.5 + 4) % 19; return [17.5 - k, 5.8, k] } },
    ]
    const statics = [...svg.querySelectorAll('[data-d]')].map((el) => ({ el, d: parseFloat(el.dataset.d) })).sort((a, b) => a.d - b.d)
    const container = statics[0].el.parentNode
    const place = (m, depth) => {
      let idx = statics.findIndex((s) => s.d > depth)
      if (idx === m.idx) return
      m.idx = idx
      container.insertBefore(m.el, idx < 0 ? null : statics[idx].el)
    }
    const bm = { el: bike, idx: -2 }, cm = cars.map((c) => ({ el: c.el, idx: -2 }))
    let hud = ''
    const setHud = (phase, eta) => { const k = phase + ':' + eta; if (k !== hud) { hud = k; onHud({ phase, eta }) } }
    const bikeAt = (x, y, ahead, opacity, bob, dist) => {
      const [sx, sy] = P(x, y)
      const [ax] = P(ahead[0], ahead[1])
      const flip = ax - sx < -0.01 ? -1 : ax - sx > 0.01 ? 1 : (bike._flip || 1)
      bike._flip = flip
      bike.setAttribute('transform', `translate(${sx.toFixed(1)},${(sy - bob).toFixed(1)}) scale(${(flip * 1.6).toFixed(2)},1.6)`)
      bike.style.opacity = opacity
      speed.style.opacity = bob > 0 ? 1 : 0
      spins.forEach((s, i) => s.setAttribute('transform', `rotate(${((dist * 70) % 360).toFixed(0)} ${i ? 13 : -12} -7)`))
      place(bm, x + y + 0.35)
    }
    const frame = (now) => {
      const t = still ? T_A + 200 : (now - (frame.t0 ??= now)) % CYCLE
      let phase, pos, ahead, dist = 0, prog
      if (t < T_A) { phase = 0; const u = t / T_A; dist = ease(u) * LEG1.len; pos = at(LEG1, dist); ahead = at(LEG1, dist + 0.2); setHud(0, Math.max(1, Math.ceil((1 - u) * 3))) }
      else if (t < T_A + T_B) { phase = 1; pos = CUSTOMER; ahead = at(LEG2, 0.2); dist = LEG1.len; setHud(1, 0) }
      else if (t < T_A + T_B + T_C) { phase = 2; const u = (t - T_A - T_B) / T_C; dist = ease(u) * LEG2.len; pos = at(LEG2, dist); ahead = at(LEG2, dist + 0.2); setHud(2, Math.max(1, Math.ceil((1 - u) * 2))) }
      else { phase = 3; pos = DEST; ahead = at(LEG2, LEG2.len - 0.2); dist = LEG2.len; setHud(3, 0) }
      const op = Math.min(1, t / 500, (CYCLE - t) / 350)
      const moving = phase === 0 || phase === 2
      bikeAt(pos[0], pos[1], ahead, Math.max(0, op), moving ? Math.abs(Math.sin(now / 90)) * 1.1 : 0, dist)

      // passenger: waits at the roadside, hops on during the pickup phase, rides, then the trip is done
      const pu = phase === 1 ? (t - T_A) / T_B : phase === 0 ? 0 : 1
      const board = Math.min(1, Math.max(0, (pu - 0.1) / 0.45))
      pax.style.opacity = board >= 1 ? 1 : 0
      const [bx, by] = P(...CUSTOMER)
      const px = wx + (bx - wx) * ease(board), py = wy + (by - wy) * ease(board)
      person.setAttribute('transform', `translate(${px.toFixed(1)},${py.toFixed(1)}) scale(${(1.5 * (1 - board * 0.4)).toFixed(2)})`)
      person.style.opacity = phase === 0 ? Math.max(0, op) : board >= 1 ? 0 : 1
      pLabel.style.opacity = phase === 0 ? 1 : 0
      dText.textContent = phase === 3 ? 'Tiba · Rp8.000' : 'Fakultas Teknik'
      dLabel.setAttribute('transform', `translate(${dx},${dy - 78 - (phase === 3 ? 8 : 0)})`)
      done.style.opacity = phase === 3 ? 1 : 0
      confetti.style.opacity = phase === 3 ? 1 : 0

      // route: faint full line, solid part already travelled
      const trav = phase === 0 ? upTo(LEG1, dist) : phase === 1 ? LEG1.p : phase === 2 ? [...LEG1.p, ...upTo(LEG2, dist)] : [...LEG1.p, ...LEG2.p]
      q('route-done').setAttribute('points', toStr(trav))
      if (bar) bar.style.width = (phase === 0 ? (t / (T_A + T_B + T_C)) : phase === 1 ? (t / (T_A + T_B + T_C)) : phase === 2 ? (t / (T_A + T_B + T_C)) : 1) * 100 + '%'

      cars.forEach((c, i) => {
        const [x, y, k] = c.f(still ? 3 : now / 1000)
        const [sx, sy] = P(x, y)
        c.el.setAttribute('transform', `translate(${sx.toFixed(1)},${sy.toFixed(1)})`)
        c.el.style.opacity = Math.min(1, k / 1.2, (18 - k) / 1.2)
        place(cm[i], x + y + 0.2)
      })
      if (!still) raf = requestAnimationFrame(frame)
    }
    let raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [onHud, still]) // eslint-disable-line react-hooks/exhaustive-deps

  const routeAll = toStr([...LEG1.p, ...LEG2.p])
  return (
    <svg ref={root} viewBox="-500 -48 1000 690" className="h-auto w-full select-none overflow-visible" role="img" aria-label="Animasi driver menjemput customer lalu mengantarnya ke fakultas tujuan">
      <defs><filter id="lp-soft" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="13" /></filter><filter id="lp-soft2" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="30" /></filter></defs>

      <g filter="url(#lp-soft)" aria-hidden="true">
        <polygon points={pts([[0.6, 0.6, -0.55], [WORLD + 0.8, 0.6, -0.55], [WORLD + 0.8, WORLD + 0.8, -0.55], [0.6, WORLD + 0.8, -0.55]]).split(' ').map((q) => { const [x, y] = q.split(',').map(Number); return `${x},${y + 30}` }).join(' ')} fill="rgba(21,26,61,.34)" />
      </g>
      <g filter="url(#lp-soft2)" aria-hidden="true">
        <polygon points={pts([[-1.5, -1.5, -0.55], [WORLD + 2, -1.5, -0.55], [WORLD + 2, WORLD + 2, -0.55], [-1.5, WORLD + 2, -0.55]]).split(' ').map((q) => { const [x, y] = q.split(',').map(Number); return `${x},${y + 44}` }).join(' ')} fill="rgba(21,26,61,.14)" />
      </g>
      {/* slab */}
      <polygon points={pts([[0, WORLD, 0], [WORLD, WORLD, 0], [WORLD, WORLD, -0.55], [0, WORLD, -0.55]])} fill="#8E95C0" />
      <polygon points={pts([[WORLD, 0, 0], [WORLD, WORLD, 0], [WORLD, WORLD, -0.55], [WORLD, 0, -0.55]])} fill="#6F77A6" />
      <polygon points={pts([[0, 0, 0], [WORLD, 0, 0], [WORLD, WORLD, 0], [0, WORLD, 0]])} fill="#F3F4FC" />
      {/* roads */}
      {roadsV.map((c) => <polygon key={'v' + c} points={pts([[c - 0.5, 0, 0], [c + 0.5, 0, 0], [c + 0.5, WORLD, 0], [c - 0.5, WORLD, 0]])} fill="#B4BBDD" />)}
      {roadsV.map((c) => <polygon key={'h' + c} points={pts([[0, c - 0.5, 0], [WORLD, c - 0.5, 0], [WORLD, c + 0.5, 0], [0, c + 0.5, 0]])} fill="#B4BBDD" />)}
      {roadsV.map((c) => <polyline key={'lv' + c} points={pts([[c, 0.2, 0], [c, WORLD - 0.2, 0]])} stroke="#fff" strokeWidth="2" strokeDasharray="9 9" fill="none" opacity=".75" />)}
      {roadsV.map((c) => <polyline key={'lh' + c} points={pts([[0.2, c, 0], [WORLD - 0.2, c, 0]])} stroke="#fff" strokeWidth="2" strokeDasharray="9 9" fill="none" opacity=".75" />)}

      {/* blocks: raised pads, the middle one is a park with a pond */}
      {[0, 1, 2].flatMap((i) => [0, 1, 2].map((j) => (
        <g key={`pad${i}${j}`}><Box x={1 + i * 5} y={1 + j * 5} w={4} d={4} h={0.1} pal={i === 1 && j === 1 ? PALETTES.lawn : PALETTES.pad} windows={false} /></g>
      )))}
      {shadows}
      {(() => { const [px, py] = P(8.2, 8.5); return <g transform={`translate(${px.toFixed(1)},${(py - 3).toFixed(1)})`}><ellipse rx="44" ry="25" fill="#A9D2FF" /><ellipse rx="36" ry="19" fill="#8CC0FF" /><ellipse className="lp-shimmer" cx="-8" cy="-4" rx="14" ry="4" fill="#fff" opacity=".5" /></g> })()}

      {/* route */}
      <polyline points={routeAll} fill="none" stroke="#3A46F5" strokeOpacity=".22" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" />
      <polyline points={routeAll} fill="none" stroke="#fff" strokeOpacity=".7" strokeWidth="2" strokeDasharray="2 9" strokeLinecap="round" />
      <polyline data-ref="route-done" points="" fill="none" stroke="#3A46F5" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />

      {/* ground markers */}
      <g transform={`translate(${cx},${cy})`}><ellipse className="lp-ring" rx="34" ry="19" fill="#3A46F5" opacity=".0" /><ellipse className="lp-ring" style={{ animationDelay: '-1s' }} rx="34" ry="19" fill="#3A46F5" /><ellipse rx="12" ry="7" fill="#3A46F5" opacity=".3" /></g>
      <g transform={`translate(${dx},${dy})`}><ellipse className="lp-ring" rx="34" ry="19" fill="#FFB020" /><ellipse rx="13" ry="7.5" fill="#FFB020" opacity=".55" /></g>

      {/* clouds */}
      <g opacity=".9" aria-hidden="true">
        <g className="lp-cloud"><g fill="#fff"><ellipse cx="-330" cy="-18" rx="46" ry="13" /><ellipse cx="-306" cy="-28" rx="26" ry="14" /><ellipse cx="-350" cy="-26" rx="20" ry="11" /></g></g>
        <g className="lp-cloud" style={{ animationDelay: '-7s', animationDuration: '22s' }}><g fill="#fff"><ellipse cx="300" cy="10" rx="40" ry="11" /><ellipse cx="318" cy="2" rx="22" ry="12" /><ellipse cx="282" cy="4" rx="17" ry="9" /></g></g>
      </g>

      {/* depth-sorted world */}
      <g>
        {city.map((it) => <g key={it.key} data-d={it.d}>{it.node}</g>)}
        <g data-ref="car1"><Car axis="x" color={PALETTES.sun} /></g>
        <g data-ref="car2"><Car axis="y" color={{ top: '#FF8A8F', left: '#F2545B', right: '#C23038' }} /></g>
        <g data-ref="car3"><Car axis="x" color={{ top: '#5BE0B3', left: '#12B886', right: '#0B8A64' }} /></g>
        <g data-ref="bike"><Bike /></g>
      </g>

      {/* pins always sit on top */}
      <g data-ref="person" transform={`translate(${wx},${wy})`}>
        <ellipse cx="0" cy="1" rx="8" ry="3.4" fill="rgba(21,26,61,.25)" />
        <path d="M0 -4 Q-1 -14 0 -20" stroke="#F2545B" strokeWidth="8" strokeLinecap="round" fill="none" />
        <circle cx="0" cy="-26" r="5.4" fill="#FFD9B8" />
        <path d="M-5.5 -27 Q-4 -33 0 -32 Q5 -33 5.5 -27 Q2 -29 -5.5 -27z" fill="#151A3D" />
        <line className="lp-wave" x1="3" y1="-17" x2="10" y2="-27" stroke="#F2545B" strokeWidth="3.2" strokeLinecap="round" />
      </g>
      <g data-ref="plabel" style={{ transition: 'opacity .3s' }}><Pill w={100} x={cx - 16} y={cy - 40}>Kamu di sini</Pill></g>
      <g data-ref="dlabel" transform={`translate(${dx},${dy - 78})`}><Pill w={134} tone="ink">Fakultas Teknik</Pill></g>
      <g data-ref="confetti" style={{ opacity: 0 }} transform={`translate(${dx},${dy - 20})`}>
        {Array.from({ length: 12 }).map((_, n) => <rect key={n} className="lp-conf" x="-3" y="-3" width="6" height="6" rx="1.5" fill={['#FFB020', '#3A46F5', '#12B886', '#F2545B'][n % 4]} style={{ '--a': `${n * 30}deg`, animationDelay: `${(n % 4) * 60}ms` }} />)}
      </g>
      <g data-ref="done" style={{ opacity: 0, transition: 'opacity .3s' }} transform={`translate(${dx + 82},${dy - 94})`}>
        <circle r="13" fill="#12B886" /><path d="M-5.5 0.5 l4 4 l7.5 -8.5" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      </g>
    </svg>
  )
})

const HUD = [
  { icon: 'bike', t: 'Dewi menuju titik jemput', s: 'Honda Beat · L 1234 CC' },
  { icon: 'user', t: 'Penumpang naik', s: 'Helm terpasang, siap jalan' },
  { icon: 'flag', t: 'Menuju Fakultas Teknik', s: 'Mengikuti rute tercepat' },
  { icon: 'check', t: 'Sampai di tujuan', s: 'Tunai atau QRIS' },
]

export default function HeroScene({ hud: showHud = true }) {
  const [hud, setHud] = useState({ phase: 0, eta: 3 })
  const still = useMemo(() => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches, [])
  const h = HUD[hud.phase]
  return (
    <div className="relative">
      <Scene onHud={setHud} still={still} />
      {showHud && <div className="mt-1 px-3 sm:absolute sm:bottom-3 sm:left-2 sm:mt-0 sm:w-[300px] sm:px-0">
        <div className="rounded-3xl bg-white/95 p-4 shadow-lift ring-1 ring-line backdrop-blur" aria-live="polite">
          <div className="flex items-center gap-3">
            <span className={'grid h-11 w-11 shrink-0 place-items-center rounded-2xl transition-colors duration-300 ' + (hud.phase === 3 ? 'bg-mint-100 text-mint-700' : 'bg-brand-50 text-brand')}><Icon name={h.icon} /></span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold">{h.t}</p>
              <p className="truncate text-xs text-mute">{h.s}</p>
            </div>
            <div className="text-right">
              {hud.phase === 3 ? <p className="font-display text-base font-extrabold leading-none">Rp8.000</p>
                : hud.phase === 1 ? <p className="font-display text-base font-extrabold leading-none">Naik</p>
                  : <><p className="font-display text-xl font-extrabold leading-none">{hud.eta}</p><p className="text-xs text-mute">menit</p></>}
            </div>
          </div>
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-paper"><div data-ref="hudbar" className="h-full w-0 rounded-full bg-brand" /></div>
        </div>
      </div>}
    </div>
  )
}