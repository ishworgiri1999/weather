import { useEffect, useRef } from 'react'

const TRAIL = 9

/** A ring that lags the pointer, trailing particles that fade behind it.
 *  The softness is a radial gradient rather than `filter: blur()` — a blur on ten
 *  layers is ten GPU passes per frame, and once the pointer settles the whole loop
 *  stops writing transforms at all. */
export default function Cursor({ mouseRef }) {
  const ring = useRef(null)
  const dots = useRef([])

  useEffect(() => {
    if (!window.matchMedia('(pointer: fine)').matches) return
    const pos = Array.from({ length: TRAIL + 1 }, () => ({ x: innerWidth / 2, y: innerHeight / 2 }))
    let raf = 0
    let scale = 1

    const frame = () => {
      raf = requestAnimationFrame(frame)
      const m = mouseRef.current
      const tx = m.x * innerWidth
      const ty = m.y * innerHeight
      let moved = Math.abs(tx - pos[0].x) + Math.abs(ty - pos[0].y)
      pos[0].x += (tx - pos[0].x) * 0.35
      pos[0].y += (ty - pos[0].y) * 0.35
      for (let i = 1; i < pos.length; i++) {
        moved += Math.abs(pos[i - 1].x - pos[i].x) + Math.abs(pos[i - 1].y - pos[i].y)
        pos[i].x += (pos[i - 1].x - pos[i].x) * 0.32
        pos[i].y += (pos[i - 1].y - pos[i].y) * 0.32
      }
      const target = 1 + Math.min(m.speed, 1) * 0.85
      const grew = Math.abs(target - scale)
      scale += (target - scale) * 0.12
      if (moved < 0.4 && grew < 0.002) return   // parked: nothing to repaint
      if (ring.current) {
        ring.current.style.transform =
          `translate3d(${pos[0].x}px,${pos[0].y}px,0) translate(-50%,-50%) scale(${scale.toFixed(3)})`
      }
      dots.current.forEach((el, i) => {
        if (!el) return
        const p = pos[i + 1]
        el.style.transform = `translate3d(${p.x}px,${p.y}px,0) translate(-50%,-50%)`
        el.style.opacity = `${(1 - i / TRAIL) * 0.4 * Math.min(1, 0.25 + m.speed)}`
      })
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [mouseRef])

  return (
    <div className="pointer-events-none fixed inset-0 z-50 hidden [@media(pointer:fine)]:block">
      {Array.from({ length: TRAIL }).map((_, i) => {
        const d = Math.max(3, 9 - i * 0.6)
        return (
          <span
            key={i}
            ref={(el) => (dots.current[i] = el)}
            className="absolute left-0 top-0 rounded-full"
            style={{
              width: `${d}px`,
              height: `${d}px`,
              background:
                'radial-gradient(circle, rgb(var(--accent)) 35%, rgb(var(--accent) / 0.35) 65%, rgb(var(--accent) / 0) 100%)',
            }}
          />
        )
      })}
      <div
        ref={ring}
        className="absolute left-0 top-0 h-8 w-8 rounded-full border mix-blend-difference"
        style={{ borderColor: 'rgb(var(--accent) / 0.85)' }}
      />
    </div>
  )
}
