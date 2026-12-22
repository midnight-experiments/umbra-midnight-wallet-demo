// The page starts the wallet's worker and gives the run's result to the server that served it.
const query = Object.fromEntries(new URLSearchParams(location.search));
const log = document.querySelector('#log') as HTMLElement;
const lines: string[] = [];
const show = (line: string): void => {
  lines.push(line);
  log.textContent = lines.join('\n');
};
const refused: string[] = [];
document.addEventListener('securitypolicyviolation', ({ blockedURI, violatedDirective }) => refused.push(`${violatedDirective} ${blockedURI}`));

const finish = async (result: unknown): Promise<void> => {
  const text = JSON.stringify({ run: query, agent: navigator.userAgent, gpu: 'gpu' in navigator, isolated: crossOriginIsolated, refused, result });
  show(text.slice(0, 4_000));
  await fetch('/result', { method: 'POST', body: text });
  show('done');
};
const worker = new Worker(new URL('./wallet-worker.ts', import.meta.url), { type: 'module', name: 'wallet' });
worker.onerror = (event) => void finish({ error: `the worker failed: ${event.message} ${event.filename}:${event.lineno}` });
// The worker's modules load WebAssembly as they start: a message sent before that ends finds no handler.
worker.onmessage = ({ data }: MessageEvent<{ readonly ready?: true; readonly line?: string; readonly result?: unknown }>) => {
  if (data.ready) worker.postMessage(query);
  if (data.line !== undefined) show(data.line);
  if (data.result !== undefined) void finish(data.result);
};
