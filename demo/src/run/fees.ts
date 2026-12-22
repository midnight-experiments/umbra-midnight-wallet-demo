// Pays a fee from an old Dust state, on the test chain only:
//   UMBRA_NETWORK=localnet UMBRA_SEED_FILE=state/localnet/genesis-2.seed UMBRA_LABEL=fees-12 node src/launch.ts fees 12
// The wallet is left alone for the given minutes, then sends NIGHT to itself with the usual lifetime of one hour. While
// its last Dust pass is at most about two hours old, the fee is dated at that pass and nothing is read before the spend;
// an older one is read first, by one Dust pass. Left alone for ten minutes more, it sends with a lifetime five minutes
// inside the grace period, which a ten-minute-old state does not cover: one Dust pass, then the spend. A lifetime past the
// grace period is refused, with nothing reserved. Writes `reports/<UMBRA_LABEL>.json`.
import { mkdirSync, writeFileSync } from 'node:fs';
import { callReport, setStep } from '../calls/log.ts';
import { callSummary } from '../calls/summary.ts';
import { json } from '../json.ts';
import { type FacadeState, night, waitFor } from '../wallet/act.ts';
import { openWallet } from '../wallet/index.ts';

if (process.env['UMBRA_NETWORK'] !== 'localnet') throw new Error('this run sends transactions: only UMBRA_NETWORK=localnet');
const minutes = Number(process.argv[2] ?? '12');
const label = process.env['UMBRA_LABEL'] ?? `fees-${minutes}`;
const graceMinutes = 180;

setStep('first sync');
const { wallet } = await openWallet();
const passes = (): readonly string[] =>
  (wallet.details() as { readonly lines: readonly string[] }).lines.filter((line) => /dust pass at height/.test(line));
const privateCalls = (): number => (wallet.details() as { readonly privateCalls: readonly unknown[] }).privateCalls.length;
const settled = (state: FacadeState): boolean =>
  state.isSynced && state.shielded.pendingCoins.length + state.unshielded.pendingCoins.length + state.dust.pendingCoins.length === 0;

await wallet.facade.start(wallet.seeds);
await waitFor(wallet, 'the first sync', settled);
const me = await wallet.facade.unshielded.getAddress();

const pay = async (name: string, lifetimeMinutes: number, readsFirst: boolean) => {
  setStep(name);
  const before = await waitFor(wallet, 'a settled state', settled);
  const [calls, dust] = [privateCalls(), passes().length];
  const started = performance.now();
  const recipe = await wallet.facade.transferTransaction(
    [{ type: 'unshielded', outputs: [{ amount: 1_000_000n, type: night, receiverAddress: me }] }],
    { ttl: new Date(Date.now() + lifetimeMinutes * 60_000) },
  );
  const builtMs = Math.round(performance.now() - started);
  const [callsToBuild, passesToBuild] = [privateCalls() - calls, passes().length - dust];
  const transaction = await wallet.facade.finalizeRecipe(await wallet.facade.signRecipe(recipe, wallet.keystore.signDataAsync));
  const callsToProve = privateCalls() - calls;
  const identifier = await wallet.facade.submitTransaction(transaction);
  const after = await waitFor(wallet, 'the payment, nothing reserved', (state) => settled(state) && passes().length > dust + passesToBuild);
  let status = 'missing';
  for (let tries = 0; tries < 60 && status !== 'finalized'; tries++) {
    const entry = (await wallet.facade.getAllFromTxHistory()).find(({ identifiers }) => identifiers.includes(identifier));
    status = entry !== undefined && 'lifecycle' in entry ? entry.lifecycle.status : 'missing';
    if (status !== 'finalized') await new Promise((resolve) => setTimeout(resolve, 500));
  }
  const checks = {
    confirmed: status === 'finalized',
    'NIGHT unchanged': before.unshielded.balances[night] === after.unshielded.balances[night],
    [readsFirst ? 'one Dust pass before the spend' : 'no private call before the spend']: readsFirst
      ? passesToBuild === 1 && callsToProve === callsToBuild
      : callsToProve === 0,
  };
  const step = { name, lifetimeMinutes, builtMs, callsToBuild, passesToBuild, checks, ok: Object.values(checks).every(Boolean) };
  console.log(JSON.stringify(step));
  return step;
};

const leaveAlone = async (leftMinutes: number): Promise<{ readonly ageMinutes: number; readonly quiet: boolean }> => {
  setStep('left alone');
  const [calls, dust, since] = [privateCalls(), passes().length, Date.now()];
  await new Promise((resolve) => setTimeout(resolve, leftMinutes * 60_000));
  const quiet = privateCalls() === calls && passes().length === dust;
  const ageMinutes = Math.round((Date.now() - since) / 6_000) / 10;
  console.log(JSON.stringify({ ageMinutes, 'no private call while left alone': quiet }));
  return { ageMinutes, quiet };
};

const first = await leaveAlone(minutes);
const steps = [await pay(`a fee from a Dust state ${first.ageMinutes} minutes old`, 60, first.ageMinutes + 60 > graceMinutes)];
const second = await leaveAlone(10);
steps.push(await pay('a lifetime of 175 minutes from a state 10 minutes old', graceMinutes - 5, true));
const refused = await wallet.facade
  .transferTransaction([{ type: 'unshielded', outputs: [{ amount: 1_000_000n, type: night, receiverAddress: me }] }], {
    ttl: new Date(Date.now() + (graceMinutes + 10) * 60_000),
  })
  .then(() => 'built', (error: unknown) => String(error).slice(0, 200));
const isRefused = refused.includes('TtlNotCovered') && settled(await waitFor(wallet, 'nothing reserved', settled));
console.log(JSON.stringify({ refused, isRefused }));
const quiet = first.quiet && second.quiet && isRefused;
const { ageMinutes } = first;
setStep('stopping');
const details = wallet.details();
await wallet.stop();
const calls = callSummary(callReport());
const passed = quiet && steps.every(({ ok }) => ok) && calls.foreign === 0 && calls.unlabelled === 0;
mkdirSync('reports', { recursive: true });
writeFileSync(`reports/${label}.json`, json({ label, at: new Date().toISOString(), passed, ageMinutes, quiet, refused, steps, details, calls }));
console.log(JSON.stringify({ passed, foreign: calls.foreign, unlabelled: calls.unlabelled }));
process.exitCode = passed ? 0 : 1;
setTimeout(() => process.exit(3), 5_000).unref();
