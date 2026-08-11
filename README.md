# Atmosphere

A living weather & sound observatory. Real weather becomes a full-screen generative
sky, a palette that shifts with the sun, and a soundscape composed on the fly.

Data: [Open-Meteo](https://open-meteo.com) forecast + geocoding and
[Nominatim](https://nominatim.openstreetmap.org) reverse geocoding — both free, no API keys.

## Run it

Pure front end — there is no server. Both upstreams are keyless and send
`Access-Control-Allow-Origin: *`, so the browser calls them itself.

```bash
cd frontend && npm install && npm run dev
```

Open http://localhost:5173. `npm run build` gives a `dist/` you can host on anything
static.

## Deploy

Live at [weather.ishworgiri.com.np](https://weather.ishworgiri.com.np). Pushing to `main`
runs `.github/workflows/deploy.yml`, which builds `frontend/` and publishes `dist/` to
GitHub Pages. DNS lives on Cloudflare:

| Type | Name | Content | Proxy |
|------|------|---------|-------|
| CNAME | `weather` | `ishworgiri1999.github.io` | DNS only |

Keep it grey-clouded. Proxying breaks GitHub's certificate issuance (its HTTP-01
challenge never reaches Pages), and Cloudflare's Flexible SSL in front of Pages'
own HTTPS redirect gives a redirect loop.

## What's in it

- **Generative sky** — one fullscreen fragment shader (`WeatherCanvas.jsx`) drawing
  cloud decks, rain streaks with wet-ground ripples, drifting snow, fog banks,
  volumetric sun rays, stars, gale-force wind streaks and lightning. Every uniform eases
  toward its target, so travelling or scrubbing time is a continuous dissolve.
- **Cheap to draw** — the sky runs at 30 fps, one device pixel per CSS pixel, and every
  effect sits behind a `uniform > 0` branch, so a clear sky skips the rain, snow, fog,
  ripple and star code entirely. It pauses when the tab is hidden or the globe covers
  it, and drops resolution once if frames still come in late. Wind streaks only appear
  above ~50 km/h. See the budget note at the top of `WeatherCanvas.jsx`.
- **Living palette** — `theme.js` turns one hour of weather into a palette from a
  solar-elevation blend (night → twilight → day) tinted by condition. It also drives
  the CSS variables, so the whole UI recolours with the sky and flips to dark ink
  when the sky is bright enough to need it.
- **Kinetic type** — the temperature leans with the wind and bends away from the pointer.
- **Interactive globe** — dark dotted Earth (three.js, lazy-loaded). Drag to spin,
  scroll to zoom, click any coordinate to move the whole site's atmosphere there.
- **Weather audio** — `Soundscape.js` synthesises everything at runtime from filtered
  noise: moving air with gusts, a whistle that only appears above ~30 km/h, rain hiss
  and droplet texture, and thunder that arrives near or distant. Nothing tonal and
  nothing musical, so it reads as weather rather than a soundtrack. It sits at ambient
  level — roughly −50 dBFS on a still clear day up to −35 dBFS in a storm. `MASTER_TRIM`
  at the top of the file is the single volume knob.
- **Time-lapse slider** — scrub the next 24 h; lighting, effects, colour and sound
  all follow. The curve shows temperature, the bars show rain probability.
- **Glass UI & liquid cursor** — translucent cards over the canvas, a ring cursor with
  a particle trail that refracts the shader behind it. Fog fades the chrome (it used to
  blur it, which softened every glyph on a hazy day).

Any sky is a link: `?lat=35.68&lon=139.69`.

## Layout

```
frontend/src/App.jsx     layout, state, kinetic type, search
           weather.js    Open-Meteo + Nominatim, shaped and cached in the browser
             theme.js    weather → palette + shader/audio drives
      WeatherCanvas.jsx  the sky (WebGL)
             Globe.jsx   3D globe picker
         Soundscape.js   generative audio engine
        TimeSlider.jsx   24-hour scrubber
            Cursor.jsx   custom cursor
              api.js     date/temperature formatting
```

Notes: audio starts only on click (browser policy). Geolocation is asked for once and
falls back to Kathmandu if declined. `weather.js` keeps a single-flight 10-minute cache
in memory (place search: an hour), so spinning the globe doesn't hammer upstream, and
the app refetches every 10 minutes. Nominatim is only used to name a coordinate; if it
rate-limits a browser the name falls back to the coordinates themselves.
