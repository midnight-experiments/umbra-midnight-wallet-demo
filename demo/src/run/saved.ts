// A saved wallet on the test chain only: loaded after a gap in which nothing of it came, and after one in which coins of
// both kinds came; then held against a new wallet of the same seed. And two values that must be refused.
//   UMBRA_NETWORK=localnet UMBRA_LABEL=saved node src/launch.ts saved
import { writeFileSync } from 'node:fs';
import { callReport, setStep } from '../calls/log.ts';
import { callSummary } from '../calls/summary.ts';
import { json } from '../json.ts';
import { type FacadeState, night, sendShielded, sendUnshielded, waitFor } from '../wallet/act.ts';
import { openWallet } from '../wallet/index.ts';
import { seedsFromFile } from '../wallet/keys.ts';
import { snapshotOf } from '../wallet/snapshot.ts';
import type { HarnessWallet } from '../wallet/types.ts';

if (process.env['UMBRA_NETWORK'] !== 'localnet') throw new Error('this run sends transactions: only UMBRA_NETWORK=localnet');
const label = process.env['UMBRA_LABEL'] ?? 'saved';
const file = 'state/localnet/saved.seed';
writeFileSync(file, Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('hex'), { mode: 0o600 });
const NIGHT = 7_000_000n;
const TOKENS = 300n;

const opened = async (step: string, name: string, seedFile: string, saved?: Uint8Array) => {
  setStep(step);
  const { wallet } = await openWallet(seedsFromFile(name, seedFile), saved);
  const started = performance.now();
  await wallet.facade.start(wallet.seeds);
  await waitFor(wallet, `${step}: synced`, (state) => state.isSynced);
  return { wallet, syncedMs: Math.round(performance.now() - started) };
};
const passes = (wallet: HarnessWallet): number => (wallet.details() as { privateCalls: readonly unknown[] }).privateCalls.length;
const held = (state: FacadeState, type: string, part: 'shielded' | 'unshielded'): bigint => state[part].balances[type] ?? 0n;
const plain = (...parts: readonly unknown[]): string => parts.map(String).join('|');
const checks: Record<string, boolean> = {};
const figures: Record<string, number> = {};

const { wallet: g } = await opened('G syncs', 'genesis', 'state/localnet/genesis.seed');
const gState = await waitFor(g, 'G holds a token', (state) => Object.keys(state.shielded.balances).length > 0);
const token = Object.keys(gState.shielded.balances).find((type) => (gState.shielded.balances[type] ?? 0n) > 10_000n) ?? '';
const first = (await opened('W syncs', 'W', file)).wallet;
const toNight = await first.facade.unshielded.getAddress();
const toShielded = await first.facade.shielded.getAddress();
const send = async (): Promise<void> => {
  for (const [part, pay] of [
    ['unshielded', () => sendUnshielded(g, toNight, night, NIGHT)],
    ['shielded', () => sendShielded(g, toShielded, token, TOKENS)],
  ] as const) {
    setStep(`G sends, ${part}`);
    await waitFor(g, 'G has nothing on its way', (state) => state.isSynced && state.dust.pendingCoins.length === 0);
    await pay();
  }
  await waitFor(g, 'G sees both', (state) => state.isSynced && state.dust.pendingCoins.length + state.shielded.pendingCoins.length === 0);
};

await send();
await waitFor(first, 'W has both', (state) => state.isSynced && held(state, night, 'unshielded') === NIGHT && held(state, token, 'shielded') === TOKENS);
setStep('W is saved');
const saved = (await first.save?.()) ?? new Uint8Array();
figures['savedBytes'] = saved.length;
await first.stop();

await new Promise((resolve) => setTimeout(resolve, 20_000));
const quiet = await opened('W is loaded, nothing came', 'W', file, saved);
figures['quietSyncedMs'] = quiet.syncedMs;
checks['nothing came: no private call'] = passes(quiet.wallet) === 0;
const same = await waitFor(quiet.wallet, 'W', (state) => state.isSynced);
checks['nothing came: the balances of the save'] = held(same, night, 'unshielded') === NIGHT && held(same, token, 'shielded') === TOKENS;
await quiet.wallet.stop();

// Nothing of W runs while these are sent.
await send();
const moved = await opened('W is loaded, coins came', 'W', file, saved);
const all = (state: FacadeState): boolean =>
  state.isSynced && held(state, night, 'unshielded') === 2n * NIGHT && held(state, token, 'shielded') === 2n * TOKENS;
await waitFor(moved.wallet, 'W has what came meanwhile', all);
figures['movedSyncedMs'] = moved.syncedMs;
figures['movedPrivateCalls'] = passes(moved.wallet);
checks['coins came: read privately'] = passes(moved.wallet) > 0;
const fresh = await opened('a new W', 'W', file);
const freshState = await waitFor(fresh.wallet, 'the new W has the same', all);
const dustAt = new Date();
const compared = async (wallet: HarnessWallet, state: FacadeState) => {
  const { balances, coins } = await snapshotOf(wallet, state, dustAt, plain);
  return json({ balances, coins });
};
checks['coins came: equal to a new wallet of the seed'] =
  (await compared(moved.wallet, await waitFor(moved.wallet, 'W', all))) === (await compared(fresh.wallet, freshState));
await Promise.all([moved.wallet.stop(), fresh.wallet.stop()]);

const refusal = async (step: string, value: Uint8Array): Promise<string> => {
  setStep(step);
  return openWallet(seedsFromFile('W', file), value).then(
    async ({ wallet }) => (await wallet.stop(), 'taken'),
    (error: unknown) => (error instanceof Error ? `${error.name}: ${error.message}` : String(error)),
  );
};
const damaged = saved.slice();
damaged[Math.floor(damaged.length / 2)] = (damaged[Math.floor(damaged.length / 2)] ?? 0) ^ 1;
const refusals = {
  damaged: await refusal('a damaged value', damaged),
  plain: await refusal('a plain snapshot', new TextEncoder().encode('{"publicKeys":{},"state":"","networkId":"undeployed"}')),
};
checks['a damaged value is refused'] = refusals.damaged.startsWith('UmbraDb.Envelope');
checks['a plain snapshot is refused'] = refusals.plain.startsWith('UmbraDb.Envelope');
await g.stop();
const { foreign, unlabelled } = callSummary(callReport());
const passed = Object.values(checks).every(Boolean) && foreign === 0 && unlabelled === 0;
const report = { label, at: new Date().toISOString(), passed, checks, figures, refusals, foreign, unlabelled };
writeFileSync(`reports/${label}.json`, `${JSON.stringify(report, undefined, 1)}\n`);
console.log(JSON.stringify(report, undefined, 1));
process.exitCode = passed ? 0 : 1;
