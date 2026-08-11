import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// No server side: the app talks to Open-Meteo and Nominatim straight from the browser.
export default defineConfig({
  plugins: [react(), tailwindcss()],
})
