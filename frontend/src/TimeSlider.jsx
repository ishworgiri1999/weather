import { useId } from 'react'
import { hourLabel, toF } from './api.js'

const W = 1000
const H = 52

/** Frosted 24-hour scrubber: temperature curve, rain chance, and a draggable playhead. */
export default function TimeSlider({ hours, index, onChange, unit }) {
  const gid = useId().replace(/:/g, '')
  const n = hours.length
  if (n < 2) return null

  const temps = hours.map((h) => h.temperature)
  const lo = Math.min(...temps)
  const hi = Math.max(...temps)
  const x = (i) => (i / (n - 1)) * W
  const y = (t) => H - 8 - ((t - lo) / (hi - lo || 1)) * (H - 20)

  const line = temps.map((t, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(t).toFixed(1)}`).join(' ')
  const area = `${line} L${W},${H} L0,${H} Z`

  const sel = hours[index]
  const show = (c) => Math.round(unit === 'F' ? toF(c) : c)

  return (
    <div className="glass pointer-events-auto w-[min(880px,92vw)] rounded-[28px] px-5 pb-3 pt-4 sm:px-7">
      <div className="mb-1 flex items-end justify-between">
        <div className="text-[10px] font-medium uppercase tracking-[0.22em] opacity-55">
          {index === 0 ? 'Now' : `In ${index} ${index === 1 ? 'hour' : 'hours'}`}
        </div>
        <div className="flex items-baseline gap-3">
          <span className="font-display text-2xl leading-none tabular-nums">
            {show(sel.temperature)}°
          </span>
          <span className="text-xs tabular-nums opacity-60">{hourLabel(sel.time)}</span>
          {index > 0 && (
            <button
              onClick={() => onChange(0)}
              className="rounded-full border border-white/20 px-2.5 py-1 text-[10px] uppercase tracking-[0.16em] opacity-70 transition hover:opacity-100"
            >
              reset
            </button>
          )}
        </div>
      </div>

      <div className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-14 w-full overflow-visible">
          <defs>
            <linearGradient id={`g${gid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="rgb(var(--accent))" stopOpacity="0.42" />
              <stop offset="100%" stopColor="rgb(var(--accent))" stopOpacity="0" />
            </linearGradient>
          </defs>

          {hours.map((h, i) => {
            const p = (h.precip_probability ?? 0) / 100
            if (p < 0.08) return null
            return (
              <rect
                key={i}
                x={x(i) - 4}
                width="8"
                y={H - p * (H - 12)}
                height={p * (H - 12)}
                rx="3"
                fill="rgb(var(--ink))"
                opacity={0.14 + p * 0.2}
              />
            )
          })}

          <path d={area} fill={`url(#g${gid})`} />
          <path d={line} fill="none" stroke="rgb(var(--accent))" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />

          <line
            x1={x(index)} x2={x(index)} y1="-2" y2={H}
            stroke="rgb(var(--ink))" strokeWidth="1" vectorEffect="non-scaling-stroke" opacity="0.5"
          />
          <circle cx={x(index)} cy={y(sel.temperature)} r="8" fill="rgb(var(--ink))" opacity="0.16" />
          <circle cx={x(index)} cy={y(sel.temperature)} r="3.2" fill="rgb(var(--ink))" />
        </svg>

        <input
          type="range"
          min="0"
          max={n - 1}
          step="1"
          value={index}
          aria-label="Scrub through the next 24 hours"
          onChange={(e) => onChange(Number(e.target.value))}
          className="absolute inset-0 h-full w-full appearance-none bg-transparent opacity-0"
        />
      </div>

      <div className="mt-1 flex justify-between text-[10px] uppercase tracking-[0.16em] opacity-45">
        {hours
          .map((h, i) => ({ h, i }))
          .filter(({ i }) => i % 4 === 0)
          .map(({ h, i }) => (
            <span key={i} className="tabular-nums">{i === 0 ? 'now' : hourLabel(h.time)}</span>
          ))}
      </div>
    </div>
  )
}
