/**
 * One wallet, whole, in a worker of its own: the page gives it the words once and then only shows what it says. The keys
 * are derived, used and dropped in here.
 */
import '../browser/node-buffer.ts';
import { calls, setStep } from './calls.ts';
import {
  createKeystore,
  DustAddress,
  type FacadeState,
  MidnightBech32m,
  PublicKey,
  ShieldedAddress,
  UnshieldedAddress,
  WalletSeeds,
} from '@midnightntwrk/wallet-sdk';
import { WasmProver } from '@midnightntwrk/wallet-sdk/prover-client/effect';
import { EnvelopeError, openWalletStore } from '@midnightntwrk/wallet-sdk-umbradb-sync';
import { mnemonicToSeedSync, validateMnemonic } from '@scure/bip39';
import { wordlist } from '@scure/bip39/wordlists/english.js';
import { night, payFor, registerForDust, type Sent, sendShielded, sendUnshielded } from '../src/wallet/act.ts';
import type { Network } from '../src/wallet/networks.ts';
import { referenceWallet } from '../src/wallet/reference.ts';
import type { HarnessWallet } from '../src/wallet/types.ts';
import { umbradbWallet } from '../src/wallet/umbradb.ts';
import { addressesFrom } from './addresses.ts';
import { type Ask, type Balance, type FromWorker, type LiveState, type Part, safeText, type Start, type ToWorker } from './messages.ts';
import { accountAddress, depositProver, readAccount, verifierKeyFrom } from './passport.ts';

const tell = (message: FromWorker): void => self.postMessage(message);
const addresses = addressesFrom(import.meta.env);
const { networkId } = addresses;
const started = performance.now();
const latest: { state?: FacadeState; syncedMs?: number } = {};

const seedsOf = (words: string): WalletSeeds => {
  const phrase = words.trim().toLowerCase().split(/\s+/).join(' ');
  if (!validateMnemonic(phrase, wordlist)) throw new Error('These are not the 12 to 24 words of a wallet: check their order and spelling');
  const master = mnemonicToSeedSync(phrase);
  try {
    return WalletSeeds.fromMasterSeed(master);
  } finally {
    master.fill(0);
  }
};

const networkWith = (keysUrl: string): Network => ({
  ...addresses,
  provers: {
    v9:
      addresses.proverUrl === ''
        ? { kind: 'wasm', keyMaterialProvider: WasmProver.makeV9KeyMaterialProvider({ source: keysUrl }) }
        : { kind: 'server', url: new URL(addresses.proverUrl) },
  },
});

const sum = (amounts: readonly { readonly type: string; readonly value: bigint }[]): ReadonlyMap<string, bigint> =>
  amounts.reduce((sums, { type, value }) => sums.set(type, (sums.get(type) ?? 0n) + value), new Map<string, bigint>());

const balancesOf = (state: FacadeState): readonly Balance[] => {
  const available: Readonly<Record<Part, ReadonlyMap<string, bigint>>> = {
    unshielded: sum(state.unshielded.availableCoins.map(({ utxo }) => utxo)),
    shielded: sum(state.shielded.availableCoins.map(({ coin }) => coin)),
  };
  return (['unshielded', 'shielded'] as const).flatMap((part) =>
    Object.entries(state[part].balances)
      .filter(([, amount]) => amount !== 0n)
      .map(([type, amount]) => ({
        part,
        type,
        isNight: part === 'unshielded' && type === night,
        amount: amount.toString(),
        available: (available[part].get(type) ?? 0n).toString(),
      })),
  );
};

const liveState = async (wallet: HarnessWallet, state: FacadeState): Promise<LiveState> => {
  const part = (name: 'unshielded' | 'shielded' | 'dust'): LiveState['parts']['dust'] => {
    const progress = state[name].progress as { appliedIndex?: bigint; appliedId?: bigint; highestRelevantWalletIndex?: bigint; highestTransactionId?: bigint };
    return {
      applied: String(progress.appliedIndex ?? progress.appliedId ?? ''),
      target: String(progress.highestRelevantWalletIndex ?? progress.highestTransactionId ?? ''),
      coins: state[name].totalCoins.length,
      reserved: state[name].pendingCoins.length,
    };
  };
  const entries = await wallet.facade.getAllFromTxHistory();
  return {
    synced: state.isSynced,
    syncedMs: latest.syncedMs,
    parts: { unshielded: part('unshielded'), shielded: part('shielded'), dust: part('dust') },
    balances: balancesOf(state),
    specks: state.dust.balance(new Date()).toString(),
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
    calls: calls(),
  };
};

const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;
const sentText = ({ identifier, ms }: Sent): string =>
  `Sent: in a block after ${seconds(ms.submitted)}${ms.proved - ms.built < 100 ? '' : `, ${seconds(ms.proved - ms.built)} of it proving`}. Transaction ${identifier}`;

