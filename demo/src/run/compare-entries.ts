// The history entries of a run's own transactions, as the wallet that sent or received them holds them and as
// midnight-wallet on the indexer gives them afterwards:
//   node src/run/compare-entries.ts <run> <report of the wallet> <reference report>
// <run> names the transactions (`steps[].identifier` of `reports/<run>.json`). Both wallet reports need one digest key.
// Prints one line a transaction; a difference, or an entry one side lacks, ends it with 1.
import { readFileSync } from 'node:fs';
import type { Snapshot } from '../wallet/snapshot.ts';

const [run, mine, reference] = process.argv
  .slice(2)
  .map((name) => JSON.parse(readFileSync(`reports/${name}.json`, 'utf8')) as { readonly steps?: readonly { readonly step: string; readonly identifier?: string }[]; readonly snapshot?: Snapshot });
if (run?.steps === undefined || mine?.snapshot === undefined || reference?.snapshot === undefined)
  throw new Error('usage: compare-entries.ts <run> <wallet report> <reference report>');

type Entry = Readonly<Record<string, unknown>> & { readonly identifiers: readonly string[] };
const entries = (snapshot: Snapshot): readonly Entry[] => snapshot.history.map((line) => JSON.parse(line) as Entry);
const [held, expected] = [entries(mine.snapshot), entries(reference.snapshot)];
/** Without the number of the unshielded row, which each server counts its own way. */
const plain = (entry: Entry, field: string): string => {
  const value = entry[field];
  return JSON.stringify(field === 'unshielded' && typeof value === 'object' && value !== null ? { ...value, id: undefined } : value);
};
let differs = false;
for (const { step, identifier } of run.steps) {
  if (identifier === undefined) continue;
  const [a, b] = [held, expected].map((all) => all.find(({ identifiers }) => identifiers.includes(identifier)));
  if (a === undefined && b === undefined) continue; // this wallet had no part in it
  const fields = a === undefined || b === undefined ? ['the entry itself'] : [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((field) => plain(a, field) !== plain(b, field));
  differs ||= fields.length > 0;
  console.log(JSON.stringify({ step, equal: fields.length === 0, ...(fields.length === 0 ? {} : { differs: fields }), parts: ['unshielded', 'shielded', 'dust'].filter((part) => a?.[part] !== undefined) }));
}
process.exitCode = differs ? 1 : 0;
