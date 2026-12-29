import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * The production page may not talk to any server: connect-src 'none' blocks fetch, XHR, WebSocket
 * and beacons, so a HAR file dropped on the page cannot be uploaded, even by a bug or a bad dependency.
 */
export const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "worker-src 'self'",
  "connect-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

function csp(): Plugin {
  return {
    name: 'safetrace-csp',
    transformIndexHtml: {
      order: 'pre',
      handler(html, ctx) {
        // Dev server needs a websocket for hot reload, so the policy is only added to builds.
        const tag = ctx.server ? '' : `<meta http-equiv="Content-Security-Policy" content="${CSP}" />`;
        return html.replace('%CSP%', tag);
      },
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), csp()],
  build: {
    modulePreload: { polyfill: false }, // the polyfill would use fetch()
    outDir: 'dist',
    emptyOutDir: true,
  },
  worker: { format: 'es' },
  preview: { port: 4173, strictPort: true },
});
