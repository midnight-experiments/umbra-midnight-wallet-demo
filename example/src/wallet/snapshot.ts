/**
 * A wallet's values in a form two processes can compare and a report can show. Whatever could identify a private coin
 * (nonce, position, nullifier) is replaced by a digest under a key the two processes of one comparison share and nobody
 * else holds, so equal coins read equal and nothing else can be told.
 */
import type { FacadeState } from '@midnightntwrk/wallet-sdk';
import type { HarnessWallet, PartHeights } from './types.ts';

/** What stands for private values in a snapshot. */
export type Digest = (...parts: readonly unknown[]) => string;

export interface Snapshot {
  readonly takenAt: string;
  readonly heights: PartHeights;
  readonly synced: boolean;
  readonly balances: {
    readonly unshielded: Readonly<Record<string, string>>;
    readonly shielded: Readonly<Record<string, string>>;
    /** At `dustAt`, so two wallets are valued at one time. */
    readonly dust: string;
  };
  readonly coins: { readonly unshielded: readonly string[]; readonly shielded: readonly string[]; readonly dust: readonly string[] };
  readonly pending: { readonly unshielded: number; readonly shielded: number; readonly dust: number };
  readonly history: readonly string[];
}

const strings = (balances: Readonly<Record<string, bigint>>): Readonly<Record<string, string>> =>
  Object.fromEntries(
    Object.entries(balances)
      .filter(([, value]) => value !== 0n)
      .map(([type, value]) => [type, value.toString()] as const)
      .sort(([a], [b]) => (a < b ? -1 : 1)),
  );

/** Every JSON-safe field of a history entry in one fixed order, coins as digests, the unshielded row number left out. */
const entryLine = (digest: Digest, entry: Awaited<ReturnType<HarnessWallet['facade']['getAllFromTxHistory']>>[number]): string => {
  const plain = JSON.parse(
    JSON.stringify(entry, (name, value: unknown) =>
      /^(?:nonce|backingNight|nullifier|mt_index|mtIndex)$/.test(name) && /^(?:string|bigint|number)$/.test(typeof value)
        ? digest(value)
        : typeof value === 'bigint'
          ? value.toString()
          : value,
    ),
  ) as Record<string, unknown>;
  const ordered = (value: unknown): unknown =>
    Array.isArray(value)
      ? value.map(ordered).map((item) => JSON.stringify(item)).sort().map((text) => JSON.parse(text) as unknown)
      : typeof value === 'object' && value !== null
        ? Object.fromEntries(
            Object.entries(value)
              .sort(([a], [b]) => (a < b ? -1 : 1))
              .map(([name, item]) => [name, ordered(item)]),
          )
        : value;
  return JSON.stringify(ordered(plain));
};

export const snapshotOf = async (wallet: HarnessWallet, state: FacadeState, dustAt: Date, digest: Digest): Promise<Snapshot> => ({
  takenAt: new Date().toISOString(),
  heights: await wallet.heights(),
  synced: state.isSynced,
  balances: {
    unshielded: strings(state.unshielded.balances),
    shielded: strings(state.shielded.balances),
    dust: state.dust.balance(dustAt).toString(),
  },
  coins: {
    unshielded: state.unshielded.totalCoins
      .map(({ utxo, meta }) =>
        [utxo.intentHash, utxo.outputNo, utxo.type, utxo.value, utxo.owner, meta.ctime.toISOString(), meta.registeredForDustGeneration].join(' '),
      )
      .sort(),
    shielded: state.shielded.totalCoins
      .map(({ coin }) => `${coin.type} ${coin.value} ${digest(coin.nonce, 'mt_index' in coin ? coin.mt_index : 'expected')}`)
      .sort(),
    dust: state.dust.totalCoins
      .map(
        ({ token, dtime, maxCap, maxCapReachedAt, rate }) =>
          `${token.initialValue} ${token.seq} ${token.ctime.toISOString()} ${dtime?.toISOString() ?? 'held'} ${maxCap} ${maxCapReachedAt.toISOString()} ${rate} ${digest(token.nonce, token.mtIndex, token.backingNight)}`,
      )
      .sort(),
  },
  pending: {
    unshielded: state.unshielded.pendingCoins.length,
    shielded: state.shielded.pendingCoins.length,
    dust: state.dust.pendingCoins.length,
  },
  history: (await wallet.facade.getAllFromTxHistory()).map((entry) => entryLine(digest, entry)).sort(),
});
