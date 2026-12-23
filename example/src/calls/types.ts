/** Who a call goes to. A wallet run names the hosts of each; anything else is `other`. */
export type Destination = 'umbradb' | 'node' | 'prover' | 'page' | 'indexer' | 'other';

/** What a call tells its server; undefined when no rule covers it. */
export type Told = string | undefined;

export interface CallRow {
  readonly at: number;
  readonly step: string;
  readonly destination: Destination;
  readonly kind: 'http' | 'socket' | 'message';
  readonly method: string;
  /** Path with the names of its query parameters, never their values. */
  readonly route: string;
  readonly tells: Told;
  bytesUp: number;
  bytesDown: number;
  /** Messages the socket received. */
  messagesDown: number;
  ms: number | undefined;
  status: string;
}

export interface CallReport {
  readonly rows: readonly CallRow[];
  /** Connection attempts by `host:port`, whatever opened them, worker threads included. */
  readonly attempts: Readonly<Record<string, number>>;
  /** Attempts refused because the host is not one the run may reach. */
  readonly refused: Readonly<Record<string, number>>;
  /** Bytes by destination, headers included, TLS framing left out. */
  readonly wire: Readonly<Partial<Record<Destination, { readonly up: number; readonly down: number }>>>;
}
