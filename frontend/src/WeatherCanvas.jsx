import { useEffect, useRef } from 'react'

// — GPU budget. The sky is one fullscreen fragment shader, so cost is pixels × fps ×
// per-pixel work, and all three are kept deliberately low:
//   · render at 1 device pixel per CSS pixel (retina used to mean ~3× the pixels),
//     upscaled by the browser — the scene is soft noise, so it survives it;
//   · 30 fps, since nothing in a drifting sky needs 60;
//   · every effect sits behind a `uniform > 0` branch, and uniforms are the same for
//     every pixel, so a clear sky genuinely skips rain, snow, fog, stars and ripples.
// If frames still come in late, QUALITY steps down once and stays there.
const FPS = 30
const REDUCED_FPS = 20
const MIN_SCALE = 0.55

const VERT = `
attribute vec2 aPos;
void main(){ gl_Position = vec4(aPos, 0.0, 1.0); }
`

const FRAG = `
// Stays highp: hash21() folds large products through fract(), which mediump's
// 16-bit floats on mobile turn into visible repeating blocks.
precision highp float;

uniform vec2  uRes;
uniform float uTime;
uniform vec3  uMouse;                 // xy in 0..1, z = motion energy
uniform vec3  uTop, uMid, uLow, uAcc;
uniform vec2  uSun;
uniform float uSunI, uMoonI, uRain, uSnow, uFog, uCloud, uWind, uNight, uTwi, uFlash;
uniform float uStreak;                // gale only — see theme.js

float hash21(vec2 p){
  p = fract(p * vec2(127.311, 311.7));
  p += dot(p, p + 34.42);
  return fract(p.x * p.y);
}
float vnoise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i), b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0)), d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
// Three octaves instead of five: at this scale the last two only added grain the
// dither below supplies for free.
float fbm3(vec2 p){
  float s = 0.5 * vnoise(p);
  p = p * 2.04 + vec2(1.7, 9.2);
  s += 0.25 * vnoise(p);
  p = p * 2.04 + vec2(1.7, 9.2);
  return s + 0.125 * vnoise(p);
}
float fbm2(vec2 p){
  return 0.5 * vnoise(p) + 0.25 * vnoise(p * 2.04 + vec2(1.7, 9.2));
}

vec3 sky(vec2 uv){
  float y = clamp(uv.y, 0.0, 1.0);
  vec3 c = mix(uLow, uMid, smoothstep(0.0, 0.58, y));
  return mix(c, uTop, smoothstep(0.46, 1.0, y));
}

float rainLayer(vec2 uv, float t, float scale, float slant, float asp){
  vec2 p = vec2(uv.x * asp, uv.y);
  p.x += p.y * slant;
  p *= vec2(scale, scale * 0.34);
  float lane = floor(p.x);
  float spd = 0.65 + 0.7 * hash21(vec2(lane, scale));
  p.y -= t * spd * 6.0;
  vec2 i = floor(p), f = fract(p);
  float drop = step(0.72, hash21(i));
  float body = smoothstep(0.09, 0.0, abs(f.x - 0.5)) * smoothstep(0.55, 0.0, f.y);
  return body * drop;
}

void main(){
  vec2 uv = gl_FragCoord.xy / uRes;
  float asp = uRes.x / uRes.y;
  vec2 p = vec2((uv.x - 0.5) * asp, uv.y - 0.5);
  float t = uTime;

  vec2 duv = uv;

  // Liquid-glass cursor: refracts whatever is behind it. Only the pixels near the
  // pointer are touched, so the whole thing is skipped everywhere else.
  vec2 mp = vec2((uMouse.x - 0.5) * asp, uMouse.y - 0.5);
  vec2 md = p - mp + vec2(1e-5, 1e-5);
  float mdist = length(md);
  if (mdist < 0.9){
    float lens = exp(-mdist * 7.0) * (0.3 + uMouse.z);
    duv += normalize(md) * lens * 0.03 * sin(mdist * 20.0 - t * 2.0);
  }

  // Wet ground: expanding ripples that bend the reflected sky.
  float wet = smoothstep(0.44, 0.0, uv.y) * uRain;
  float rip = 0.0;
  if (wet > 0.004){
    for (int i = 0; i < 3; i++){
      float fi = float(i);
      float cyc = floor(t * 0.6 + fi * 0.37);
      vec2 c = vec2(hash21(vec2(cyc, fi)), hash21(vec2(cyc + 3.1, fi * 2.1)) * 0.3);
      float d = length((uv - c) * vec2(asp, 2.6));
      float ph = fract(t * 0.6 + fi * 0.37);
      rip += sin(d * 44.0 - ph * 24.0) * exp(-d * 9.0) * (1.0 - ph);
    }
    duv += vec2(0.0, rip * 0.006 * wet);
  }

  vec3 col = sky(duv);

  // Volumetric light: angular noise fanned out from the sun, plus glow and disc.
  vec2 sp = vec2((uSun.x - 0.5) * asp, uSun.y - 0.5);
  float sd = length(p - sp);
  if (uSunI > 0.004){
    float ang = atan(p.y - sp.y, p.x - sp.x);
    float rays = pow(clamp(fbm2(vec2(ang * 2.6, t * 0.04) * 3.0) * 1.33, 0.0, 1.0), 2.4);
    float haze = exp(-sd * 1.5);
    col += uAcc * uSunI * (0.85 * rays * haze + 0.45 * exp(-sd * 3.0));
    col += uAcc * uSunI * 1.3 * pow(clamp(1.0 - sd, 0.0, 1.0), 18.0);
  }
  if (uMoonI > 0.004) col += uAcc * uMoonI * 0.3 * exp(-sd * 4.5);
  col += mix(uAcc, vec3(1.0), 0.65) * smoothstep(0.046, 0.03, sd) * (uSunI * 1.25 + uMoonI * 0.95);

  // Stars
  if (uNight > 0.01){
    vec2 stp = uv * vec2(asp, 1.0) * 140.0;
    float sh = hash21(floor(stp));
    float star = step(0.9955, sh) * smoothstep(0.42, 0.0, length(fract(stp) - 0.5));
    col += vec3(0.85, 0.9, 1.0) * star * uNight * (1.0 - uCloud * 0.85)
         * (0.55 + 0.45 * sin(t * 2.4 + sh * 90.0)) * smoothstep(0.12, 0.6, uv.y);
  }

  // Cloud decks, drifting at wind speed. Density keeps shading the colour even at
  // full overcast, so a 100%-cloud sky still has structure instead of going flat.
  // One fbm plus a single high-frequency octave — the second full fbm wasn't visible.
  if (uCloud > 0.01){
    vec2 cuv = duv * vec2(asp, 1.0);
    float c1 = fbm3(cuv * vec2(2.2, 3.4) + vec2(t * (0.012 + uWind * 0.09), t * 0.004));
    float c2 = vnoise(cuv * vec2(4.5, 6.0) + vec2(t * (0.02 + uWind * 0.14), -t * 0.006) + 5.3);
    float dens = mix(c1, c2, 0.45) * 1.08;   // 1.08 keeps the old fbm's mean density
    float cf = smoothstep(0.34, 0.72, dens + uCloud * 0.30 - 0.10);
    cf *= smoothstep(0.0, 0.55, duv.y + 0.12);
    vec3 cloudCol = mix(mix(uMid, vec3(1.0), 0.5), uMid * 1.55 + uTop * 0.35, uNight * 0.9);
    cloudCol = mix(cloudCol, uAcc, uTwi * 0.45);
    cloudCol *= 0.7 + 0.6 * dens;                          // internal shading
    cloudCol += uAcc * (uSunI * 0.35 + uMoonI * 0.5) * exp(-sd * 2.2) * dens;  // lit edges
    cloudCol *= 1.0 - 0.3 * smoothstep(0.3, 1.0, uRain);
    col = mix(col, cloudCol, cf * clamp(uCloud * 1.15, 0.0, 1.0));
  }

  // Wind: thin particle streaks racing across the frame. Off entirely until the wind
  // is actually major, so an ordinary breeze no longer streaks the whole sky.
  if (uStreak > 0.008){
    vec2 wp = vec2(duv.x * asp * 2.2, duv.y * 34.0);
    wp.x -= t * (0.35 + uWind * 2.6);
    vec2 wi = floor(wp), wf = fract(wp);
    float streak = step(0.968, hash21(wi))
      * smoothstep(0.5, 0.0, abs(wf.y - 0.5) * 2.0)
      * smoothstep(0.0, 0.25, wf.x) * smoothstep(1.0, 0.55, wf.x);
    col += mix(vec3(1.0), uAcc, 0.5) * streak * uStreak * 0.2;
  }

  // Rain — two layers, the third was under the other two.
  if (uRain > 0.004){
    float slant = uWind * 0.5 + 0.08;
    float rn = rainLayer(duv, t, 40.0, slant, asp) * 0.95
             + rainLayer(duv, t * 1.35, 26.0, slant * 1.2, asp) * 0.7;
    col += vec3(0.75, 0.82, 0.95) * rn * uRain * 0.5;
    col += vec3(0.8, 0.88, 1.0) * clamp(rip, 0.0, 1.0) * wet * 0.12;
  }

  // Snow
  if (uSnow > 0.004){
    float sn = 0.0;
    for (int i = 0; i < 2; i++){
      float fi = float(i);
      float sc = 26.0 + fi * 30.0;
      vec2 q = vec2(uv.x * asp, uv.y) * sc;
      q.y += t * (0.9 + fi * 0.5);
      q.x += sin(t * 0.6 + fi * 2.0 + q.y * 0.35) * 0.6 + t * uWind * 2.0;
      float hh = hash21(floor(q) + fi * 13.0);
      sn += step(0.93, hh) * smoothstep(0.36, 0.0, length(fract(q) - 0.5)) * (1.0 - fi * 0.18);
    }
    col += vec3(1.0) * sn * uSnow * 0.9;
  }

  // Fog: drifting banks rather than a flat wash.
  if (uFog > 0.006){
    float fg = fbm2(vec2(duv.x * asp * 1.6 + t * (0.03 + uWind * 0.12), duv.y * 2.4 - t * 0.01)) * 1.33;
    fg = smoothstep(0.25, 0.85, fg);
    vec3 fogCol = mix(vec3(0.74, 0.77, 0.81), uMid * 1.45 + uAcc * 0.06, uNight * 0.8);
    col = mix(col, fogCol, clamp(uFog * (0.2 + 0.45 * fg), 0.0, 0.62)
          * (1.0 - smoothstep(0.7, 1.0, duv.y) * 0.4));
  }

  // Lightning
  if (uFlash > 0.001) col += vec3(0.85, 0.88, 1.0) * uFlash * (0.45 + 0.6 * smoothstep(0.2, 1.0, duv.y));

  // Grade
  col *= clamp(1.0 - 0.42 * pow(length(p * vec2(0.85, 1.05)), 2.1), 0.35, 1.0);
  col += (hash21(gl_FragCoord.xy + fract(t) * vec2(37.1, 17.3)) - 0.5) * 0.022;
  col = 1.0 - exp(-col * 1.08);
  col = pow(clamp(col, 0.0, 1.0), vec3(0.92));
  gl_FragColor = vec4(col, 1.0);
}
`

