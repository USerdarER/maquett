/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import pkg from './package.json' with { type: 'json' }

export default defineConfig({
  plugins: [tailwindcss(), react()],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  build: {
    rollupOptions: {
      output: {
        // Split the two largest deps into stable vendor chunks so an
        // app-only edit doesn't bust the cache for the Three.js blob.
        // maplibre-gl already lives in its own chunk via the lazy
        // MapPicker import in App.tsx (see #65). See #33 for the chunking
        // rationale.
        //
        // Vite 8 uses Rolldown, which only accepts the function form of
        // manualChunks (the legacy object form was Rollup-only).
        manualChunks: (id) => {
          if (id.includes('/node_modules/three/')) return 'vendor-three'
          if (
            id.includes('/node_modules/react/') ||
            id.includes('/node_modules/react-dom/')
          )
            return 'vendor-react'
        },
      },
    },
    // Three.js (~600 kB minified) and the lazy maplibre-gl chunk
    // (~1 MB minified) both exceed the default 500 kB warning. They are
    // unavoidable for a Three + maplibre SPA — this limit silences the
    // warning honestly rather than ignoring it. Tighten if a new chunk
    // creeps over.
    chunkSizeWarningLimit: 1100,
  },
  // The reducer + projection + OSM converter wedges are pure functions, so
  // `node` is enough — no jsdom or testing-library required. When component
  // tests arrive (Phase 4), switch this to `jsdom` and add the deps then.
  // See #62.
  test: {
    include: ['src/**/*.test.ts', 'functions/**/*.test.ts'],
    environment: 'node',
    globals: false,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
      exclude: ['**/*.test.ts', '**/__fixtures__/**', 'vite.config.ts', 'src/main.tsx'],
    },
  },
})
