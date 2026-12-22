// UmbraDB goes away and comes back, behind a proxy: the wallet must read not synced within 30 s, and synced again after.
//   UMBRA_URL=http://127.0.0.1:10860 node src/launch.ts recovery [cut|silent]
// The instance itself is never touched. Prints one line of times.
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type { FacadeState } from '@midnightntwrk/wallet-sdk';
import * as rx from 'rxjs';
import { callReport, setStep } from '../calls/log.ts';
import { callSummary } from '../calls/summary.ts';
import { networks } from '../wallet/networks.ts';
import { openWallet } from '../wallet/index.ts';

const how = process.argv[2] === 'silent' ? 'silent' : 'cut';
const front = new URL(process.env['UMBRA_URL'] ?? '');
const behind = new URL(networks[process.env['UMBRA_NETWORK'] === 'localnet' ? 'localnet' : 'preprod'].umbradbUrl);
const proxy = fork(fileURLToPath(new URL('../proxy.ts', import.meta.url)), [front.port, behind.port], {
  execArgv: ['--no-warnings'],
});
const proxyIs = (mode: string): Promise<void> =>
  new Promise((resolve) => {
    const heard = (message: unknown): void => {
      if ((message as { mode?: string }).mode !== mode) return;
      proxy.off('message', heard);
      resolve();
    };
    proxy.on('message', heard);
  });
await proxyIs('open');

const { wallet } = await openWallet();
const when = async (test: (state: FacadeState) => boolean, limitMs: number): Promise<number | undefined> => {
  const started = performance.now();
  const met = await rx.firstValueFrom(
    wallet.facade.state().pipe(
      rx.filter(test),
      rx.map(() => true),
      rx.timeout({ first: limitMs, with: () => rx.of(false) }),
    ),
  );
  return met ? Math.round(performance.now() - started) : undefined;
};
const flips: { readonly step: string; readonly atMs: number; readonly synced: boolean; readonly behind: string }[] = [];
/** The parts that hold the wallet back, for the report. */
const behindOf = (state: FacadeState): string =>
  (['shielded', 'unshielded', 'dust'] as const)
    .filter((part) => !state[part].progress.isCompleteWithin(BigInt(0)) || !state[part].progress.isConnected)
    .map((part) => `${part}${state[part].progress.isConnected ? '' : ' (not connected)'}`)
    .join(', ');
let step = 'first sync';
const next = (name: string): void => {
  step = name;
  setStep(name);
};
const watching = wallet.facade
  .state()
  .pipe(
    rx.distinctUntilChanged((before, now) => before.isSynced === now.isSynced),
  )
  .subscribe((state) =>
    flips.push({ step, atMs: Math.round(performance.now()), synced: state.isSynced, behind: behindOf(state) }),
  );

const ms: Record<string, number | undefined> = {};
next('first sync');
await wallet.facade.start(wallet.seeds);
ms['firstSync'] = await when((state) => state.isSynced, 60_000);
next('away');
proxy.send(how);
await proxyIs(how);
ms['notSyncedAfter'] = await when((state) => !state.isSynced, 45_000);
next('back');
proxy.send('open');
await proxyIs('open');
ms['syncedAgainAfter'] = await when((state) => state.isSynced, 60_000);
next('after');
await new Promise((resolve) => setTimeout(resolve, 5_000));
const stayed = flips.at(-1)?.synced === true;
const calls = callSummary(callReport());
watching.unsubscribe();
await wallet.stop();
proxy.disconnect();
const passed =
  ms['firstSync'] !== undefined && (ms['notSyncedAfter'] ?? Infinity) <= 32_000 && ms['syncedAgainAfter'] !== undefined && stayed;
console.log(
  JSON.stringify({
    how, passed, ms, flips,
    privateReads: calls.table.filter((line) => line.call.startsWith('POST')).map((line) => [line.step, line.call, line.count]),
    unlabelled: calls.unlabelled, foreign: calls.foreign, lines: (wallet.details() as { readonly lines?: unknown }).lines,
  }),
);
process.exitCode = passed ? 0 : 1;
