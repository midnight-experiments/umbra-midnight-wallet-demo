// Loaded with `--import` before anything else in a wallet's process, and so in each of its worker threads. It wraps the
// global `fetch`, the global `WebSocket` and every outgoing TCP connection, so that no transport of the SDK, the package or
// a dependency goes unseen:
//   - a row for every HTTP request, every socket opened and every kind of message sent on one;
//   - a count of connection attempts for every host, taken at the TCP socket whatever opened it;
//   - with UMBRA_HOSTS_ONLY=1, an attempt to reach a host the run did not name is refused and counted.
// No body, header value, query value or key is kept.
//
// UMBRA_HOSTS: JSON, `host:port` to destination. UMBRA_LIMIT: JSON, destination to {atOnce, perSecond}.
import { syncBuiltinESMExports } from 'node:module';
import net from 'node:net';
import { BroadcastChannel, isMainThread } from 'node:worker_threads';
import { toldBy } from './labels.ts';
import { hostOf, messageRoute, routeOf, rpcMethod, sizeOf } from './routes.ts';
import type { CallReport, CallRow, Destination } from './types.ts';

const parsed = <T>(name: string, fallback: T): T => {
  const text = process.env[name];
  return text === undefined || text === '' ? fallback : (JSON.parse(text) as T);
};
const hosts = parsed<Record<string, Destination>>('UMBRA_HOSTS', {});
const limits = parsed<Partial<Record<Destination, { atOnce: number; perSecond: number }>>>('UMBRA_LIMIT', {});
const only = process.env['UMBRA_HOSTS_ONLY'] === '1';

const rows: CallRow[] = [];
const attempts: Record<string, number> = {};
const refused: Record<string, number> = {};
const wire: Partial<Record<Destination, { up: number; down: number }>> = {};
const open = new Set<{ socket: net.Socket; destination: Destination }>();
let step = 'start';

const destinationOf = (host: string): Destination => hosts[host] ?? 'other';
// ------------------------------------------------------------------------------------------------------- connections

/** `net.connect`'s many argument shapes, as `host:port`; a pipe is no network. */
const targetOf = (args: readonly unknown[]): string | undefined => {
  const first = Array.isArray(args[0]) ? (args[0] as unknown[])[0] : args[0];
  if (typeof first === 'object' && first !== null) {
    const { host, hostname, port, path } = first as Record<string, unknown>;
    return port === undefined && typeof path === 'string' ? undefined : `${String(host ?? hostname ?? 'localhost')}:${String(port)}`;
  }
  return typeof first === 'number' ? `${typeof args[1] === 'string' ? args[1] : 'localhost'}:${first}` : undefined;
};

const count = (table: Record<string, number>, key: string): void => {
  table[key] = (table[key] ?? 0) + 1;
};
const channel = new BroadcastChannel(`umbra-call-log-${process.pid}`);
channel.unref();
if (isMainThread)
  channel.onmessage = (event: unknown) => {
    const { target, denied } = (event as { data: { target: string; denied: boolean } }).data;
    count(attempts, target);
    if (denied) count(refused, target);
  };

const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (this: net.Socket, ...args: unknown[]) {
  const target = targetOf(args);
  if (target !== undefined) {
    const destination = destinationOf(target);
    const denied = only && destination === 'other';
    if (isMainThread) {
      count(attempts, target);
      if (denied) count(refused, target);
    } else channel.postMessage({ target, denied });
    if (denied) {
      const error = new Error(`refused by the call log: ${target} is not a server of this run`);
      process.nextTick(() => this.destroy(error));
      return this;
    }
    const held = { socket: this, destination };
    open.add(held);
    this.once('close', () => {
      open.delete(held);
      const sum = (wire[destination] ??= { up: 0, down: 0 });
      sum.up += this.bytesWritten;
      sum.down += this.bytesRead;
    });
  }
  return Reflect.apply(connect as (...a: unknown[]) => net.Socket, this, args);
} as typeof connect;
syncBuiltinESMExports();

// -------------------------------------------------------------------------------------------------------------- HTTP

const row = (destination: Destination, kind: CallRow['kind'], method: string, route: string, bytesUp: number): CallRow => {
  const made: CallRow = {
    at: Date.now(), step, destination, kind, method, route, tells: toldBy(destination, method, route),
    bytesUp, bytesDown: 0, messagesDown: 0, ms: undefined, status: 'pending',
  };
  rows.push(made);
  return made;
};

