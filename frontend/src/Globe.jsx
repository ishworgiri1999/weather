import { useEffect, useRef } from 'react'
import * as THREE from 'three'

// Coarse continental outlines ([lon, lat]) — enough to read as Earth at dot resolution.
const LAND = [
  [[-168,66],[-165,71],[-155,71],[-130,70],[-115,69],[-100,70],[-85,68],[-78,62],[-80,55],[-70,58],[-64,50],[-60,46],[-67,45],[-70,41],[-74,39],[-76,35],[-81,26],[-84,30],[-88,30],[-94,29],[-97,26],[-99,22],[-105,20],[-110,24],[-114,28],[-117,33],[-124,40],[-124,48],[-133,55],[-145,60],[-158,58],[-165,62]],
  [[-45,83],[-20,80],[-22,70],[-40,60],[-50,62],[-58,68],[-60,76]],
  [[-105,20],[-95,17],[-92,15],[-87,13],[-83,9],[-78,8],[-80,14],[-86,17],[-92,19]],
  [[-81,8],[-75,11],[-66,11],[-60,9],[-52,5],[-50,0],[-44,-3],[-35,-6],[-38,-13],[-40,-22],[-48,-25],[-53,-34],[-58,-38],[-62,-40],[-65,-45],[-68,-52],[-75,-52],[-73,-45],[-71,-35],[-71,-20],[-76,-14],[-81,-6]],
  [[-17,15],[-16,21],[-10,28],[0,33],[10,37],[20,32],[33,31],[35,25],[39,15],[43,11],[51,12],[42,-1],[40,-10],[35,-20],[33,-26],[27,-34],[18,-34],[12,-17],[9,-1],[6,4],[-5,5],[-13,9]],
  [[43,-12],[50,-15],[47,-25],[44,-22]],
  [[-10,36],[-9,44],[-2,48],[4,52],[8,58],[5,61],[14,68],[22,71],[30,70],[45,68],[60,72],[75,73],[90,75],[105,77],[125,73],[140,72],[160,70],[170,68],[178,65],[170,60],[160,60],[155,52],[142,46],[135,43],[130,35],[122,30],[115,22],[107,10],[100,13],[98,8],[95,16],[90,22],[80,15],[77,8],[72,20],[68,24],[60,25],[57,25],[48,30],[43,37],[35,36],[28,36],[20,40],[13,45],[16,43],[13,38],[9,44],[3,42]],
  [[-6,50],[-2,53],[-3,58],[-5,58],[-8,55],[-10,52]],
  [[-24,65],[-14,66],[-15,64],[-22,63]],
  [[130,32],[136,34],[141,40],[145,44],[141,42],[138,36],[133,33]],
  [[113,-22],[114,-34],[118,-35],[129,-32],[137,-35],[141,-38],[147,-38],[151,-33],[153,-28],[146,-19],[142,-11],[136,-12],[130,-11],[125,-14],[121,-20]],
  [[145,-41],[148,-41],[147,-43],[145,-43]],
  [[173,-35],[176,-38],[178,-38],[176,-41],[172,-43],[167,-45],[166,-46],[170,-45],[174,-41]],
  [[95,6],[105,-6],[102,-6],[97,2]],
  [[105,-6],[114,-8],[114,-7],[106,-5]],
  [[109,2],[117,4],[119,-3],[110,-4]],
  [[131,-1],[141,-3],[150,-6],[143,-9],[137,-8],[132,-4]],
  [[120,18],[124,12],[126,7],[122,6],[121,14]],
  [[80,9],[82,7],[80,6]],
]

const D2R = Math.PI / 180

function toVec(lat, lon, r = 1) {
  const phi = (90 - lat) * D2R
  const theta = (lon + 180) * D2R
  return new THREE.Vector3(
    -r * Math.sin(phi) * Math.cos(theta),
    r * Math.cos(phi),
    r * Math.sin(phi) * Math.sin(theta),
  )
}

function toLatLon(v) {
  const lat = 90 - Math.acos(THREE.MathUtils.clamp(v.y, -1, 1)) / D2R
  let lon = Math.atan2(v.z, -v.x) / D2R - 180
  if (lon < -180) lon += 360
  return [lat, lon]
}

function inPoly(lon, lat, poly) {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]
    const [xj, yj] = poly[j]
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

const isLand = (lat, lon) => lat < -66 || LAND.some((poly) => inPoly(lon, lat, poly))

