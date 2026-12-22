// A first sync (or, with UMBRA_SAVED, a resumed one): times, cost, values, calls. Writes `reports/<UMBRA_LABEL>.json` and
// prints a summary without a private value. UMBRA_FOLLOW_SECONDS keeps following after the sync; UMBRA_SAVE names a file
// to save the wallet to.
import { json } from '../json.ts';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus, loadavg } from 'node:os';
import { type FacadeState } from '@midnightntwrk/wallet-sdk';
import * as rx from 'rxjs';
import { callReport, setStep } from '../calls/log.ts';
import { callSummary } from '../calls/summary.ts';
import { openWallet } from '../wallet/index.ts';
import { digest } from '../wallet/digest.ts';
import { snapshotOf } from '../wallet/snapshot.ts';

const environment = (name: string): string | undefined => process.env[name] || undefined;
const label = environment('UMBRA_LABEL') ?? 'sync';
const savedFile = environment('UMBRA_SAVED');
/** The reference wallet's sync takes about 16 minutes, the package's about 11 seconds. */
const limitMs = Number(environment('UMBRA_LIMIT_SECONDS') ?? (environment('UMBRA_KIND') === 'reference' ? '3000' : '60')) * 1000;

const loadBefore = loadavg()[0];
const started = performance.now();
const since = (): number => Math.round(performance.now() - started);
const run = await openWallet(undefined, savedFile === undefined ? undefined : readFileSync(savedFile));
const openedMs = since();
const { facade, seeds } = run.wallet;

const partMs: Record<string, number> = {};
const latest: { state?: FacadeState } = {};
const watching = facade.state().subscribe((state) => {
  latest.state = state;
  for (const part of ['unshielded', 'shielded', 'dust'] as const) {
    const { progress } = state[part];
    const done = 'isStrictlyComplete' in progress && progress.isStrictlyComplete();
    if (done && partMs[part] === undefined) partMs[part] = since();
  }
});

setStep('first sync');
await facade.start(seeds);
const synced = await rx.firstValueFrom(
  facade.state().pipe(
    rx.filter((state) => state.isSynced),
    rx.timeout({ first: limitMs, with: () => rx.of(undefined) }),
  ),
);
const syncedMs = synced === undefined ? undefined : since();
const usage = process.resourceUsage();
const cost = {
  processorSeconds: Math.round((usage.userCPUTime + usage.systemCPUTime) / 1e4) / 100,
  peakMemoryMB: Math.round(usage.maxRSS / 1024),
};
const callsAtSync = callSummary(callReport());

const followSeconds = Number(environment('UMBRA_FOLLOW_SECONDS') ?? '0');
if (followSeconds > 0) {
  setStep('following');
  await new Promise((resolve) => setTimeout(resolve, followSeconds * 1000));
}

// midnight-wallet applies its blocks first and writes the history of their Dust after, from a list of what it owes. So its
// history is read once it has not changed for 30 s.
const history = { unchangedSince: performance.now(), text: '', settledMs: undefined as number | undefined };
if (run.wallet.kind === 'reference' && synced !== undefined) {
  setStep('writing its history');
  for (const waitStarted = performance.now(); performance.now() - waitStarted < 600_000; ) {
    const text = json((await facade.getAllFromTxHistory()).map(({ hash, dust, lifecycle }) => [hash, dust, lifecycle]));
    if (text !== history.text) Object.assign(history, { text, unchangedSince: performance.now() });
    else if (performance.now() - history.unchangedSince > 30_000) {
      history.settledMs = Math.round(history.unchangedSince - started);
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
  if (history.settledMs === undefined) console.error('the history was still changing after 10 minutes');
}

const state = latest.state;
if (state === undefined) throw new Error('the wallet gave no state');
const dustAt = new Date(environment('UMBRA_DUST_AT') ?? Date.now());
const snapshot = await snapshotOf(run.wallet, state, dustAt, digest);
const saveFile = environment('UMBRA_SAVE');
const saveStarted = performance.now();
if (saveFile !== undefined) {
  if (run.wallet.save === undefined) throw new Error('this kind of wallet is not saved');
  writeFileSync(saveFile, await run.wallet.save(), { mode: 0o600 });
}
const saveMs = saveFile === undefined ? undefined : Math.round(performance.now() - saveStarted);
const details = run.wallet.details();

setStep('stopping');
watching.unsubscribe();
const stopStarted = performance.now();
await run.wallet.stop();
const stopMs = Math.round(performance.now() - stopStarted);

const calls = callSummary(callReport());
const report = {
  label,
  wallet: run.name,
  kind: run.wallet.kind,
  network: run.network.networkId,
  umbradb: run.wallet.kind === 'umbradb' ? run.network.umbradbUrl : undefined,
  at: new Date().toISOString(),
  conditions: { node: process.version, processor: cpus()[0]?.model, cores: cpus().length, loadBefore },
  resumed: savedFile !== undefined,
  ms: { opened: openedMs, parts: partMs, synced: syncedMs, history: history.settledMs, save: saveMs, stop: stopMs },
  cost,
  dustAt: dustAt.toISOString(),
  snapshot,
  details,
  callsAtSync,
  calls,
};
mkdirSync('reports', { recursive: true });
writeFileSync(`reports/${label}.json`, json(report));
process.send?.({ report: label });

console.log(
  JSON.stringify(
    {
      label,
      wallet: run.name,
      kind: run.wallet.kind,
      ms: report.ms,
      cost,
      synced: snapshot.synced,
      heights: snapshot.heights,
      coins: Object.fromEntries(Object.entries(snapshot.coins).map(([part, coins]) => [part, coins.length])),
      history: snapshot.history.length,
      calls: { bytes: calls.wire, requests: calls.requests, unlabelled: calls.unlabelled, foreign: calls.foreign },
    },
    undefined,
    1,
  ),
);
process.exitCode = syncedMs === undefined ? 1 : 0;
const left = setTimeout(() => {
  console.error('the process did not end by itself within 5 s of stopping');
  process.exit(3);
}, 5_000);
left.unref();
