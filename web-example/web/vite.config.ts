/**
 * Builds the page into `dist/`: files alone, for any host that serves files. `VITE_…` variables name other servers than
 * Preprod's public ones (`addresses.ts`).
 */
import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import wasm from 'vite-plugin-wasm';
import { addressesFrom } from './addresses.ts';

const root = import.meta.dirname;

/** The page reaches its own files and the wallet's servers, and nothing else: the browser refuses the rest. */
const headersFor = (mode: string): Readonly<Record<string, string>> => {
  const { umbradbUrl, nodeHttpUrl, indexerHttpUrl, proverUrl } = addressesFrom({ ...loadEnv(mode, root), ...process.env });
  const origins = [umbradbUrl, nodeHttpUrl, indexerHttpUrl, ...(proverUrl === '' ? [] : [proverUrl])].map((url) => new URL(url).origin);
  const reached = [...new Set(origins.flatMap((origin) => [origin, origin.replace(/^http/, 'ws')]))].join(' ');
  return {
    'Content-Security-Policy': `default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' data:; font-src 'self'; worker-src 'self' blob:; connect-src 'self' ${reached}; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`,
    // Cross-origin isolation gives the first scan its threads. Without these two the page works, more slowly.
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Embedder-Policy': 'require-corp',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
  };
};

/** Cloudflare Pages and Netlify read the headers of a site from `_headers`; another host needs them set its own way. */
const headersFile = (headers: Readonly<Record<string, string>>): Plugin => ({
  name: 'headers-file',
  apply: 'build',
  writeBundle: ({ dir }) =>
    writeFileSync(join(dir ?? '', '_headers'), `/*\n${Object.entries(headers).map(([name, value]) => `  ${name}: ${value}\n`).join('')}`),
});

/**
 * The SDK's in-page prover names its workers in a way no bundler sees, so their files would be missing from the build;
 * and its worker would lose its first message (`early-messages.ts`).
 */
const sdkProver = (): Plugin => {
  const proofWorker = /prover-client\/dist\/proof-worker(?:-zkir-v3)?\.js$/;
  // A proof worker's own bundle holds the prover's module too, for its message types, and starts no worker.
  let isProofWorker = false;
  return {
    name: 'sdk-prover',
    enforce: 'pre',
    buildStart: ({ input }) => {
      isProofWorker = Object.values(input).some((file) => proofWorker.test(file));
    },
    transform: (code, id) => {
      if (proofWorker.test(id)) return `import ${JSON.stringify(join(root, 'early-messages.ts'))};\n${code}`;
      if (isProofWorker || !/prover-client\/dist\/effect\/WasmProver\.js$/.test(id)) return undefined;
      const seen = code.replaceAll(', currentFile)', ', import.meta.url)');
      if (seen === code) throw new Error('the SDK names its proof workers another way now: see sdkProver');
      return seen;
    },
  };
};

export default defineConfig(({ mode }) => {
  const headers = headersFor(mode);
  return {
    root,
    base: './',
    resolve: {
      alias: { 'web-worker': join(root, 'proof-worker.ts') },
      // `../contract` has its packages apart; the ledgers are the wallet's own, 21 MB each of the two copies otherwise.
      dedupe: ['@midnightntwrk/ledger-v8', '@midnightntwrk/ledger-v9'],
    },
    plugins: [wasm(), sdkProver(), headersFile(headers)],
    worker: { format: 'es', plugins: () => [wasm(), sdkProver()] },
    build: { target: 'esnext', outDir: 'dist', emptyOutDir: true, assetsInlineLimit: 0, chunkSizeWarningLimit: 4_000 },
    preview: {
      host: '127.0.0.1',
      strictPort: true,
      headers,
      // The deployed UmbraDB answers the pages on its list, and a page on this machine is not one of them.
      proxy: { '/umbradb': { target: addressesFrom({}).umbradbUrl, changeOrigin: true, ws: true, rewrite: (path) => path.replace(/^\/umbradb/, '') } },
    },
  };
});
