// How a call is named: its host, its path with the names of its query parameters, and the method of a JSON-RPC body. Used
// by the call log of Node (`log.ts`) and of the page (`../../web/calls.ts`).
import type { Destination } from './types.ts';

export const hostOf = (url: URL): string =>
  `${url.hostname}:${url.port !== '' ? url.port : /^(https|wss):$/.test(url.protocol) ? '443' : '80'}`;

export const routeOf = (url: URL): string => {
  const names = [...new Set(url.searchParams.keys())].sort().join('&');
  return names === '' ? url.pathname : `${url.pathname}?${names}`;
};

export const sizeOf = (body: unknown): number =>
  typeof body === 'string'
    ? new TextEncoder().encode(body).length
    : body instanceof ArrayBuffer || ArrayBuffer.isView(body)
      ? body.byteLength
      : 0;

/** A JSON-RPC body's method, or the methods of a batch. */
export const rpcMethod = (body: unknown): string | undefined => {
  const text = body instanceof Uint8Array ? new TextDecoder().decode(body) : body;
  if (typeof text !== 'string' || !/^\s*[[{]/.test(text) || text.length > 5_000_000) return undefined;
  try {
    const value = JSON.parse(text) as unknown;
    const methods = (Array.isArray(value) ? value : [value]).map((call) => (call as { method?: unknown } | null)?.method);
    return methods.every((method) => typeof method === 'string') ? [...new Set(methods)].join(',') : undefined;
  } catch {
    return undefined;
  }
};

/** What a message sent on a socket is: the JSON-RPC method, or its type and the topics or operation it names. */
export const messageRoute = (destination: Destination, data: unknown): readonly [method: string, route: string] => {
  if (typeof data !== 'string') return ['send', 'binary'];
  const rpc = destination === 'node' ? rpcMethod(data) : undefined;
  if (rpc !== undefined) return ['rpc', rpc];
  try {
    const value = JSON.parse(data) as { type?: unknown; topics?: unknown; payload?: { operationName?: unknown } };
    // UmbraDB's: a list of topic names, or an object from name to filter. None of either follows the heights alone.
    if (Array.isArray(value.topics) || (typeof value.topics === 'object' && value.topics !== null)) {
      const topics = Array.isArray(value.topics) ? value.topics.map(String) : Object.keys(value.topics);
      return [String(value.type ?? 'send'), topics.sort().join(',') || 'heights'];
    }
    return [String(value.type ?? 'send'), String(value.payload?.operationName ?? '')];
  } catch {
    return ['send', 'text'];
  }
};
