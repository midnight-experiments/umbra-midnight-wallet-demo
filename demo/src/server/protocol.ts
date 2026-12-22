/** What a run and one wallet's process say to each other over IPC. Nothing private crosses it: see `safeText`. */
import type { CallSummary } from '../calls/summary.ts';
import type { Snapshot } from '../wallet/snapshot.ts';

export type Ask =
  | { readonly do: 'send'; readonly part: 'unshielded' | 'shielded'; readonly to: string; readonly type: string; readonly amount: string }
  | { readonly do: 'register' }
  | { readonly do: 'addresses' }
  | { readonly do: 'snapshot'; readonly dustAt: string }
  | { readonly do: 'save'; readonly file: string }
  | { readonly do: 'stop' };

export interface LiveState {
  readonly synced: boolean;
  readonly syncedMs: number | undefined;
  readonly parts: Readonly<Record<'unshielded' | 'shielded' | 'dust', { readonly applied: string; readonly target: string; readonly connected: boolean }>>;
  readonly balances: { readonly unshielded: Readonly<Record<string, string>>; readonly shielded: Readonly<Record<string, string>>; readonly dust: string };
  readonly coins: { readonly unshielded: number; readonly shielded: number; readonly dust: number };
  readonly pending: { readonly unshielded: number; readonly shielded: number; readonly dust: number };
  readonly history: readonly { readonly hash: string; readonly status: string; readonly at: string | undefined; readonly parts: readonly string[] }[];
  readonly calls: CallSummary;
  readonly details: unknown;
}

export type FromWallet =
  | { readonly kind: 'state'; readonly state: LiveState }
  | { readonly kind: 'failed'; readonly error: string }
  | { readonly kind: 'answer'; readonly id: number; readonly value?: unknown; readonly error?: string };
export type ToWallet = { readonly id: number; readonly ask: Ask };
export type SnapshotAnswer = Snapshot;

/** An error as a page or a log may show it: its name and words, any long hex run or phrase of words taken out. */
export const safeText = (error: unknown): string => {
  const text = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  return text
    .replace(/[0-9a-fA-F]{24,}/g, '<hex>')
    .replace(/\b(?:[a-z]{3,8} ){11,}[a-z]{3,8}\b/g, '<words>')
    .slice(0, 400);
};
