import { useState } from 'react'
import Icon from './Icon'

const BASE = import.meta.env.VITE_API_URL || ''

/** URL of a campus place photo. `v` busts the browser cache right after the admin replaces it. */
export const locImageUrl = (id, v = '') => `${BASE}/api/locations/${id}/image${v ? `?v=${v}` : ''}`

/** The photo of a campus place, or a tinted pin when it has none (or fails to load). Size it with className. */
export default function LocationPhoto({ loc, v = '', className = '', iconSize = 22 }) {
  const [bad, setBad] = useState(false)
  if (loc.has_image && !bad) {
    return <img src={locImageUrl(loc.id, v)} alt={`Foto ${loc.name}`} loading="lazy" decoding="async" onError={() => setBad(true)} className={'bg-paper object-cover ' + className} />
  }
  return <span className={'grid place-items-center bg-gradient-to-br from-brand-50 to-sun-100 text-brand ' + className} aria-hidden="true"><Icon name="pin" size={iconSize} /></span>
}
