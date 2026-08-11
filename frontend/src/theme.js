// Turns one hour of weather into an atmosphere: a palette, a sun, and shader drives.

export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v))
export const mix = (a, b, t) => a + (b - a) * t
export const smoothstep = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0 || 1e-6))
  return t * t * (3 - 2 * t)
}

const hex = (h) => [
  parseInt(h.slice(1, 3), 16) / 255,
  parseInt(h.slice(3, 5), 16) / 255,
  parseInt(h.slice(5, 7), 16) / 255,
]
const mixRgb = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)]
const luma = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
export const rgb255 = (c) => c.map((v) => Math.round(clamp(v) * 255)).join(' ')
export const css = (c, a = 1) =>
  `rgba(${c.map((v) => Math.round(clamp(v) * 255)).join(',')},${a})`

const PALETTE = {
  dayClear: { top: '#1657bd', mid: '#5aa6e6', low: '#d3e9ff', accent: '#ffd79a' },
  dayGrey: { top: '#525f6e', mid: '#8794a3', low: '#c2cbd5', accent: '#e3ebf3' },
  dawn: { top: '#2c2a60', mid: '#b1698c', low: '#ffc59c', accent: '#ffb37c' },
  dusk: { top: '#221846', mid: '#a2478c', low: '#ff9d6a', accent: '#ff8a5c' },
  nightClear: { top: '#03050d', mid: '#0a1230', low: '#1b2b55', accent: '#a3c6ff' },
  nightGrey: { top: '#050510', mid: '#151238', low: '#282050', accent: '#a99cff' },
}

const TINT = {
  clear: null,
  cloudy: { c: '#6d7b8b', w: 0.4 },
  fog: { c: '#9aa4ae', w: 0.6 },
  drizzle: { c: '#4a6480', w: 0.42 },
  rain: { c: '#37546f', w: 0.52 },
  snow: { c: '#cfdae8', w: 0.44 },
  thunder: { c: '#1f1747', w: 0.62 },
}

const CODES = {
  0: ['Clear sky', 'clear'],
  1: ['Mainly clear', 'clear'],
  2: ['Partly cloudy', 'cloudy'],
  3: ['Overcast', 'cloudy'],
  45: ['Fog', 'fog'],
  48: ['Freezing fog', 'fog'],
  51: ['Light drizzle', 'drizzle'],
  53: ['Drizzle', 'drizzle'],
  55: ['Dense drizzle', 'drizzle'],
  56: ['Freezing drizzle', 'drizzle'],
  57: ['Freezing drizzle', 'drizzle'],
  61: ['Light rain', 'rain'],
  63: ['Rain', 'rain'],
  65: ['Heavy rain', 'rain'],
  66: ['Freezing rain', 'rain'],
  67: ['Freezing rain', 'rain'],
  71: ['Light snow', 'snow'],
  73: ['Snow', 'snow'],
  75: ['Heavy snow', 'snow'],
  77: ['Snow grains', 'snow'],
  80: ['Light showers', 'rain'],
  81: ['Showers', 'rain'],
  82: ['Violent showers', 'rain'],
  85: ['Snow showers', 'snow'],
  86: ['Heavy snow showers', 'snow'],
  95: ['Thunderstorm', 'thunder'],
  96: ['Thunderstorm, hail', 'thunder'],
  99: ['Thunderstorm, heavy hail', 'thunder'],
}

export const describe = (code) => (CODES[code] || ['Unsettled', 'cloudy'])[0]
export const family = (code) => (CODES[code] || ['Unsettled', 'cloudy'])[1]

const minutesOfDay = (iso) => {
  if (!iso) return 12 * 60
  const [h, m] = iso.slice(11, 16).split(':').map(Number)
  return h * 60 + (m || 0)
}

/** Solar elevation proxy in [-1, 1] plus a day-progress fraction, from sunrise/sunset. */
function sun(iso, daily) {
  const date = (iso || '').slice(0, 10)
  const dates = daily?.sunrise || []
  let i = dates.findIndex((d) => d.slice(0, 10) === date)
  if (i < 0) i = 0
  const sr = minutesOfDay(daily?.sunrise?.[i])
  const ss = minutesOfDay(daily?.sunset?.[i])
  const t = minutesOfDay(iso)

  if (t >= sr && t <= ss) {
    const u = (t - sr) / Math.max(1, ss - sr)
    return { elev: Math.sin(Math.PI * u), u, rising: u < 0.5 }
  }
  const nightLen = 1440 - (ss - sr)
  const into = t > ss ? t - ss : t + (1440 - ss)
  const u = into / Math.max(1, nightLen)
  return { elev: -Math.sin(Math.PI * u), u, rising: u > 0.5 }
}

