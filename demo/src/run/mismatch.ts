// Test chain only: G puts an output on the chain whose ciphertext R can decrypt but whose coin is not R's.
//   UMBRA_NETWORK=localnet node src/launch.ts mismatch
// The commitment is made for G's coin public key and the ciphertext for R's encryption public key, by the ledger package's
// own `ZswapOutput.new`. Then: does the node take it, what does R's wallet do, and when does R see an honest payment.
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { json } from '../json.ts';
import { waitFor } from '../wallet/act.ts';
import { openWallet } from '../wallet/index.ts';
import { seedsFromFile } from '../wallet/keys.ts';
import type { HarnessWallet } from '../wallet/types.ts';

if (process.env['UMBRA_NETWORK'] !== 'localnet') throw new Error('this run sends transactions: only UMBRA_NETWORK=localnet');
const require = createRequire(new URL('../../../midnight-wallet/packages/shielded-wallet/package.json', import.meta.url));
const ledger = await import(require.resolve('@midnightntwrk/ledger-v9'));
const started = performance.now();
const events: unknown[] = [];
const note = (what: string, more: object = {}): void => {
  const event = { s: Math.round((performance.now() - started) / 100) / 10, what, ...more };
  events.push(event);
  console.log(JSON.stringify(event));
};

const file = 'state/localnet/mismatch.seed';
writeFileSync(file, Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('hex'), { mode: 0o600 });
const [g, r] = [(await openWallet(seedsFromFile('genesis', 'state/localnet/genesis.seed'))).wallet, (await openWallet(seedsFromFile('receiver', file))).wallet];
await Promise.all([g.facade.start(g.seeds), r.facade.start(r.seeds)]);
const [held] = await Promise.all([waitFor(g, 'G synced', (s) => s.isSynced), waitFor(r, 'R synced', (s) => s.isSynced)]);
note('both synced');
const type = Object.keys(held.shielded.balances).find((t) => (held.shielded.balances[t] ?? 0n) > 10_000n);
if (type === undefined) throw new Error('G holds no shielded token');

let last = '';
let unsynced = 0;
let unsyncedAtPayment = 0;
const watch = r.facade.state().subscribe((state) => {
  const seen = { isSynced: state.isSynced, balance: String(state.shielded.balances[type] ?? 0n), progress: (state.shielded as { progress?: unknown }).progress };
  const text = json(seen);
  if (text !== last) note('R', JSON.parse(text) as object);
  if (text !== last && !state.isSynced) unsynced += 1;
  last = text;
});
/** One transaction with two outputs R can decrypt: `bad`, whose commitment is for G, and `good`, an honest payment. */
const submit = async (from: HarnessWallet, to: HarnessWallet, bad: bigint, good: bigint): Promise<void> => {
  const [own, other] = await Promise.all([from.facade.shielded.getAddress(), to.facade.shielded.getAddress()]);
  const offerOf = (value: bigint, coinPublicKey: string) => {
    const output = ledger.ZswapOutput.new(ledger.createShieldedCoinInfo(type, value), 0, coinPublicKey, other.encryptionPublicKeyString());
    return ledger.ZswapOffer.fromOutput(output, type, value);
  };
  const offer = offerOf(bad, own.coinPublicKeyString()).merge(offerOf(good, other.coinPublicKeyString()));
  const transaction = ledger.Transaction.fromParts('undeployed', offer).serialize();
  const recipe = await from.facade.balanceUnprovenTransaction(from.facade.adoptTransaction(transaction, 'Unproven'), {
    ttl: new Date(Date.now() + 3_600_000),
  });
  const finalized = await from.facade.finalizeRecipe(await from.facade.signRecipe(recipe, from.keystore.signDataAsync));
  note('the node took the transaction into a block', { identifier: await from.facade.submitTransaction(finalized) });
};

let error: string | undefined;
try {
  await submit(g, r, 5_000n, 200n);
  const at = performance.now();
  await waitFor(r, 'R shows the honest payment', (state) => (state.shielded.balances[type] ?? 0n) >= 200n, 200_000);
  note('R shows the honest payment', { afterS: Math.round((performance.now() - at) / 100) / 10 });
  await waitFor(r, 'R synced', (state) => state.isSynced, 60_000);
  unsyncedAtPayment = unsynced;
  note('R synced');
  // The two later tries, 30 s apart: R has to stay synced through both.
  await new Promise((resolve) => setTimeout(resolve, 75_000));
  note('two tries later', { unsyncedSince: unsynced - unsyncedAtPayment });
} catch (cause) {
  error = cause instanceof Error ? `${cause.name}: ${cause.message}` : String(cause);
  note('stopped', { error });
}
watch.unsubscribe();
note('details of R', JSON.parse(json(r.details() ?? {})) as object);
await Promise.all([g.stop(), r.stop()]);
mkdirSync('reports', { recursive: true });
writeFileSync('reports/mismatch.json', json({ at: new Date().toISOString(), events, error }));
process.exitCode = error === undefined ? 0 : 1;
setTimeout(() => process.exit(3), 5_000).unref();