const open = async ({ words, kind, keysUrl }: Start): Promise<(ask: Ask) => Promise<string>> => {
  const seeds = seedsOf(words);
  const network = networkWith(keysUrl);
  // A wallet's saved copy is filed under its unshielded address.
  const store = await openWalletStore('midnight-wallet-on-umbradb');
  const key = `${networkId} ${PublicKey.fromKeyStore(createKeystore({ kind: 'schnorr', secret: seeds.unshielded }, networkId)).addressHex}`;
  const saved = kind === 'umbradb' ? await store.get(key) : undefined;

  const wallet =
    kind === 'reference'
      ? await referenceWallet(network, seeds, 'events')
      : await umbradbWallet(network, seeds, saved).catch(async (error: unknown) => {
          // A copy of another chain or an older build is of no use: the wallet starts from its keys.
          if (saved === undefined || !(error instanceof EnvelopeError)) throw error;
          await store.delete(key);
          return umbradbWallet(network, seeds);
        });
  const { facade } = wallet;
  const [unshielded, shielded, dust] = await Promise.all([facade.unshielded.getAddress(), facade.shielded.getAddress(), facade.dust.getAddress()]);
  const opened = async (): Promise<void> =>
    tell({
      is: 'opened',
      opened: {
        addresses: {
          unshielded: MidnightBech32m.encode(networkId, unshielded).toString(),
          shielded: MidnightBech32m.encode(networkId, shielded).toString(),
          dust: DustAddress.codec.encode(networkId, dust).toString(),
        },
        isSaved: kind === 'umbradb' ? (await store.get(key)) !== undefined : undefined,
      },
    });
  await opened();

  setStep('first sync');
  facade.state().subscribe({
    next: (state) => {
      latest.state = state;
      if (!state.isSynced || latest.syncedMs !== undefined) return;
      latest.syncedMs = performance.now() - started;
      setStep('following');
    },
    error: (error: unknown) => tell({ is: 'failed', error: safeText(error) }),
  });
  await facade.start(seeds);
  setInterval(() => {
    if (latest.state !== undefined)
      liveState(wallet, latest.state).then(
        (state) => tell({ is: 'state', state }),
        (error: unknown) => tell({ is: 'failed', error: safeText(error) }),
      );
  }, 1_000);

  return async (ask) => {
    switch (ask.do) {
      case 'send': {
        if (accountAddress(ask.to) !== undefined)
          throw new Error("This is a contract's address, which a send cannot pay. For a Passport account, use “Send to a Passport instead”");
        const address = MidnightBech32m.parse(ask.to.trim());
        const amount = BigInt(ask.amount);
        setStep(`send ${ask.part}`);
        const sent =
          ask.part === 'unshielded'
            ? sendUnshielded(wallet, address.decode(UnshieldedAddress, networkId), ask.type, amount)
            : sendShielded(wallet, address.decode(ShieldedAddress, networkId), ask.type, amount);
        return sentText(await sent.finally(() => setStep('following')));
      }
      case 'deposit': {
        const address = accountAddress(ask.to);
        if (address === undefined) throw new Error('A Passport account has an address of 64 characters, 0 to 9 and a to f');
        setStep(`deposit ${ask.part}`);
        const { state } = latest;
        if (state === undefined) throw new Error('The wallet is still opening');
        const amount = BigInt(ask.amount);
        const held = balancesOf(state).find(({ part, type }) => part === ask.part && type === ask.type);
        if (held === undefined || BigInt(held.available) < amount) throw new Error('The wallet does not hold that much to send now');
        const { coinPublicKey, encryptionPublicKey } = state.shielded;
        const call = async (): Promise<Uint8Array> => {
          // midnight-js and the contract load with the first deposit.
          const [{ depositCall }, account, prover] = await Promise.all([
            import('../contract/passport.ts'),
            readAccount(kind, addresses, address),
            depositProver(WasmProver.makeV9KeyMaterialProvider({ source: keysUrl }), keysUrl),
          ]);
          return depositCall(
            { address, part: ask.part, type: ask.type, amount },
            { ...account, networkId, coinPublicKey: coinPublicKey.toHexString(), encryptionPublicKey: encryptionPublicKey.toHexString(), verifierKey: verifierKeyFrom(keysUrl), prover },
          );
        };
        const { identifier, ms } = await payFor(wallet, call).finally(() => setStep('following'));
        return `Sent to the Passport: in a block after ${seconds(ms.submitted)}. Transaction ${identifier}`;
      }
      case 'register':
        setStep('register for Dust');
        return sentText(await registerForDust(wallet).finally(() => setStep('following')));
      case 'save': {
        if (wallet.save === undefined) throw new Error('This kind of wallet is not saved');
        const bytes = await wallet.save();
        await store.put(key, bytes);
        await opened();
        return `Saved in this browser (${(bytes.length / 1e6).toFixed(1)} MB). The next start of this wallet reads only what is new. The copy is as private as its words.`;
      }
      case 'forget':
        await store.delete(key);
        await opened();
        return 'The saved copy is deleted.';
      case 'stop':
        await wallet.stop();
        store.close();
        return 'Stopped.';
    }
  };
};

let act: ((ask: Ask) => Promise<string>) | undefined;
self.onmessage = ({ data }: MessageEvent<ToWorker>) => {
  if ('do' in data) {
    open(data).then(
      (acting) => (act = acting),
      (error: unknown) => tell({ is: 'failed', error: safeText(error) }),
    );
    return;
  }
  const { id, ask } = data;
  (act === undefined ? Promise.reject(new Error('The wallet is still opening')) : act(ask)).then(
    (text) => tell({ is: 'answer', id, text }),
    (error: unknown) => tell({ is: 'answer', id, error: safeText(error) }),
  );
};
tell({ is: 'ready' });
