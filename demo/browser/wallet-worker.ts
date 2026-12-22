// The whole wallet in a dedicated worker: a first sync, a while of following, a save into the browser's store, a restore
// from it, and on the test chain one send. The seed is the test chain's public one, or random: an empty wallet.
import './node-buffer.ts';
import { type FacadeState, WalletSeeds } from '@midnightntwrk/wallet-sdk';
import { openWalletStore } from '@midnightntwrk/wallet-sdk-umbradb-sync';
import { night, sendUnshielded, waitFor } from '../src/wallet/act.ts';
import type { Network } from '../src/wallet/networks.ts';
import { snapshotOf } from '../src/wallet/snapshot.ts';
import type { HarnessWallet } from '../src/wallet/types.ts';
import { umbradbWallet } from '../src/wallet/umbradb.ts';

interface Query {
  readonly network?: 'preprod' | 'localnet';
  readonly wallet?: 'genesis' | 'empty';
  readonly scan?: 'gpu' | 'cpu';
  readonly send?: '1';
  readonly dustAt?: string;
}
const refused: string[] = [];
self.addEventListener('securitypolicyviolation', (event) => {
  const { blockedURI, violatedDirective } = event as SecurityPolicyViolationEvent;
  refused.push(`${violatedDirective} ${blockedURI}`);
});
const say = (line: string): void => self.postMessage({ line });
const plain = (...parts: readonly unknown[]): string => parts.map(String).join('|');

const run = async (query: Query): Promise<unknown> => {
  const page = `${self.location.origin}/${query.network ?? 'localnet'}`;
  const network: Network = {
    networkId: query.network === 'preprod' ? 'preprod' : 'undeployed',
    umbradbUrl: `${page}/umbradb`,
    nodeHttpUrl: `${page}/node`,
    nodeWsUrl: `${page.replace(/^http/, 'ws')}/node`,
    proverUrl: self.location.origin,
  };
  const master = query.wallet === 'genesis' ? Uint8Array.from({ length: 32 }, (_, i) => (i === 31 ? 1 : 0)) : crypto.getRandomValues(new Uint8Array(32));
  const seeds = WalletSeeds.fromMasterSeed(master);
  const dustAt = new Date(query.dustAt ?? Date.now());
  const options = { webGpuScan: query.scan !== 'cpu', onLog: say };
  const timed = async <T>(work: Promise<T>): Promise<readonly [T, number]> => {
    const started = performance.now();
    return [await work, Math.round(performance.now() - started)];
  };
  const synced = async (wallet: HarnessWallet): Promise<readonly [FacadeState, number]> => {
    const waiting = timed(waitFor(wallet, 'synced', (state) => state.isSynced, 120_000));
    await wallet.facade.start(seeds);
    return waiting;
  };

  const [first, openMs] = await timed(umbradbWallet(network, seeds, undefined, options));
  const [state, firstSyncMs] = await synced(first);
  say(`first sync ${firstSyncMs} ms`);
  const snapshot = await snapshotOf(first, state, dustAt, plain);
  const details = first.details() as { readonly privateCalls: readonly unknown[]; readonly told: unknown; readonly lines: readonly string[] };

  const sent: Record<string, unknown> = {};
  if (query.send === '1' && query.network !== 'preprod') {
    const before = state.unshielded.balances[night] ?? 0n;
    const own = await first.facade.unshielded.getAddress();
    const { ms } = await sendUnshielded(first, own, night, 1_000_000n);
    const [after, confirmedMs] = await timed(
      waitFor(first, 'the transfer to itself', (held) => held.isSynced && held.unshielded.pendingCoins.length === 0 && held.dust.pendingCoins.length === 0 && held.unshielded.availableCoins.some(({ utxo }) => utxo.type === night && utxo.value === 1_000_000n)),
    );
    Object.assign(sent, { ms, confirmedMs, sameBalance: after.unshielded.balances[night] === before });
    say(`sent and shown after ${confirmedMs} ms`);
  }

  const store = await openWalletStore('umbradb-sync-demo');
  const [saved, saveMs] = await timed((first.save as () => Promise<Uint8Array>)());
  await store.put('wallet', saved);
  const held = await waitFor(first, 'a state', () => true);
  const atSave = await snapshotOf(first, held, dustAt, plain);
  const [, stopMs] = await timed(first.stop());
  const again = await store.get('wallet');
  const [second, reopenMs] = await timed(umbradbWallet(network, seeds, again, options));
  const [restored, restoredSyncMs] = await synced(second);
  let after = await snapshotOf(second, restored, dustAt, plain);
  // What was still looked up at the save is looked up again now.
  for (let tries = 0; tries < 20 && JSON.stringify(after.history) !== JSON.stringify(atSave.history); tries++) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    after = await snapshotOf(second, await waitFor(second, 'a state', () => true), dustAt, plain);
  }
  const restoredDetails = second.details() as { readonly privateCalls: readonly unknown[] };
  await second.stop();
  await store.delete('wallet');
  store.close();
  const entries = (from: typeof after): readonly string[] => from.history.map((line) => {
    const { hash, status, lifecycle, unshielded, shielded, dust } = JSON.parse(line) as Record<string, unknown>;
    return JSON.stringify({ hash: String(hash).slice(0, 8), status, lifecycle: (lifecycle as { status?: string } | undefined)?.status, parts: [unshielded && 'unshielded', shielded && 'shielded', dust && 'dust'].filter(Boolean) });
  });
  const same = (part: 'balances' | 'coins' | 'history'): boolean => JSON.stringify(atSave[part]) === JSON.stringify(after[part]);
  return {
    ms: { open: openMs, firstSync: firstSyncMs, save: saveMs, stop: stopMs, reopen: reopenMs, restoredSync: restoredSyncMs },
    snapshot,
    dustAt: dustAt.toISOString(),
    privateCalls: details.privateCalls,
    told: details.told,
    sent,
    saved: { bytes: saved.length, persistent: store.isPersistent, balances: same('balances'), coins: same('coins'), history: same('history'), privateCalls: restoredDetails.privateCalls.length },
    ...(query.network !== 'preprod' ? { entries: { atSave: entries(atSave), after: entries(after) } } : {}),
    lines: (second.details() as { readonly lines: readonly string[] }).lines.concat(details.lines),
    hosts: [...new Set(performance.getEntriesByType('resource').map(({ name }) => new URL(name).host))],
    refused,
  };
};

self.onmessage = ({ data }: MessageEvent<Query>) => {
  run(data).then(
    (result) => self.postMessage({ result }),
    (error: unknown) => self.postMessage({ result: { error: error instanceof Error ? `${error.name}: ${error.message}\n${error.stack ?? ''}` : String(error), refused } }),
  );
};
self.postMessage({ ready: true });
