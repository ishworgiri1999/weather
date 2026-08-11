// Weather data, straight from the browser. Open-Meteo (forecast + geocoding) and
// Nominatim (reverse geocoding) are keyless and CORS-open, so there is no server
// in the loop — this file is the whole former backend.

const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast'
const GEOCODE_URL = 'https://geocoding-api.open-meteo.com/v1/search'
const REVERSE_URL = 'https://nominatim.openstreetmap.org/reverse'

const CURRENT_FIELDS = [
  'temperature_2m', 'relative_humidity_2m', 'apparent_temperature', 'is_day', 'precipitation',
  'rain', 'showers', 'snowfall', 'weather_code', 'cloud_cover', 'surface_pressure',
  'wind_speed_10m', 'wind_direction_10m', 'wind_gusts_10m',
].join(',')

const HOURLY_FIELDS = [
  'temperature_2m', 'relative_humidity_2m', 'apparent_temperature', 'precipitation_probability',
  'precipitation', 'snowfall', 'weather_code', 'cloud_cover', 'visibility', 'wind_speed_10m',
  'wind_gusts_10m', 'wind_direction_10m', 'is_day',
].join(',')

const DAILY_FIELDS = 'sunrise,sunset,temperature_2m_max,temperature_2m_min,uv_index_max'

// — Single-flight TTL cache, so a spinning globe doesn't hammer upstream. The promise
// itself is cached: concurrent callers share one request, and failures don't stick.
const cache = new Map()

function cached(key, ttl, produce) {
  const hit = cache.get(key)
  if (hit && performance.now() - hit.at < ttl) return hit.value
  const value = produce()
  cache.set(key, { at: performance.now(), value })
  value.catch(() => {
    if (cache.get(key)?.value === value) cache.delete(key)
  })
  if (cache.size > 128) {
    for (const k of [...cache.keys()].slice(0, 32)) cache.delete(k)
  }
  return value
}

const aborted = () => new DOMException('Aborted', 'AbortError')

/** Let a caller walk away from a cached request without cancelling it for everyone else. */
function withSignal(promise, signal) {
  if (!signal) return promise
  if (signal.aborted) return Promise.reject(aborted())
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(aborted())
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort))
  })
}

async function fetchJson(url, params, timeout = 12000) {
  const qs = new URLSearchParams(params).toString()
  const res = await fetch(`${url}?${qs}`, { signal: AbortSignal.timeout(timeout) })
  if (!res.ok) throw new Error(`${new URL(url).hostname} responded ${res.status}`)
  return res.json()
}

const series = (block, key) => block?.[key] ?? []

function snapshotAt(hourly, i) {
  const at = (key, fallback = null) => {
    const values = series(hourly, key)
    return i < values.length && values[i] != null ? values[i] : fallback
  }
  const temperature = at('temperature_2m', 0)
  return {
    time: at('time'),
    temperature,
    apparent: at('apparent_temperature', temperature),
    humidity: at('relative_humidity_2m', 0),
    precip_probability: at('precipitation_probability', 0),
    precipitation: at('precipitation', 0),
    snowfall: at('snowfall', 0),
    weather_code: at('weather_code', 0),
    cloud_cover: at('cloud_cover', 0),
    visibility: at('visibility', 24000),
    wind_speed: at('wind_speed_10m', 0),
    wind_gusts: at('wind_gusts_10m', 0),
    wind_direction: at('wind_direction_10m', 0),
    is_day: at('is_day', 1),
  }
}

const coordName = (lat, lon) =>
  `${Math.abs(lat).toFixed(2)}°${lat >= 0 ? 'N' : 'S'} ${Math.abs(lon).toFixed(2)}°${lon >= 0 ? 'E' : 'W'}`

const NAME_KEYS = ['city', 'town', 'village', 'municipality', 'suburb', 'county', 'state']

/** Keyless reverse geocoding. Falls back to coordinates — most of the globe is ocean,
 *  where there is no place to name (and Nominatim may throttle a browser). */
