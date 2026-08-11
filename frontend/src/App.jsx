import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import WeatherCanvas from './WeatherCanvas.jsx'
import Cursor from './Cursor.jsx'
import TimeSlider from './TimeSlider.jsx'
import Soundscape from './Soundscape.js'
import { atmosphere } from './theme.js'
import { dayLabel, hhmm, hourLabel, toF } from './api.js'
import { getWeather, searchPlaces } from './weather.js'

// three.js only loads when the globe is first opened.
const Globe = lazy(() => import('./Globe.jsx'))

const FALLBACK = { lat: 27.7172, lon: 85.324 }

/** Giant type that leans with the wind and bends away from the pointer. */
function Kinetic({ text, wind = 0, className = '' }) {
  const box = useRef(null)
  const st = useRef({ x: -1, hover: 0, target: 0 })
  const chars = [...String(text)]

  useEffect(() => {
    let raf = 0
    let t = 0
    let last = performance.now()
    const INTERVAL = 1000 / 30 // half the transform churn; the sway reads the same
    const frame = (now) => {
      raf = requestAnimationFrame(frame)
      if (now - last + 1 < INTERVAL) return
      // Real elapsed time, so a 120 Hz display no longer swayed at double speed.
      t += Math.min((now - last) / 1000, 0.1)
      last = now
      const nodes = box.current?.children
      if (!nodes) return
      const s = st.current
      s.hover += (s.target - s.hover) * 0.19
      for (let i = 0; i < nodes.length; i++) {
        const sway = Math.sin(t * (1 + wind * 2.4) + i * 0.85)
        let dy = sway * (1.2 + wind * 10)
        let skew = sway * (0.8 + wind * 7)
        let sx = 1
        if (s.hover > 0.01 && s.x >= 0) {
          const d = (i + 0.5) / nodes.length - s.x
          const g = Math.exp(-d * d * 18) * s.hover
          dy -= g * 18
          skew -= g * 14
          sx += g * 0.1
        }
        nodes[i].style.transform =
          `translateY(${dy.toFixed(2)}px) skewX(${skew.toFixed(2)}deg) scaleX(${sx.toFixed(3)})`
      }
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [wind])

  return (
    <span
      ref={box}
      className={`inline-flex ${className}`}
      onPointerMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect()
        st.current.x = (e.clientX - r.left) / r.width
        st.current.target = 1
      }}
      onPointerLeave={() => (st.current.target = 0)}
    >
      {/* No will-change here: promoting each glyph to its own layer made the display
          type resample on sub-pixel sway offsets, which read as permanently soft. */}
      {chars.map((c, i) => (
        <span key={i} className="inline-block">
          {c === ' ' ? ' ' : c}
        </span>
      ))}
    </span>
  )
}

function Metric({ label, value, unit, children }) {
  return (
    <div className="glass rounded-2xl px-4 py-3">
      <div className="text-[9px] font-medium uppercase tracking-[0.2em] opacity-55">{label}</div>
      <div className="mt-1 flex items-baseline gap-1.5">
        <span className="font-display text-2xl leading-none tabular-nums">{value}</span>
        {unit && <span className="text-[11px] opacity-60">{unit}</span>}
        {children}
      </div>
    </div>
  )
}

