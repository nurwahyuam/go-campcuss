// Mirrors the server's fare formula (backend/internal/geo). The server recalculates
// the fare on every order, so this is only used to preview prices.
export const roundUp500 = (v) => Math.ceil(v / 500) * 500
export const fareOf = (service, distKm) => Math.max(service.min, roundUp500(service.base + service.per_km * distKm))