export default function Globe({ lat, lon, accent = '#a3c6ff', onPick, onClose }) {
  const mount = useRef(null)
  const marker = useRef({ lat, lon })
  marker.current = { lat, lon }

  useEffect(() => {
    const host = mount.current
    // Retina at 2× was shading four pixels for every one that is visibly different on
    // a scene made of dots; 1.35× without MSAA costs a fraction and reads the same.
    const retina = (window.devicePixelRatio || 1) >= 2
    const renderer = new THREE.WebGLRenderer({
      antialias: !retina,
      alpha: true,
      powerPreference: 'low-power',
    })
    renderer.setPixelRatio(retina ? 1.35 : Math.min(window.devicePixelRatio || 1, 1.5))
    renderer.domElement.style.display = 'block'
    host.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    const START_Z = 4.2
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100)
    camera.position.set(0, 0.28, START_Z)
    camera.lookAt(0, 0, 0)

    const globe = new THREE.Group()
    scene.add(globe)

    const accentColor = new THREE.Color(accent)

    // Opaque core so far-side dots are properly hidden.
    const core = new THREE.Mesh(
      new THREE.SphereGeometry(0.995, 64, 48),
      new THREE.MeshBasicMaterial({ color: 0x060911 }),
    )
    globe.add(core)

    // Fresnel atmosphere
    const glow = new THREE.Mesh(
      new THREE.SphereGeometry(1.16, 64, 48),
      new THREE.ShaderMaterial({
        uniforms: { uColor: { value: accentColor } },
        vertexShader: `
          varying vec3 vN; varying vec3 vP;
          void main(){
            vN = normalize(normalMatrix * normal);
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vP = mv.xyz;
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: `
          uniform vec3 uColor; varying vec3 vN; varying vec3 vP;
          void main(){
            float f = pow(1.0 - abs(dot(normalize(vN), normalize(-vP))), 3.2);
            gl_FragColor = vec4(uColor, f * 0.55);
          }`,
        transparent: true,
        blending: THREE.AdditiveBlending,
        side: THREE.BackSide,
        depthWrite: false,
      }),
    )
    globe.add(glow)

    // Fibonacci point cloud split into land / ocean
    const N = 13000
    const land = []
    const sea = []
    const golden = Math.PI * (3 - Math.sqrt(5))
    for (let i = 0; i < N; i++) {
      const y = 1 - (i / (N - 1)) * 2
      const r = Math.sqrt(Math.max(0, 1 - y * y))
      const th = golden * i
      const v = new THREE.Vector3(Math.cos(th) * r, y, Math.sin(th) * r)
      const [la, lo] = toLatLon(v)
      ;(isLand(la, lo) ? land : sea).push(v.x, v.y, v.z)
    }

    const points = (arr, color, size, opacity) => {
      const geo = new THREE.BufferGeometry()
      geo.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3))
      const mesh = new THREE.Points(
        geo,
        new THREE.PointsMaterial({ color, size, sizeAttenuation: true, transparent: true, opacity, depthWrite: false }),
      )
      mesh.scale.setScalar(1.004)
      globe.add(mesh)
      return mesh
    }
    points(sea, 0x2b3a52, 0.008, 0.35)
    points(land, accentColor, 0.016, 0.95)

    // Graticule
    const seg = []
    for (let a = -60; a <= 60; a += 30) {
      for (let b = 0; b < 360; b += 3) {
        seg.push(toVec(a, b, 1.006), toVec(a, b + 3, 1.006))
      }
    }
    for (let b = 0; b < 360; b += 30) {
      for (let a = -87; a < 87; a += 3) {
        seg.push(toVec(a, b, 1.006), toVec(a + 3, b, 1.006))
      }
    }
    const grid = new THREE.LineSegments(
      new THREE.BufferGeometry().setFromPoints(seg),
      new THREE.LineBasicMaterial({ color: accentColor, transparent: true, opacity: 0.07 }),
    )
    globe.add(grid)

    // Selection marker
    const pin = new THREE.Group()
    const dot = new THREE.Mesh(
      new THREE.SphereGeometry(0.016, 16, 16),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
    )
    const halo = new THREE.Mesh(
      new THREE.RingGeometry(0.03, 0.045, 32),
      new THREE.MeshBasicMaterial({ color: accentColor, transparent: true, opacity: 0.8, side: THREE.DoubleSide }),
    )
    pin.add(dot, halo)
    globe.add(pin)

    const placePin = () => {
      const v = toVec(marker.current.lat, marker.current.lon, 1.03)
      pin.position.copy(v)
      pin.lookAt(v.clone().multiplyScalar(2))
    }
    placePin()

    // — Interaction: drag to spin, wheel to zoom, click to choose.
    // Open facing the current location: spin its longitude to the camera, then tilt
    // by its latitude. Rotation is Rx·Ry, so Ry is solved in the horizontal plane first.
    const start = toVec(lat, lon)
    const state = {
      rx: THREE.MathUtils.clamp(lat * D2R, -1.2, 1.2),
      ry: -Math.atan2(start.x, start.z),
      vx: 0,
      vy: 0,
      dragging: false,
      moved: 0,
      downAt: 0,
      zoom: START_Z,
    }
    let px = 0, py = 0

    const resize = () => {
      const w = host.clientWidth, h = host.clientHeight
      // updateStyle must stay on, or the canvas lays out at width × devicePixelRatio
      // and the globe drifts off-centre on retina displays.
      renderer.setSize(w, h)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
    }
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(host)

    const el = renderer.domElement
    const onDown = (e) => {
      state.dragging = true
      state.moved = 0
      state.downAt = performance.now()
      px = e.clientX
      py = e.clientY
      el.setPointerCapture?.(e.pointerId)
    }
    const onMove = (e) => {
      if (!state.dragging) return
      const dx = e.clientX - px, dy = e.clientY - py
      px = e.clientX
      py = e.clientY
      state.moved += Math.abs(dx) + Math.abs(dy)
      state.vy = dx * 0.005
      state.vx = dy * 0.005
      state.ry += state.vy
      state.rx = THREE.MathUtils.clamp(state.rx + state.vx, -1.2, 1.2)
    }
    const raycaster = new THREE.Raycaster()
    const onUp = (e) => {
      state.dragging = false
      if (state.moved < 6 && performance.now() - state.downAt < 400) {
        const rect = el.getBoundingClientRect()
        const ndc = new THREE.Vector2(
          ((e.clientX - rect.left) / rect.width) * 2 - 1,
          -((e.clientY - rect.top) / rect.height) * 2 + 1,
        )
        raycaster.setFromCamera(ndc, camera)
        const hit = raycaster.intersectObject(core, false)[0]
        if (hit) {
          const local = core.worldToLocal(hit.point.clone()).normalize()
          const [la, lo] = toLatLon(local)
          onPick(la, lo)
        }
      }
    }
    const onWheel = (e) => {
      e.preventDefault()
      state.zoom = THREE.MathUtils.clamp(state.zoom + e.deltaY * 0.0028, 2.1, 7.5)
    }
    el.addEventListener('pointerdown', onDown)
    el.addEventListener('pointermove', onMove)
    el.addEventListener('pointerup', onUp)
    el.addEventListener('pointercancel', () => (state.dragging = false))
    el.addEventListener('wheel', onWheel, { passive: false })

    let raf = 0
    let t = 0
    let last = performance.now()
    const SPIN = 0.02 // rad/s — a slow drift, so the chosen place stays put a while
    const INTERVAL = 1000 / 30 // a drifting globe doesn't need 60, let alone 120
    const tick = (now = performance.now()) => {
      raf = requestAnimationFrame(tick)
      if (now - last + 1 < INTERVAL) return
      const dt = Math.min((now - last) / 1000, 0.1)
      last = now
      t += dt
      if (!state.dragging) {
        state.ry += state.vy + SPIN * dt
        state.rx += state.vx
        // Frame-rate independent damping, so 120 Hz doesn't spin twice as fast.
        const damp = Math.pow(0.94, dt * 60)
        state.vx *= damp
        state.vy *= damp
        state.rx = THREE.MathUtils.clamp(state.rx, -1.2, 1.2)
      }
      globe.rotation.set(state.rx, state.ry, 0)
      camera.position.z += (state.zoom - camera.position.z) * 0.09
      camera.lookAt(0, 0, 0)     // keep the globe centred as the zoom changes
      placePin()
      halo.scale.setScalar(1 + Math.sin(t * 2.4) * 0.28)
      halo.material.opacity = 0.45 + 0.35 * (1 - Math.sin(t * 2.4) * 0.5)
      renderer.render(scene, camera)
    }
    tick()

    const onKey = (e) => e.key === 'Escape' && onClose?.()
    window.addEventListener('keydown', onKey)

    const onVisibility = () => {
      cancelAnimationFrame(raf)
      if (!document.hidden) {
        last = performance.now()
        tick()
      }
    }
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      window.removeEventListener('keydown', onKey)
      document.removeEventListener('visibilitychange', onVisibility)
      el.removeEventListener('pointerdown', onDown)
      el.removeEventListener('pointermove', onMove)
      el.removeEventListener('pointerup', onUp)
      el.removeEventListener('wheel', onWheel)
      renderer.dispose()
      scene.traverse((o) => {
        o.geometry?.dispose?.()
        o.material?.dispose?.()
      })
      host.removeChild(el)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return <div ref={mount} className="absolute inset-0" />
}