async function reverseGeocode(lat, lon) {
  try {
    const data = await fetchJson(
      REVERSE_URL,
      { format: 'jsonv2', lat, lon, zoom: 10, 'accept-language': 'en' },
      7000,
    )
    const addr = data.address || {}
    const name = NAME_KEYS.map((k) => addr[k]).find(Boolean) || addr.country || coordName(lat, lon)
    return { name, region: addr.state ?? null, country: addr.country ?? null }
  } catch {
    return { name: coordName(lat, lon), region: null, country: null }
  }
}

export function searchPlaces(q, signal) {
  const query = q.trim()
  const produce = async () => {
    const data = await fetchJson(GEOCODE_URL, { name: query, count: 6, language: 'en', format: 'json' })
    return {
      results: (data.results || []).map((r) => ({
        name: r.name,
        country: r.country ?? null,
        region: r.admin1 ?? null,
        lat: r.latitude,
        lon: r.longitude,
      })),
    }
  }
  return withSignal(cached(`search:${query.toLowerCase()}`, 3600_000, produce), signal)
}

export function getWeather(lat, lon, signal, hours = 24) {
  const key = `weather:${lat.toFixed(2)}:${lon.toFixed(2)}:${hours}`

  const produce = async () => {
    const [forecast, place] = await Promise.all([
      fetchJson(FORECAST_URL, {
        latitude: lat,
        longitude: lon,
        current: CURRENT_FIELDS,
        hourly: HOURLY_FIELDS,
        daily: DAILY_FIELDS,
        timezone: 'auto',
        forecast_days: 3,
        wind_speed_unit: 'kmh',
      }),
      reverseGeocode(lat, lon),
    ])

    const hourly = forecast.hourly || {}
    const daily = forecast.daily || {}
    const cur = forecast.current || {}
    const times = series(hourly, 'time')

    // Align the timeline to the hour containing `current.time` (both are local, naive ISO).
    const nowHour = (cur.time || '').slice(0, 13)
    const found = times.findIndex((t) => t.slice(0, 13) === nowHour)
    const start = Math.min(found < 0 ? 0 : found, Math.max(0, times.length - hours))

    return {
      location: {
        lat: forecast.latitude ?? lat,
        lon: forecast.longitude ?? lon,
        elevation: forecast.elevation ?? null,
        timezone: forecast.timezone ?? null,
        utc_offset: forecast.utc_offset_seconds ?? 0,
        ...place,
      },
      current: {
        time: cur.time ?? null,
        temperature: cur.temperature_2m ?? 0,
        apparent: cur.apparent_temperature ?? 0,
        humidity: cur.relative_humidity_2m ?? 0,
        precipitation: cur.precipitation ?? 0,
        snowfall: cur.snowfall ?? 0,
        weather_code: cur.weather_code ?? 0,
        cloud_cover: cur.cloud_cover ?? 0,
        pressure: cur.surface_pressure ?? null,
        wind_speed: cur.wind_speed_10m ?? 0,
        wind_gusts: cur.wind_gusts_10m ?? 0,
        wind_direction: cur.wind_direction_10m ?? 0,
        is_day: cur.is_day ?? 1,
        visibility: series(hourly, 'visibility')[start] ?? 24000,
        precip_probability: series(hourly, 'precipitation_probability')[start] ?? 0,
      },
      hourly: Array.from({ length: Math.min(hours, Math.max(0, times.length - start)) }, (_, k) =>
        snapshotAt(hourly, start + k),
      ),
      daily: {
        sunrise: series(daily, 'sunrise').slice(0, 3),
        sunset: series(daily, 'sunset').slice(0, 3),
        temp_max: series(daily, 'temperature_2m_max').slice(0, 3),
        temp_min: series(daily, 'temperature_2m_min').slice(0, 3),
        uv_index_max: series(daily, 'uv_index_max').slice(0, 3),
      },
    }
  }

  return withSignal(cached(key, 600_000, produce), signal)
}