const waiting: Partial<Record<Destination, { running: number; starts: number[]; queue: (() => void)[] }>> = {};
const turn = async (destination: Destination): Promise<() => void> => {
  const limit = limits[destination];
  if (limit === undefined) return () => undefined;
  const state = (waiting[destination] ??= { running: 0, starts: [], queue: [] });
  for (;;) {
    const now = Date.now();
    state.starts = state.starts.filter((at) => now - at < 1_000);
    if (state.running < limit.atOnce && state.starts.length < limit.perSecond) break;
    await new Promise<void>((resolve) => {
      if (state.running >= limit.atOnce) state.queue.push(resolve);
      else setTimeout(resolve, 100);
    });
  }
  state.running++;
  state.starts.push(Date.now());
  return () => {
    state.running--;
    state.queue.shift()?.();
  };
};

const fetchPlain = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === 'object' && 'url' in input ? input.url : String(input));
  const destination = destinationOf(hostOf(url));
  const method = (init?.method ?? (typeof input === 'object' && 'method' in input ? input.method : 'GET')).toUpperCase();
  const route = (destination === 'node' ? rpcMethod(init?.body) : undefined) ?? routeOf(url);
  const release = await turn(destination);
  const made = row(destination, 'http', method, route, sizeOf(init?.body));
  const started = performance.now();
  try {
    const response = await fetchPlain(input, init);
    made.status = String(response.status);
    if (response.body === null || response.status < 200) {
      made.ms = performance.now() - started;
      release();
      return response;
    }
    const [mine, theirs] = response.body.tee();
    void (async () => {
      try {
        for await (const chunk of mine) made.bytesDown += chunk.byteLength;
      } catch {
        made.status = `${made.status}, cut`;
      } finally {
        made.ms = performance.now() - started;
        release();
      }
    })();
    const seen = new Response(theirs, { status: response.status, statusText: response.statusText, headers: response.headers });
    Object.defineProperty(seen, 'url', { value: response.url });
    Object.defineProperty(seen, 'type', { value: response.type });
    return seen;
  } catch (error) {
    release();
    made.ms = performance.now() - started;
    made.status = `failed: ${error instanceof Error ? error.name : 'error'}`;
    throw error;
  }
};

// ----------------------------------------------------------------------------------------------------------- sockets

const PlainSocket = globalThis.WebSocket;
globalThis.WebSocket = class extends PlainSocket {
  readonly #destination: Destination;
  readonly #rows = new Map<string, CallRow>();
  constructor(url: string | URL, protocols?: string | string[]) {
    super(url, protocols);
    const parsedUrl = new URL(url);
    this.#destination = destinationOf(hostOf(parsedUrl));
    const made = row(this.#destination, 'socket', 'OPEN', routeOf(parsedUrl), 0);
    const started = performance.now();
    this.addEventListener('open', () => (made.status = 'open'));
    this.addEventListener('message', (event) => {
      made.messagesDown++;
      made.bytesDown += sizeOf(event.data);
    });
    this.addEventListener('close', () => {
      made.status = 'closed';
      made.ms = performance.now() - started;
    });
  }
  override send(data: Parameters<WebSocket['send']>[0]): void {
    const [method, route] = messageRoute(this.#destination, data);
    const held = this.#rows.get(`${method} ${route}`);
    if (held === undefined) {
      const made = row(this.#destination, 'message', method, route, sizeOf(data));
      made.status = 'sent 1';
      this.#rows.set(`${method} ${route}`, made);
    } else {
      held.bytesUp += sizeOf(data);
      held.status = `sent ${Number(held.status.slice(5)) + 1}`;
    }
    super.send(data);
  }
};

// ------------------------------------------------------------------------------------------------------------ reading

/** Names what the run is doing, for the rows that follow. */
export const setStep = (name: string): void => {
  step = name;
};

export const callReport = (): CallReport => {
  const sums: Partial<Record<Destination, { up: number; down: number }>> = structuredClone(wire);
  for (const { socket, destination } of open) {
    const sum = (sums[destination] ??= { up: 0, down: 0 });
    sum.up += socket.bytesWritten;
    sum.down += socket.bytesRead;
  }
  return { rows, attempts: { ...attempts }, refused: { ...refused }, wire: sums };
};
