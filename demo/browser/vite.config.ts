// Serves the page and forwards its three servers, so the page calls its own origin alone; its policy refuses any other.
import { writeFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import wasm from 'vite-plugin-wasm';
import { networks } from '../src/wallet/networks.ts';

const headers = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'",
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};
type Proxied = { on(event: 'proxyReqWs' | 'proxyReq', handler: (request: { removeHeader(name: string): void }) => void): void };
const forward = (path: string, target: string) => ({
  [path]: {
    target,
    changeOrigin: true,
    ws: true,
    rewrite: (url: string) => url.slice(path.length) || '/',
    configure: (proxied: Proxied) => {
      proxied.on('proxyReqWs', (request) => request.removeHeader('origin'));
      proxied.on('proxyReq', (request) => request.removeHeader('origin'));
    },
  },
});
const proxy = Object.assign(
  {},
  ...Object.entries(networks).flatMap(([name, { umbradbUrl, nodeHttpUrl }]) => [
    forward(`/${name}/umbradb`, umbradbUrl),
    forward(`/${name}/node`, nodeHttpUrl),
  ]),
  // The SDK's prover client asks for paths of the server's root, whatever path its address has.
  { '/prove': { target: networks.localnet.proverUrl }, '/check': { target: networks.localnet.proverUrl } },
);
/** Takes a run's result. */
const results: Plugin = {
  name: 'results',
  configurePreviewServer: (server) => {
    server.middlewares.use('/result', (request, response) => {
      let text = '';
      request.on('data', (chunk) => (text += String(chunk)));
      request.on('end', () => {
        writeFileSync(process.env['RESULT_FILE'] ?? 'result.json', text);
        response.end('kept');
      });
    });
  },
};
export default defineConfig({
  root: import.meta.dirname,
  plugins: [wasm(), results],
  worker: { format: 'es', plugins: () => [wasm()] },
  build: { target: 'esnext', outDir: 'dist', emptyOutDir: true, assetsInlineLimit: 0 },
  preview: { host: '127.0.0.1', strictPort: true, headers, proxy },
});
