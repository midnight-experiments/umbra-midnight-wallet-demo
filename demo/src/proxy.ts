// A TCP proxy in front of UmbraDB that a run can cut and restore, so UmbraDB "goes away" while the instance runs on:
//   node src/proxy.ts <port> <upstream port>
// It starts open. On its IPC channel or standard input: `cut` closes every connection and refuses new ones, `silent` keeps
// connections and passes no byte, `open` serves again.
import { createServer, connect, type Socket } from 'node:net';
import { createInterface } from 'node:readline';

const [port, upstream] = process.argv.slice(2).map(Number);
if (!port || !upstream) throw new Error('usage: proxy.ts <port> <upstream port>');
const pairs = new Set<readonly [Socket, Socket]>();
let mode: 'open' | 'cut' | 'silent' = 'open';

const server = createServer((client) => {
  if (mode === 'cut') return void client.resetAndDestroy();
  const far = connect(upstream, '127.0.0.1');
  const pair = [client, far] as const;
  pairs.add(pair);
  for (const [from, to] of [pair, [far, client] as const]) {
    from.on('data', (bytes) => {
      if (mode !== 'silent') to.write(bytes);
    });
    from.on('error', () => undefined);
    from.on('close', () => {
      pairs.delete(pair);
      to.destroy();
    });
  }
});
const set = (next: unknown): void => {
  if (next !== 'open' && next !== 'cut' && next !== 'silent') return;
  mode = next;
  // A connection that lost bytes cannot go on: both ends start again.
  if (mode !== 'silent') for (const [client] of pairs) client.resetAndDestroy();
  process.send?.({ mode });
};
process.on('message', set);
process.on('disconnect', () => process.exit(0));
if (process.send === undefined) createInterface({ input: process.stdin }).on('line', (line) => set(line.trim()));
server.listen(port, '127.0.0.1', () => process.send?.({ mode }));
