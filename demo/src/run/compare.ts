// Compares two reports of `sync`: `node src/run/compare.ts <report> <report>`. Both must have been made with one
// UMBRA_DIGEST_KEY and one UMBRA_DUST_AT. Prints what is equal and what differs; a difference ends it with 1.
import { readFileSync } from 'node:fs';
import type { Snapshot } from '../wallet/snapshot.ts';

interface Report {
  readonly label: string;
  readonly kind: string;
  readonly dustAt: string;
  readonly snapshot: Snapshot;
  readonly ms: { readonly synced?: number };
}
const [left, right] = process.argv.slice(2).map((name) => JSON.parse(readFileSync(`reports/${name}.json`, 'utf8')) as Report);
if (left === undefined || right === undefined) throw new Error('usage: compare.ts <report> <report>');
if (left.dustAt !== right.dustAt) throw new Error('the two reports value Dust at different times');

const difference = (a: readonly string[], b: readonly string[]) => ({
  equal: a.length === b.length && a.every((line, index) => line === b[index]),
  counts: [a.length, b.length],
  only: [a.filter((line) => !b.includes(line)).length, b.filter((line) => !a.includes(line)).length],
});
/** An entry without the number of its unshielded row, which each server counts its own way. */
const entry = (line: string): string => {
  const { unshielded, ...rest } = JSON.parse(line) as { readonly unshielded?: Readonly<Record<string, unknown>> };
  return JSON.stringify({ ...rest, ...(unshielded === undefined ? {} : { unshielded: { ...unshielded, id: undefined } }) });
};
const same = (a: unknown, b: unknown) => ({ equal: JSON.stringify(a) === JSON.stringify(b) });
const result = {
  of: [`${left.label} (${left.kind})`, `${right.label} (${right.kind})`],
  synced: [left.snapshot.synced, right.snapshot.synced],
  balances: {
    unshielded: same(left.snapshot.balances.unshielded, right.snapshot.balances.unshielded),
    shielded: same(left.snapshot.balances.shielded, right.snapshot.balances.shielded),
    dust: same(left.snapshot.balances.dust, right.snapshot.balances.dust),
  },
  coins: {
    unshielded: difference(left.snapshot.coins.unshielded, right.snapshot.coins.unshielded),
    shielded: difference(left.snapshot.coins.shielded, right.snapshot.coins.shielded),
    dust: difference(left.snapshot.coins.dust, right.snapshot.coins.dust),
  },
  history: difference(left.snapshot.history.map(entry).sort(), right.snapshot.history.map(entry).sort()),
  syncedMs: [left.ms.synced, right.ms.synced],
};
console.log(JSON.stringify(result, undefined, 1));
const equal =
  Object.values(result.balances).every((part) => part.equal) &&
  Object.values(result.coins).every((part) => part.equal) &&
  result.synced.every(Boolean);
process.exitCode = equal ? 0 : 1;
