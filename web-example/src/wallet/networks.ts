/** The servers a wallet talks to. */
import type { DefaultConfiguration } from '@midnightntwrk/wallet-sdk';

export interface Network {
  readonly networkId: string;
  readonly umbradbUrl: string;
  readonly nodeHttpUrl: string;
  readonly nodeWsUrl: string;
  /** Where transactions are proved: a proof server of this machine, or what the page's settings name. */
  readonly proverUrl?: string;
  readonly provers?: DefaultConfiguration['provers'];
  /** Read by the reference wallet alone. */
  readonly indexerHttpUrl?: string;
  readonly indexerWsUrl?: string;
}
