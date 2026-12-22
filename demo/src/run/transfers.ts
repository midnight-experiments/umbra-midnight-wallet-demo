// Milestone 1's sends, on the test chain only: a genesis wallet G and a new wallet R, both synced from UmbraDB.
//   UMBRA_NETWORK=localnet node src/launch.ts transfers
// Unshielded, shielded and NIGHT from G to R; R registers its NIGHT for Dust, pays a fee from it and sends back. After
// each send both sides are checked: balances, coins, reservations, history. Writes `reports/<UMBRA_LABEL>.json`.
import { json } from '../json.ts';
import { mkdirSync, writeFileSync } from 'node:fs';
import { callReport, setStep } from '../calls/log.ts';
import { callSummary } from '../calls/summary.ts';
import { type FacadeState, night, registerForDust, sendShielded, sendUnshielded, type Sent, waitFor } from '../wallet/act.ts';
import { openWallet } from '../wallet/index.ts';
import { seedsFromFile } from '../wallet/keys.ts';
import type { HarnessWallet } from '../wallet/types.ts';

if (process.env['UMBRA_NETWORK'] !== 'localnet') throw new Error('this run sends transactions: only UMBRA_NETWORK=localnet');
const label = process.env['UMBRA_LABEL'] ?? 'transfers';

interface Step {
  readonly step: string;
  readonly ok: boolean;
  readonly ms: Readonly<Record<string, number>>;
  readonly checks: Readonly<Record<string, boolean>>;
  readonly error?: string;
}
const steps: Step[] = [];
let failed = false;
const step = async (
  name: string,
  run: () => Promise<{ readonly ms: Readonly<Record<string, number>>; readonly checks: Readonly<Record<string, boolean>> }>,
): Promise<void> => {
  if (failed) return;
  setStep(name);
  try {
    const { ms, checks } = await run();
    const ok = Object.values(checks).every(Boolean);
    steps.push({ step: name, ok, ms, checks });
    failed ||= !ok;
  } catch (error) {
    failed = true;
    steps.push({ step: name, ok: false, ms: {}, checks: {}, error: error instanceof Error ? `${error.name}: ${error.message}` : String(error) });
  }
  console.log(JSON.stringify(steps.at(-1)));
};
const timed = async <T>(work: Promise<T>): Promise<readonly [T, number]> => {
  const started = performance.now();
  return [await work, Math.round(performance.now() - started)];
};

// R is new in every run: NIGHT sent to an address that registered before arrives registered.
writeFileSync('state/localnet/receiver.seed', Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('hex'), { mode: 0o600 });
setStep('open');
const [g, r] = await Promise.all(
  (['genesis', 'receiver'] as const).map(async (name) => (await openWallet(seedsFromFile(name, `state/localnet/${name}.seed`))).wallet),
) as [HarnessWallet, HarnessWallet];
const held = (state: FacadeState, part: 'shielded' | 'unshielded', type: string): bigint => state[part].balances[type] ?? 0n;
const settled = (state: FacadeState): boolean =>
  state.isSynced && state.shielded.pendingCoins.length + state.unshielded.pendingCoins.length + state.dust.pendingCoins.length === 0;
const now = (wallet: HarnessWallet): Promise<FacadeState> => waitFor(wallet, 'a settled state', settled);