function Search({ onPick }) {
  const [q, setQ] = useState('')
  const [res, setRes] = useState([])

  useEffect(() => {
    if (q.trim().length < 2) return setRes([])
    const ac = new AbortController()
    const id = setTimeout(() => {
      searchPlaces(q.trim(), ac.signal)
        .then((d) => setRes(d.results || []))
        .catch(() => {})
    }, 320)
    return () => {
      clearTimeout(id)
      ac.abort()
    }
  }, [q])

  return (
    <div className="relative">
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search a place"
        className="glass w-40 rounded-full px-4 py-2 text-xs outline-none transition-[width] focus:w-56 sm:w-48 sm:focus:w-64"
      />
      {res.length > 0 && (
        <ul className="glass absolute right-0 top-11 z-20 w-64 overflow-hidden rounded-2xl p-1.5">
          {res.map((r) => (
            <li key={`${r.lat},${r.lon}`}>
              <button
                onClick={() => {
                  onPick(r.lat, r.lon)
                  setQ('')
                  setRes([])
                }}
                className="w-full rounded-xl px-3 py-2 text-left text-xs transition hover:bg-white/10"
              >
                <span>{r.name}</span>
                <span className="opacity-50">
                  {[r.region, r.country].filter(Boolean).length ? ` · ${[r.region, r.country].filter(Boolean).join(', ')}` : ''}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

const Pill = ({ active, children, ...rest }) => (
  <button
    {...rest}
    className={`glass rounded-full px-4 py-2 text-[10px] uppercase tracking-[0.18em] transition ${
      active ? 'opacity-100' : 'opacity-65 hover:opacity-95'
    }`}
  >
    {children}
  </button>
)

export default function App() {
  const [coords, setCoords] = useState(null)
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [hour, setHour] = useState(0)
  const [unit, setUnit] = useState('C')
  const [globeOpen, setGlobeOpen] = useState(false)
  const [sound, setSound] = useState(false)
  const mouseRef = useRef({ x: 0.5, y: 0.5, speed: 0 })
  const audio = useRef(null)

  // Pointer energy drives the cursor, the liquid lens, and nothing else.
  useEffect(() => {
    let last = { x: 0.5, y: 0.5, t: performance.now() }
    const onMove = (e) => {
      const x = e.clientX / window.innerWidth
      const y = e.clientY / window.innerHeight
      const now = performance.now()
      const v = Math.hypot(x - last.x, y - last.y) / Math.max(0.016, (now - last.t) / 1000)
      mouseRef.current = { x, y, speed: Math.min(1.4, v * 0.5) }
      last = { x, y, t: now }
    }
    const decay = setInterval(() => (mouseRef.current.speed *= 0.65), 90)
    window.addEventListener('pointermove', onMove)
    return () => {
      window.removeEventListener('pointermove', onMove)
      clearInterval(decay)
    }
  }, [])

  useEffect(() => {
    // ?lat=&lon= wins, so any sky is a shareable link.
    const q = new URLSearchParams(window.location.search)
    const lat = Number(q.get('lat'))
    const lon = Number(q.get('lon'))
    if (q.has('lat') && q.has('lon') && Number.isFinite(lat) && Number.isFinite(lon)) {
      return setCoords({ lat, lon })
    }
    if (!navigator.geolocation) return setCoords(FALLBACK)
    const timer = setTimeout(() => setCoords((c) => c ?? FALLBACK), 6000)
    navigator.geolocation.getCurrentPosition(
      (p) => {
        clearTimeout(timer)
        setCoords({ lat: p.coords.latitude, lon: p.coords.longitude })
      },
      () => {
        clearTimeout(timer)
        setCoords((c) => c ?? FALLBACK)
      },
      { timeout: 5500, maximumAge: 600000 },
    )
    return () => clearTimeout(timer)
  }, [])

  useEffect(() => {
    if (!coords) return
    const ac = new AbortController()
    const load = () =>
      getWeather(coords.lat, coords.lon, ac.signal)
        .then((d) => {
          setData(d)
          setError(null)
        })
        .catch((e) => e.name !== 'AbortError' && setError(e.message))
    load()
    const id = setInterval(load, 600000)
    return () => {
      ac.abort()
      clearInterval(id)
    }
  }, [coords])

  const snap = data ? (hour === 0 ? data.current : data.hourly[hour] ?? data.current) : null
  const atmos = useMemo(() => atmosphere(snap, data?.daily), [snap, data?.daily])

  // Repaint the entire UI palette from the sky.
  useEffect(() => {
    if (!atmos) return
    const s = document.documentElement.style
    s.setProperty('--ink', atmos.ui.ink)
    s.setProperty('--ink-dim', atmos.ui.inkDim)
    s.setProperty('--glass', atmos.ui.glass)
    s.setProperty('--glass-alpha', String(atmos.ui.glassAlpha))
    s.setProperty('--stroke-alpha', String(atmos.ui.strokeAlpha))
    s.setProperty('--accent', atmos.ui.accent)
    s.setProperty('--ui-fog', String(atmos.ui.fog))
  }, [atmos])

  useEffect(() => {
    if (atmos && sound) audio.current?.update(atmos.audio)
  }, [atmos, sound])

  const toggleSound = useCallback(async () => {
    if (!audio.current) audio.current = new Soundscape()
    if (sound) {
      audio.current.stop()
      setSound(false)
    } else {
      if (atmos) audio.current.update(atmos.audio)
      await audio.current.start()
      setSound(true)
    }
  }, [sound, atmos])

  useEffect(() => () => audio.current?.stop(), [])

  const pick = useCallback((lat, lon) => {
    setCoords({ lat, lon })
    setHour(0)
    setGlobeOpen(false)
    window.history.replaceState({}, '', `?lat=${lat.toFixed(3)}&lon=${lon.toFixed(3)}`)
  }, [])

  const t = (c) => Math.round(unit === 'F' ? toF(c) : c)
  const loc = data?.location
  const wind = atmos?.shader.wind ?? 0
  // Scrubbing past midnight should show tomorrow's high/low, not today's.
  const day = Math.max(0, (data?.daily.sunrise || []).findIndex((d) => d.slice(0, 10) === snap?.time?.slice(0, 10)))

  return (
    <>
      <WeatherCanvas atmos={atmos} mouseRef={mouseRef} paused={globeOpen} />
      <Cursor mouseRef={mouseRef} />

      {!data && (
        <div className="fixed inset-0 z-20 flex items-center justify-center">
          <div className="text-center">
            <div className="font-display text-4xl tracking-tight opacity-90">Atmosphere</div>
            <div className="mt-2 animate-pulse text-[10px] uppercase tracking-[0.3em] opacity-50">
              {error ? 'sky unreachable' : 'reading the sky'}
            </div>
            {error && <div className="mt-4 max-w-xs text-xs opacity-60">{error}</div>}
          </div>
        </div>
      )}

      {data && snap && (
        <div id="chrome" className="pointer-events-none relative z-10 flex h-full flex-col justify-between p-5 sm:p-8">
          <header className="flex items-start justify-between gap-4">
            <div className="fade-up">
              <h1 className="font-display text-2xl leading-tight sm:text-3xl">
                {loc.name}
                {loc.country && <span className="ml-2 text-sm opacity-45">{loc.country}</span>}
              </h1>
              <div className="mt-1 text-[11px] uppercase tracking-[0.2em] opacity-55">
                {dayLabel(snap.time)} · {hhmm(snap.time)} local
              </div>
            </div>

            <div className="pointer-events-auto flex flex-wrap items-center justify-end gap-2">
              <Search onPick={pick} />
              <Pill onClick={() => setGlobeOpen(true)}>Globe</Pill>
              <Pill active={sound} onClick={toggleSound}>
                {sound ? '◉ sound' : '◎ sound'}
              </Pill>
              <Pill onClick={() => setUnit((u) => (u === 'C' ? 'F' : 'C'))}>°{unit}</Pill>
            </div>
          </header>

          <main className="flex flex-1 items-center justify-between gap-6 pb-4">
            <div className="fade-up" style={{ animationDelay: '120ms' }}>
              <div className="pointer-events-auto flex items-start">
                <Kinetic
                  text={`${t(snap.temperature)}`}
                  wind={wind}
                  className="font-display text-[clamp(6rem,20vw,17rem)] leading-[0.82] font-light tracking-[-0.04em]"
                />
                <span className="-ml-[0.04em] mt-[0.08em] font-display text-[clamp(2.6rem,6.5vw,5.5rem)] opacity-40">
                  °
                </span>
              </div>
              <div className="mt-2 max-w-md">
                <div className="font-display text-xl sm:text-2xl">{atmos.label}</div>
                <div className="mt-1 text-xs opacity-60">
                  Feels {t(snap.apparent)}° · High {t(data.daily.temp_max[day])}° · Low {t(data.daily.temp_min[day])}°
                </div>
              </div>
            </div>

            <div className="hidden w-[300px] shrink-0 grid-cols-2 gap-2 sm:grid">
              <Metric label="Wind" value={Math.round(snap.wind_speed)} unit="km/h">
                <svg viewBox="0 0 24 24" className="ml-auto h-3.5 w-3.5 opacity-70"
                  style={{ transform: `rotate(${(snap.wind_direction ?? 0) + 180}deg)` }}>
                  <path d="M12 3 L12 21 M12 3 L7 9 M12 3 L17 9" fill="none" stroke="currentColor" strokeWidth="1.6" />
                </svg>
              </Metric>
              <Metric label="Gusts" value={Math.round(snap.wind_gusts ?? 0)} unit="km/h" />
              <Metric label="Humidity" value={Math.round(snap.humidity)} unit="%" />
              <Metric label="Cloud" value={Math.round(snap.cloud_cover)} unit="%" />
              <Metric label="Rain chance" value={Math.round(snap.precip_probability ?? 0)} unit="%" />
              <Metric
                label="Visibility"
                value={((snap.visibility ?? 0) / 1000).toFixed(1)}
                unit="km"
              />
            </div>
          </main>

          <footer className="flex flex-col items-center gap-2">
            <TimeSlider hours={data.hourly} index={hour} onChange={setHour} unit={unit} />
            <div className="text-[9px] uppercase tracking-[0.22em] opacity-35">
              drag the timeline · open the globe · turn on sound
            </div>
          </footer>
        </div>
      )}

      {globeOpen && (
        <div className="fixed inset-0 z-40 bg-black/55 backdrop-blur-2xl">
          <Suspense
            fallback={
              <div className="absolute inset-0 flex items-center justify-center text-[10px] uppercase tracking-[0.3em] opacity-45">
                spinning up the earth
              </div>
            }
          >
            <Globe
              lat={loc?.lat ?? 0}
              lon={loc?.lon ?? 0}
              accent={`rgb(${atmos?.ui.accent ?? '163 198 255'})`}
              onPick={pick}
              onClose={() => setGlobeOpen(false)}
            />
          </Suspense>
          <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between p-6 sm:p-8">
            <div>
              <div className="font-display text-2xl">Choose a sky</div>
              <div className="mt-1 text-[10px] uppercase tracking-[0.22em] opacity-55">
                drag to spin · scroll to zoom · click any coordinate
              </div>
            </div>
            <button
              onClick={() => setGlobeOpen(false)}
              className="glass pointer-events-auto rounded-full px-4 py-2 text-[10px] uppercase tracking-[0.18em]"
            >
              close
            </button>
          </div>
          {hour > 0 && (
            <div className="pointer-events-none absolute bottom-8 left-1/2 -translate-x-1/2 text-[10px] uppercase tracking-[0.2em] opacity-45">
              showing {hourLabel(snap.time)}
            </div>
          )}
        </div>
      )}
    </>
  )
}
