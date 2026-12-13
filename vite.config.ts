import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: false,
      includeAssets: ['favicon.svg', 'fallback-mumbai.svg', 'manifest.webmanifest'],
      workbox: {
        maximumFileSizeToCacheInBytes: 22 * 1024 * 1024,
        // Never precache .pmtiles in the default precache list because PrecacheStrategy lacks RangeRequestsPlugin
        // and responds with un-ranged 200 OK blobs that cause pmtiles FetchSource to abort.
        globPatterns: ['**/*.{js,css,html,svg,woff,woff2,json,png,pbf}'],
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            urlPattern: /\/map\/.*\.pmtiles$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'aura-pmtiles-cache',
              rangeRequests: true,
              cacheableResponse: {
                statuses: [200],
              },
            },
          },
        ],
      },
    }),
  ],
  build: {
    target: 'es2022',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          'react-vendor': ['react', 'react-dom', 'react-router-dom'],
          maplibre: ['maplibre-gl', 'pmtiles'],
          charts: ['echarts', 'echarts-for-react', 'recharts'],
          motion: ['framer-motion', 'gsap'],
        },
      },
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ''),
        configure: (proxy) => {
          proxy.on('error', (_err, req, res) => {
            if ((req.url === '/api/ready' || req.url === '/ready') && 'writeHead' in res && !res.headersSent) {
              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ ready: false, degraded: true, degradation_rung: 'backend_unreachable' }));
            }
          });
        },
      },
      '/ws': {
        target: 'ws://127.0.0.1:8000',
        ws: true,
        changeOrigin: true,
      },
    },
  },
});
