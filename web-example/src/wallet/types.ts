import type { DefaultConfiguration, UnshieldedKeystore, WalletFacade, WalletSeeds } from '@midnightntwrk/wallet-sdk';

export type WalletKind = 'umbradb' | 'reference';

/** Heights of the state each part holds; undefined where the kind counts something else than blocks. */
export interface PartHeights {
  readonly unshielded: number | undefined;
  readonly shielded: number | undefined;
  readonly dust: number | undefined;
}

export interface HarnessWallet {
  readonly kind: WalletKind;
  readonly facade: WalletFacade;
  readonly seeds: WalletSeeds;
  readonly keystore: UnshieldedKeystore;
  readonly history: DefaultConfiguration['txHistoryStorage'];
  readonly heights: () => Promise<PartHeights>;
  /** Figures of the kind's own, for a report. */
  readonly details: () => unknown;
  /** Everything a later run resumes from; absent for a kind the harness does not save. */
  readonly save?: () => Promise<Uint8Array>;
  /** Stops the facade and what the kind opened beside it. */
  readonly stop: () => Promise<void>;
}