const UNIFORMS = [
  'uRes', 'uTime', 'uMouse', 'uTop', 'uMid', 'uLow', 'uAcc', 'uSun',
  'uSunI', 'uMoonI', 'uRain', 'uSnow', 'uFog', 'uCloud', 'uWind', 'uNight', 'uTwi', 'uFlash', 'uStreak',
]

const SCALARS = ['rain', 'snow', 'fog', 'cloud', 'wind', 'streak', 'night', 'twilight', 'sunI', 'moonI', 'sunX', 'sunY']
const COLORS = ['top', 'mid', 'low', 'accent']

function compile(gl, type, src) {
  const sh = gl.createShader(type)
  gl.shaderSource(sh, src)
  gl.compileShader(sh)
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    console.error('shader:', gl.getShaderInfoLog(sh))
    return null
  }
  return sh
}

export default function WeatherCanvas({ atmos, mouseRef, paused = false }) {
  const canvasRef = useRef(null)
  const atmosRef = useRef(atmos)
  atmosRef.current = atmos
  const pausedRef = useRef(paused)
  pausedRef.current = paused

  useEffect(() => {
    const canvas = canvasRef.current
    const gl = canvas.getContext('webgl', {
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      desynchronized: true,
      // 'high-performance' woke the discrete GPU on laptops for what is one quad.
      powerPreference: 'low-power',
    })
    if (!gl) return

    const prog = gl.createProgram()
    const vs = compile(gl, gl.VERTEX_SHADER, VERT)
    const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG)
    if (!vs || !fs) return
    gl.attachShader(prog, vs)
    gl.attachShader(prog, fs)
    gl.linkProgram(prog)
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.error('link:', gl.getProgramInfoLog(prog))
      return
    }
    gl.useProgram(prog)

    const buf = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
    const loc = gl.getAttribLocation(prog, 'aPos')
    gl.enableVertexAttribArray(loc)
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)

    const u = {}
    for (const name of UNIFORMS) u[name] = gl.getUniformLocation(prog, name)

    const slow = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let scale = Math.min(window.devicePixelRatio || 1, 1)
    let interval = 1000 / (slow ? REDUCED_FPS : FPS)

    const resize = () => {
      canvas.width = Math.max(2, Math.round(window.innerWidth * scale))
      canvas.height = Math.max(2, Math.round(window.innerHeight * scale))
      gl.viewport(0, 0, canvas.width, canvas.height)
    }
    resize()
    window.addEventListener('resize', resize)

    // Everything eases toward its target so hour-scrubbing and travel feel continuous.
    const cur = { rain: 0, snow: 0, fog: 0, cloud: 0.4, wind: 0.1, streak: 0, night: 1, twilight: 0, sunI: 0, moonI: 0, sunX: 0.5, sunY: 0.8 }
    const curCol = { top: [0.02, 0.03, 0.06], mid: [0.05, 0.07, 0.14], low: [0.1, 0.14, 0.24], accent: [0.6, 0.7, 1] }
    const mouse = { x: 0.5, y: 0.5, e: 0 }

    let raf = 0
    let flashAt = -99
    let nextFlash = 3
    let last = performance.now()
    let clock = 0

    // One-shot quality step-down: if drawn frames keep landing late, this GPU can't
    // hold the budget, so trade resolution for it rather than dropping frames forever.
    let lateFrames = 0
    let drawn = 0
    let degraded = false

    const draw = (now) => {
      const dt = Math.min((now - last) / 1000, 0.1)
      last = now
      clock += dt * (slow ? 0.45 : 1)

      const a = atmosRef.current?.shader
      const pal = atmosRef.current?.palette
      const ease = 1 - Math.exp(-dt * 1.6)

      if (a) for (const k of SCALARS) cur[k] += ((a[k] ?? 0) - cur[k]) * ease
      if (pal) {
        for (const k of COLORS) {
          const src = k === 'accent' ? pal.accent : pal[k]
          for (let i = 0; i < 3; i++) curCol[k][i] += (src[i] - curCol[k][i]) * ease
        }
      }

      const m = mouseRef?.current
      if (m) {
        mouse.x += (m.x - mouse.x) * (1 - Math.exp(-dt * 9))
        mouse.y += (1 - m.y - mouse.y) * (1 - Math.exp(-dt * 9))
        mouse.e += (Math.min(m.speed ?? 0, 1) - mouse.e) * (1 - Math.exp(-dt * 5))
      }

      let flash = 0
      if ((a?.thunder ?? 0) > 0) {
        if (clock > nextFlash) {
          flashAt = clock
          nextFlash = clock + 3.5 + Math.random() * 10
        }
        const d = clock - flashAt
        if (d >= 0 && d < 0.75) flash = Math.exp(-d * 6) * (0.55 + 0.45 * Math.sin(d * 70)) * 0.55
      }

      gl.uniform2f(u.uRes, canvas.width, canvas.height)
      gl.uniform1f(u.uTime, clock)
      gl.uniform3f(u.uMouse, mouse.x, mouse.y, mouse.e)
      gl.uniform3fv(u.uTop, curCol.top)
      gl.uniform3fv(u.uMid, curCol.mid)
      gl.uniform3fv(u.uLow, curCol.low)
      gl.uniform3fv(u.uAcc, curCol.accent)
      gl.uniform2f(u.uSun, cur.sunX, cur.sunY)
      gl.uniform1f(u.uSunI, cur.sunI)
      gl.uniform1f(u.uMoonI, cur.moonI)
      gl.uniform1f(u.uRain, cur.rain)
      gl.uniform1f(u.uSnow, cur.snow)
      gl.uniform1f(u.uFog, cur.fog)
      gl.uniform1f(u.uCloud, cur.cloud)
      gl.uniform1f(u.uWind, cur.wind)
      gl.uniform1f(u.uStreak, cur.streak)
      gl.uniform1f(u.uNight, cur.night)
      gl.uniform1f(u.uTwi, cur.twilight)
      gl.uniform1f(u.uFlash, flash)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)

      if (!degraded && ++drawn > 20) {
        // Decay, so a handful of vsync hiccups over a long session can't add up to a
        // verdict — only sustained lateness does.
        if (dt * 1000 > interval * 1.6) lateFrames++
        else lateFrames = Math.max(0, lateFrames - 1)
        if (lateFrames > 12) {
          degraded = true
          scale = Math.max(MIN_SCALE, scale * 0.7)
          resize()
        }
      }
    }

    const frame = (now) => {
      raf = requestAnimationFrame(frame)
      // Nothing to show while the globe covers the sky — the shader would still be
      // shading every pixel behind it.
      if (pausedRef.current) {
        last = now
        return
      }
      if (now - last + 1 < interval) return
      draw(now)
    }
    raf = requestAnimationFrame(frame)

    const onVisibility = () => {
      cancelAnimationFrame(raf)
      if (!document.hidden) {
        last = performance.now()
        raf = requestAnimationFrame(frame)
      }
    }
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', resize)
      document.removeEventListener('visibilitychange', onVisibility)
      gl.getExtension('WEBGL_lose_context')?.loseContext()
    }
  }, [mouseRef])

  return <canvas ref={canvasRef} className="fixed inset-0 h-full w-full" style={{ zIndex: 0 }} />
}
