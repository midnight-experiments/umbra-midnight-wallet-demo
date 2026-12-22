// Counts the Dust spends of each Midnight transaction of a Preprod block, with the Dust they pay, read from the public node:
//   node chain-spends.mjs <height> …
import { createRequire } from 'node:module';
const require = createRequire(new URL('../midnight-wallet/packages/dust-wallet/package.json', import.meta.url));
const ledger = await import(require.resolve('@midnightntwrk/ledger-v9'));
const rpc = async (method, params) => (await (await fetch('https://rpc.preprod.shielded.tools', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: 1, jsonrpc: '2.0', method, params }) })).json()).result;
for (const height of process.argv.slice(2).map(Number)) {
  const { block } = await rpc('chain_getBlock', [await rpc('chain_getBlockHash', [height])]);
  for (const hex of block.extrinsics) {
    const bytes = Buffer.from(hex.slice(2), 'hex');
    const at = bytes.indexOf('midnight:transaction');
    if (at < 0) continue;
    const tx = ledger.Transaction.deserialize('signature', 'proof', 'binding', bytes.subarray(at));
    const spends = [...(tx.intents?.values() ?? [])].map((i) => i.dustActions?.spends.map(({ vFee }) => vFee) ?? []);
    const sum = spends.flat().reduce((a, b) => a + b, 0n);
    console.log(height, tx.transactionHash?.().slice(0, 12), 'Dust spends', spends.map((s) => s.length), 'vFee', spends.flat().map(String), 'sum', String(sum));
  }
}
