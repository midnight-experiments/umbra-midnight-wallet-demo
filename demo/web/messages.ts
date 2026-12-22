/** What the page and a wallet's worker say to each other. The words go in once, with `start`; no key ever comes out. */
import type { CallSummary } from '../src/calls/summary.ts';
import type { WalletKind } from '../src/wallet/types.ts';

export type Part = 'unshielded' | 'shielded';
export type PartName = Part | 'dust';

export interface Start {
  readonly do: 'start';
  readonly words: string;
  readonly kind: WalletKind;
  /** Where the page serves the proving keys. */
  readonly keysUrl: string;
}
export type Ask =
  | { readonly do: 'send'; readonly part: Part; readonly to: string; readonly type: string; readonly amount: string }
  /** A deposit into a Passport account: `to` is its contract address. */
  | { readonly do: 'deposit'; readonly part: Part; readonly to: string; readonly type: string; readonly amount: string }
  | { readonly do: 'register' }
  | { readonly do: 'save' }
  | { readonly do: 'forget' }
  | { readonly do: 'stop' };
export type ToWorker = Start | { readonly id: number; readonly ask: Ask };

export interface Balance {
  readonly part: Part;
  readonly type: string;
  readonly isNight: boolean;
  readonly amount: string;
  /** What a transfer can spend now: the balance less what is reserved or still arriving. */
  readonly available: string;
}
export interface LiveState {
  readonly synced: boolean;
  readonly syncedMs: number | undefined;
  readonly parts: Readonly<Record<PartName, { readonly applied: string; readonly target: string; readonly coins: number; readonly reserved: number }>>;
  readonly balances: readonly Balance[];
  readonly specks: string;
  readonly history: readonly { readonly hash: string; readonly status: string; readonly at: string | undefined; readonly parts: readonly PartName[] }[];
  readonly calls: CallSummary;
}
export interface Opened {
  readonly addresses: Readonly<Record<PartName, string>>;
  /** Whether a saved copy of this wallet is in the browser; undefined for a kind that is not saved. */
  readonly isSaved: boolean | undefined;
}
export type FromWorker =
  | { readonly is: 'ready' }
  | { readonly is: 'opened'; readonly opened: Opened }
  | { readonly is: 'state'; readonly state: LiveState }
  | { readonly is: 'failed'; readonly error: string }
  | { readonly is: 'answer'; readonly id: number; readonly text?: string; readonly error?: string };

const FiberCause = Symbol.for('effect/Runtime/FiberFailure/Cause');
/** What an error says, then what its causes say: the SDK's own errors keep theirs under Effect's symbol. */
const wordsOf = (error: unknown, depth = 0): readonly string[] => {
  if (typeof error !== 'object' || error === null || depth > 6) return error === undefined || error === null ? [] : [String(error)];
  const { message, cause, error: failure } = error as { readonly message?: unknown; readonly cause?: unknown; readonly error?: unknown };
  const inner = (error as Readonly<Record<symbol, unknown>>)[FiberCause] ?? cause ?? failure;
  return [...(typeof message === 'string' && message !== '' ? [message] : []), ...(inner === undefined ? [] : wordsOf(inner, depth + 1))];
};

/** An error as the page may show it: what it says and what caused it, any long hex run or phrase of words taken out. */
export const safeText = (error: unknown): string =>
  [...new Set(wordsOf(error))]
    .join(': ')
    .replace(/[0-9a-fA-F]{24,}/g, '<hex>')
    .replace(/\b(?:[a-z]{3,8} ){11,}[a-z]{3,8}\b/g, '<words>')
    .slice(0, 400);
