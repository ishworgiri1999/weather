// Formatting helpers. Data fetching lives in weather.js.

/** "2026-08-11T14:00" → "14:00" (local to the observed place, so no Date parsing). */
export const hhmm = (iso) => (iso || '').slice(11, 16)

export const hourLabel = (iso) => {
  const h = Number((iso || '').slice(11, 13))
  if (Number.isNaN(h)) return ''
  const ampm = h < 12 ? 'am' : 'pm'
  return `${h % 12 || 12}${ampm}`
}

export const dayLabel = (iso) => {
  const d = new Date(`${(iso || '').slice(0, 10)}T12:00:00`)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
}

export const toF = (c) => (c * 9) / 5 + 32
