import { haversine } from '../services/geo'

/** Ignore GPS jitter: a new point must be at least this far (km) from the previous one. Matches the server (5 m). */
export const MIN_STEP_KM = 0.005

/** Returns `list` with [lat, lng] appended, or the same array when the point is too close to the last one. */
export function addPoint(list, lat, lng) {
  const last = list[list.length - 1]
  if (last && haversine({ lat: last[0], lng: last[1] }, { lat, lng }) < MIN_STEP_KM) return list
  return [...list, [lat, lng]]
}
