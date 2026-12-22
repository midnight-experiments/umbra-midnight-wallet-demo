// One wallet of the demo, in a process of its own (started by `src/preprod.ts` through `src/launch.ts`): opens the wallet,
// starts it, tells the run its state once a second, and does what the run asks.
import { writeFileSync } from 'node:fs';
import type { FacadeState } from '@midnightntwrk/wallet-sdk';
import { MidnightBech32m, ShieldedAddress, UnshieldedAddress } from '@midnightntwrk/wallet-sdk';
import { callReport, setStep } from '../calls/log.ts';
import { callSummary } from '../calls/summary.ts';
import { json } from '../json.ts';
import { type Ask, type FromWallet, type LiveState, safeText, type ToWallet } from '../server/protocol.ts';
import { registerForDust, sendShielded, sendUnshielded } from '../wallet/act.ts';
import { openWallet, type Run } from '../wallet/index.ts';
import { digest } from '../wallet/digest.ts';
import { snapshotOf } from '../wallet/snapshot.ts';

// The channel writes plain JSON, which knows no bigint.
const tell = (message: FromWallet): void => void process.send?.(JSON.parse(json(message)));
const started = performance.now();
const latest: { state?: FacadeState; syncedMs?: number } = {};
const texts = (balances: Readonly<Record<string, bigint>>) =>
  Object.fromEntries(Object.entries(balances).map(([type, value]) => [type, value.toString()]));

const liveState = async (run: Run, state: FacadeState): Promise<LiveState> => {
  const part = (name: 'unshielded' | 'shielded' | 'dust') => {
    const progress = state[name].progress as { appliedIndex?: bigint; appliedId?: bigint; highestRelevantWalletIndex?: bigint; highestTransactionId?: bigint; isConnected: boolean };
    return {
      applied: String(progress.appliedIndex ?? progress.appliedId ?? ''),
      target: String(progress.highestRelevantWalletIndex ?? progress.highestTransactionId ?? ''),
      connected: progress.isConnected,
    };
  };
  const entries = await run.wallet.facade.getAllFromTxHistory();
  return {
    synced: state.isSynced,
    syncedMs: latest.syncedMs,
    parts: { unshielded: part('unshielded'), shielded: part('shielded'), dust: part('dust') },
    balances: { unshielded: texts(state.unshielded.balances), shielded: texts(state.shielded.balances), dust: state.dust.balance(new Date()).toString() },
    coins: { unshielded: state.unshielded.totalCoins.length, shielded: state.shielded.totalCoins.length, dust: state.dust.totalCoins.length },
    pending: { unshielded: state.unshielded.pendingCoins.length, shielded: state.shielded.pendingCoins.length, dust: state.dust.pendingCoins.length },
    history: entries
      .map((entry) => {
        const lifecycle = entry.lifecycle as { status: string; finalizedBlock?: { timestamp?: Date }; submittedAt?: Date };
        return {
          hash: entry.hash,
          status: lifecycle.status,
          at: (lifecycle.finalizedBlock?.timestamp ?? lifecycle.submittedAt)?.toISOString(),
          parts: (['unshielded', 'shielded', 'dust'] as const).filter((name) => entry[name] !== undefined),
        };
      })
      .sort((a, b) => ((a.at ?? '') < (b.at ?? '') ? 1 : -1))
      .slice(0, 50),
    calls: callSummary(callReport()),
    details: run.wallet.details(),
  };
};

const act = async (run: Run, ask: Ask): Promise<unknown> => {
  const { wallet, network } = run;
  switch (ask.do) {
    case 'addresses': {
      const [unshielded, shielded] = await Promise.all([wallet.facade.unshielded.getAddress(), wallet.facade.shielded.getAddress()]);
      return {
        unshielded: MidnightBech32m.encode(network.networkId, unshielded).toString(),
        shielded: MidnightBech32m.encode(network.networkId, shielded).toString(),
      };
    }
    case 'send': {
      const address = MidnightBech32m.parse(ask.to);
      const amount = BigInt(ask.amount);
      setStep(`send ${ask.part}`);
      return ask.part === 'unshielded'
        ? sendUnshielded(wallet, address.decode(UnshieldedAddress, network.networkId), ask.type, amount)
        : sendShielded(wallet, address.decode(ShieldedAddress, network.networkId), ask.type, amount);
    }
    case 'register':
      setStep('register for Dust');
      return registerForDust(wallet);
    case 'snapshot':
      if (latest.state === undefined) throw new Error('the wallet has given no state yet');
      return snapshotOf(wallet, latest.state, new Date(ask.dustAt), digest);
    case 'save': {
      if (wallet.save === undefined) throw new Error('this kind of wallet is not saved');
      const bytes = await wallet.save();
      writeFileSync(ask.file, bytes, { mode: 0o600 });
      return { bytes: bytes.length };
    }
    case 'stop':
      await wallet.stop();
      setTimeout(() => process.exit(0), 200);
      return { stopped: true };
  }
};

try {
  const run = await openWallet();
  setStep('first sync');
  run.wallet.facade.state().subscribe((state) => {
    latest.state = state;
    if (state.isSynced && latest.syncedMs === undefined) {
      latest.syncedMs = Math.round(performance.now() - started);
      setStep('following');
    }
  });
  await run.wallet.facade.start(run.wallet.seeds);
  setInterval(() => {
    if (latest.state !== undefined)
      liveState(run, latest.state).then(
        (state) => tell({ kind: 'state', state }),
        (error: unknown) => tell({ kind: 'failed', error: safeText(error) }),
      );
  }, 1_000);
  process.on('message', ({ id, ask }: ToWallet) => {
    act(run, ask).then(
      (value) => tell({ kind: 'answer', id, value: JSON.parse(JSON.stringify(value, (_, v: unknown) => (typeof v === 'bigint' ? v.toString() : v))) as unknown }),
      (error: unknown) => tell({ kind: 'answer', id, error: safeText(error) }),
    );
  });
  process.on('disconnect', () => process.exit(0));
} catch (error) {
  tell({ kind: 'failed', error: safeText(error) });
  setTimeout(() => process.exit(1), 200);
}