export function atmosphere(snap, daily) {
  if (!snap) return null
  const fam = family(snap.weather_code)
  const { elev, u, rising } = sun(snap.time, daily)
  const isDay = elev > 0

  const cloud = clamp((snap.cloud_cover ?? 0) / 100)
  const overcast = smoothstep(0.35, 0.95, cloud)
  const precip = clamp((snap.precipitation ?? 0) / 4)
  const snowfall = clamp((snap.snowfall ?? 0) / 2)
  const wind = clamp((snap.wind_speed ?? 0) / 55)
  // Visible wind streaks are reserved for genuinely major wind: nothing shows below
  // 50 km/h, and only a gale fills the frame. `wind` still drifts cloud and slants rain.
  const gale = smoothstep(50, 85, snap.wind_speed ?? 0)
  const vis = clamp((snap.visibility ?? 24000) / 24000)

  const wet = fam === 'rain' || fam === 'drizzle' || fam === 'thunder'
  const rain = wet ? clamp(0.28 + precip * 0.9 + (fam === 'thunder' ? 0.2 : 0)) : precip * 0.5
  const snow = fam === 'snow' ? clamp(0.3 + snowfall * 0.9) : snowfall * 0.5
  const fog = clamp(Math.max(fam === 'fog' ? 0.75 : 0, (1 - vis) * 0.85))

  // Phase blend: deep night → horizon twilight → full day.
  const k = clamp((elev + 0.16) / 0.34)
  const twilight = clamp(1 - Math.abs(2 * k - 1)) ** 1.4

  const grey = Math.max(overcast, fog, rain * 0.8)
  const dayBase = mixPal(PALETTE.dayClear, PALETTE.dayGrey, grey)
  const nightBase = mixPal(PALETTE.nightClear, PALETTE.nightGrey, Math.max(grey, fam === 'thunder' ? 0.7 : 0))
  let pal = mixPal(dayBase, nightBase, 1 - k)
  pal = mixPal(pal, rising ? PALETTE.dawn : PALETTE.dusk, twilight * 0.82 * (1 - grey * 0.45))

  const tint = TINT[fam]
  if (tint) {
    const c = hex(tint.c)
    const w = tint.w * (fam === 'cloudy' ? cloud : 1) * (0.55 + 0.45 * k)
    pal = { top: mixRgb(pal.top, c, w), mid: mixRgb(pal.mid, c, w * 0.85), low: mixRgb(pal.low, c, w * 0.7), accent: pal.accent }
  }

  const sunI = clamp(smoothstep(-0.04, 0.42, elev) * (1 - grey * 0.82) * (fam === 'clear' ? 1 : 0.72))
  const moonI = clamp(smoothstep(0.06, -0.4, elev) * (1 - grey * 0.7)) * 0.75
  // Sun/moon tracks a shallow arc across the sky.
  const sunX = 0.5 + 0.4 * (2 * u - 1) * (isDay ? 1 : -1)
  const sunY = isDay ? mix(0.52, 0.92, Math.abs(elev)) : mix(0.55, 0.9, Math.abs(elev))

  const bright = luma(mixRgb(pal.mid, pal.low, 0.5))
  const light = bright > 0.55
  const ink = light ? [0.05, 0.06, 0.09] : [0.98, 0.98, 0.99]

  return {
    family: fam,
    label: describe(snap.weather_code),
    palette: pal,
    elev,
    night: 1 - k,
    twilight,
    ui: {
      ink: rgb255(ink),
      inkDim: rgb255(mixRgb(ink, light ? [0.45, 0.47, 0.52] : [0.72, 0.76, 0.86], 0.75)),
      glass: light ? '16 20 28' : '255 255 255',
      glassAlpha: light ? 0.06 : 0.075,
      strokeAlpha: light ? 0.1 : 0.16,
      accent: rgb255(pal.accent),
      fog,
    },
    shader: {
      rain,
      snow,
      fog,
      cloud,
      wind,
      streak: gale,
      night: 1 - k,
      twilight,
      sunI,
      moonI,
      sunX,
      sunY,
      thunder: fam === 'thunder' ? 1 : 0,
      windDir: ((snap.wind_direction ?? 180) / 180) * Math.PI,
    },
    audio: {
      rain,
      wind,
      thunder: fam === 'thunder' ? 1 : 0,
      night: 1 - k,
      cloud,
      snow,
      clear: fam === 'clear' ? 1 : 0,
      temp: snap.temperature ?? 15,
    },
  }
}

function mixPal(a, b, t) {
  const g = (v) => (typeof v === 'string' ? hex(v) : v)
  return {
    top: mixRgb(g(a.top), g(b.top), t),
    mid: mixRgb(g(a.mid), g(b.mid), t),
    low: mixRgb(g(a.low), g(b.low), t),
    accent: mixRgb(g(a.accent), g(b.accent), t),
  }
}