const holdsEntry = async (wallet: HarnessWallet, identifier: string): Promise<boolean> => {
  for (let tries = 0; tries < 60; tries++) {
    const entry = (await wallet.facade.getAllFromTxHistory()).find(({ identifiers }) => identifiers.includes(identifier));
    if (entry !== undefined && 'lifecycle' in entry && entry.lifecycle.status === 'finalized') return true;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return false;
};

/** Sends, then waits until both sides show it: the receiver's amount, the sender's amount and change, no coin reserved. */
const transfer = async (
  from: HarnessWallet,
  to: HarnessWallet,
  part: 'shielded' | 'unshielded',
  type: string,
  amount: bigint,
  send: () => Promise<Sent>,
) => {
  const [before, there] = await Promise.all([now(from), now(to)]);
  const sent = await send();
  const [[seen, receiverMs], [paid, senderMs]] = await Promise.all([
    timed(waitFor(to, 'the receiver shows it', (state) => held(state, part, type) >= held(there, part, type) + amount)),
    timed(waitFor(from, 'the sender shows it, nothing reserved', (state) => settled(state) && held(state, part, type) <= held(before, part, type) - amount)),
  ]);
  const [senderEntry, receiverEntry] = await Promise.all([holdsEntry(from, sent.identifier), holdsEntry(to, sent.identifier)]);
  return {
    ms: { ...sent.ms, receiver: receiverMs, sender: senderMs },
    checks: {
      'receiver got the amount': held(seen, part, type) === held(there, part, type) + amount,
      'sender paid the amount': held(paid, part, type) === held(before, part, type) - amount,
      'sender paid a fee in Dust': paid.dust.totalCoins.length > 0,
      'sender has the entry': senderEntry,
      'receiver has the entry': receiverEntry,
    },
  };
};

const starting: { state?: FacadeState } = {};
await step('first sync', async () => {
  await Promise.all([g.facade.start(g.seeds), r.facade.start(r.seeds)]);
  const [[state, gMs], [, rMs]] = await Promise.all([
    timed(waitFor(g, 'G synced', (held) => held.isSynced)),
    timed(waitFor(r, 'R synced', (held) => held.isSynced)),
  ]);
  starting.state = state;
  return {
    ms: { g: gMs, r: rMs },
    checks: { 'G owns NIGHT': held(state, 'unshielded', night) > 0n, 'G owns Dust': state.dust.availableCoins.length > 0 },
  };
});
const tokens = starting.state;
const unshieldedToken = Object.keys(tokens?.unshielded.balances ?? {}).find((type) => type !== night);
const shieldedToken = Object.keys(tokens?.shielded.balances ?? {}).find((type) => (tokens?.shielded.balances[type] ?? 0n) > 1_000n);
console.log(JSON.stringify({ tokens: { unshielded: Object.keys(tokens?.unshielded.balances ?? {}).length, shielded: Object.keys(tokens?.shielded.balances ?? {}).length } }));

const rAddress = await r.facade.unshielded.getAddress();
const gAddress = await g.facade.unshielded.getAddress();
await step('NIGHT, G to R', () => transfer(g, r, 'unshielded', night, 50_000_000_000n, () => sendUnshielded(g, rAddress, night, 50_000_000_000n)));
if (unshieldedToken !== undefined)
  await step('unshielded token, G to R', () => transfer(g, r, 'unshielded', unshieldedToken, 1_000n, () => sendUnshielded(g, rAddress, unshieldedToken, 1_000n)));
if (shieldedToken !== undefined)
  await step('shielded token, G to R', async () =>
    transfer(g, r, 'shielded', shieldedToken, 1_000n, async () => sendShielded(g, await r.facade.shielded.getAddress(), shieldedToken, 1_000n)));
await step('R registers its NIGHT for Dust', async () => {
  const sent = await registerForDust(r);
  const [state, shownMs] = await timed(waitFor(r, 'R holds Dust', (held) => settled(held) && held.dust.availableCoins.length > 0));
  return {
    ms: { ...sent.ms, shown: shownMs },
    checks: {
      'NIGHT reads registered': state.unshielded.availableCoins.filter(({ utxo }) => utxo.type === night).every(({ meta }) => meta.registeredForDustGeneration),
      'R has the entry': await holdsEntry(r, sent.identifier),
    },
  };
});
await step('NIGHT, R to G, paid from the new Dust', () => transfer(r, g, 'unshielded', night, 1_000_000n, () => sendUnshielded(r, gAddress, night, 1_000_000n)));
if (shieldedToken !== undefined)
  await step('shielded token, R to G', async () =>
    transfer(r, g, 'shielded', shieldedToken, 400n, async () => sendShielded(r, await g.facade.shielded.getAddress(), shieldedToken, 400n)));

setStep('stopping');
const [stopped, stopMs] = await timed(Promise.all([g.stop(), r.stop()]).then(() => true));
const calls = callSummary(callReport());
const report = { label, at: new Date().toISOString(), passed: !failed, steps, stopped, stopMs, details: [g.details(), r.details()], calls };
mkdirSync('reports', { recursive: true });
writeFileSync(`reports/${label}.json`, json(report));
console.log(JSON.stringify({ passed: !failed, steps: steps.map(({ step, ok }) => `${ok ? 'ok' : 'FAILED'} ${step}`), stopMs, attempts: calls.attempts, unlabelled: calls.unlabelled, foreign: calls.foreign }, undefined, 1));
process.exitCode = failed || calls.foreign > 0 || calls.unlabelled > 0 ? 1 : 0;
setTimeout(() => process.exit(3), 5_000).unref();
