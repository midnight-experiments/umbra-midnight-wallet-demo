// Opens and closes a connection to each local UmbraDB with that network's public node, no wallet: what `connect` reads,
// how long it takes, and that a wrong pairing is refused with its code.
import { callReport } from '../calls/log.ts';
import { callSummary } from '../calls/summary.ts';

const { connectOn } = (await import('../../../midnight-wallet/packages/umbradb-sync/dist/wiring/connect.js' as string)) as any;
const { nodePlatform } = (await import('../../../midnight-wallet/packages/umbradb-sync/dist/platform/node.js' as string)) as any;
const connect = connectOn(nodePlatform);
const node = 'https://rpc.preprod.shielded.tools';
const tries: Record<string, object> = {
  preprod: { umbradbUrl: 'http://127.0.0.1:10620', nodeRpcUrl: node, networkId: 'preprod' },
  'another chain': { umbradbUrl: 'http://127.0.0.1:10550', nodeRpcUrl: node, networkId: 'preprod' },
  'another networkId': { umbradbUrl: 'http://127.0.0.1:10620', nodeRpcUrl: node, networkId: 'preview' },
  'ledger 9 later': { umbradbUrl: 'http://127.0.0.1:10620', nodeRpcUrl: node, networkId: 'preprod', ledger9From: 3_000_000n },
  'UmbraDB down': { umbradbUrl: 'http://127.0.0.1:10899', nodeRpcUrl: node, networkId: 'preprod' },
  'node down': { umbradbUrl: 'http://127.0.0.1:10620', nodeRpcUrl: 'http://127.0.0.1:10898', networkId: 'preprod' },
};
for (const [name, options] of Object.entries(tries)) {
  const started = performance.now();
  try {
    const connection = await connect({ ledger9From: 2_000_000n, onLog: (line: string) => console.log('  log', line), ...options });
    const ms = Math.round(performance.now() - started);
    const { height } = await connection.node.finalized();
    console.log(name, { ms, head: connection.head.height, node: height, era: connection.eraFirstHeight, ttl: connection.globalTtlSeconds, rootTtl: connection.shieldedRootTtlSeconds });
    await connection.close();
  } catch (error) {
    console.log(name, (error as any).code, (error as Error).message, Math.round(performance.now() - started), 'ms');
  }
}
const calls = callSummary(callReport());
for (const row of calls.table) console.log(row.destination, row.call, '|', row.tells, row.count);
console.log({ unlabelled: calls.unlabelled, attempts: calls.attempts, foreign: calls.foreign });
