import tailwindcss from '@tailwindcss/vite';

export default defineNuxtConfig({
  compatibilityDate: '2026-12-01',
  ssr: false,
  devtools: { enabled: false },
  css: ['~/assets/css/main.css'],
  app: {
    head: {
      htmlAttrs: { lang: 'pl' },
      title: 'Mythkeeper',
      meta: [
        { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' },
        { name: 'theme-color', content: '#0d0b09' },
        { name: 'mobile-web-app-capable', content: 'yes' },
        { name: 'apple-mobile-web-app-status-bar-style', content: 'black-translucent' },
      ],
      link: [
        { rel: 'manifest', href: '/manifest.webmanifest' },
        { rel: 'icon', type: 'image/svg+xml', href: '/icon.svg' },
      ],
    },
  },
  vite: {
    plugins: [tailwindcss()],
    // The app is opened through Caddy on https://<host>:5065, so hot reload must connect back there.
    server: { hmr: { protocol: 'wss', clientPort: 5065 }, allowedHosts: true },
    optimizeDeps: { include: ['socket.io-client', 'qrcode', 'lucide-vue-next'] },
  },
  // Lets the app work when opened directly on :5063 too (Caddy on :5065 is the normal entry point).
  nitro: {
    devProxy: {
      '/api': { target: 'http://127.0.0.1:5066/api', changeOrigin: true },
      '/media': { target: 'http://127.0.0.1:5066/media', changeOrigin: true },
      '/socket.io': { target: 'http://127.0.0.1:5066/socket.io', ws: true, changeOrigin: true },
    },
  },
  typescript: { strict: true },
});
