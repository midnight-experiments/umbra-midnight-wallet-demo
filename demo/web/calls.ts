/**
 * The call log of one wallet's worker: it wraps the worker's `fetch` and `WebSocket` before the SDK loads, and keeps a
 * row a call with what it tells its server. No body, header value, query value or key is kept.
 */
import { toldBy } from '../src/calls/labels.ts';
import { hostOf, messageRoute, routeOf, rpcMethod, sizeOf } from '../src/calls/routes.ts';
import { callSummary, type CallSummary } from '../src/calls/summary.ts';
import type { CallRow, Destination } from '../src/calls/types.ts';
import { addressesFrom } from './addresses.ts';

const addresses = addressesFrom(import.meta.env);
const servers: readonly (readonly [Destination, string])[] = [
  ['umbradb', addresses.umbradbUrl],
  ['node', addresses.nodeHttpUrl],
  ['indexer', addresses.indexerHttpUrl],
  ...(addresses.proverUrl === '' ? [] : [['prover', addresses.proverUrl] as const]),
  ['page', self.location.origin],
];
const portless = (url: URL): string => hostOf(url).replace(/:(?:80|443)$/, '');
const hosts = new Map(servers.map(([destination, address]) => [portless(new URL(address)), destination] as const).reverse());
const destinationOf = (url: URL): Destination => hosts.get(portless(url)) ?? 'other';

const rows: CallRow[] = [];
let refused = 0;
let step = 'start';
/** Names what the wallet is doing, for the rows that follow. */
export const setStep = (name: string): void => void (step = name);
export const calls = (): CallSummary => callSummary({ rows, attempts: {}, refused: { other: refused }, wire: {} });
// The page's policy names its servers; the browser refuses any other and says so here.
self.addEventListener('securitypolicyviolation', ({ effectiveDirective }) => {
  if (effectiveDirective === 'connect-src') refused++;
});

const row = (destination: Destination, kind: CallRow['kind'], method: string, route: string, bytesUp: number): CallRow => {
  const made: CallRow = {
    at: Date.now(), step, destination, kind, method, route, tells: toldBy(destination, method, route),
    bytesUp, bytesDown: 0, messagesDown: 0, ms: undefined, status: 'pending',
  };
  rows.push(made);
  return made;
};

/** The public midnight-indexer shuts out a client that asks too fast: 4 requests at a time, 10 a second. */
const limit = { atOnce: 4, perSecond: 10 };
const indexer = { running: 0, starts: [] as number[] };
const turn = async (destination: Destination): Promise<() => void> => {
  if (destination !== 'indexer') return () => undefined;
  for (;;) {
    const now = Date.now();
    indexer.starts = indexer.starts.filter((at) => now - at < 1_000);
    if (indexer.running < limit.atOnce && indexer.starts.length < limit.perSecond) break;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  indexer.running++;
  indexer.starts.push(Date.now());
  return () => void indexer.running--;
};

const plainFetch = self.fetch.bind(self);
self.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input), self.location.href);
  const destination = destinationOf(url);
  const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
  const release = await turn(destination);
  const made = row(destination, 'http', method, (destination === 'node' ? rpcMethod(init?.body) : undefined) ?? routeOf(url), sizeOf(init?.body));
  try {
    const response = await plainFetch(input, init);
    made.status = String(response.status);
    // The body is counted as the caller reads it.
    const counted = response.body?.pipeThrough(
      new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
        transform: (chunk, controller) => {
          made.bytesDown += chunk.byteLength;
          controller.enqueue(chunk);
        },
      }),
    );
    const seen = new Response(counted ?? null, response);
    Object.defineProperty(seen, 'url', { value: response.url });
    return seen;
  } catch (error) {
    made.status = 'failed';
    throw error;
  } finally {
    release();
  }
};

const PlainSocket = self.WebSocket;
self.WebSocket = class extends PlainSocket {
  readonly #destination: Destination;
  constructor(url: string | URL, protocols?: string | string[]) {
    super(url, protocols);
    const parsed = new URL(url);
    this.#destination = destinationOf(parsed);
    const made = row(this.#destination, 'socket', 'OPEN', routeOf(parsed), 0);
    this.addEventListener('message', (event) => {
      made.messagesDown++;
      made.bytesDown += sizeOf(event.data);
    });
  }
  override send(data: Parameters<WebSocket['send']>[0]): void {
    row(this.#destination, 'message', ...messageRoute(this.#destination, data), sizeOf(data));
    super.send(data);
  }
};
