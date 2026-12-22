// The figures of several runs of one kind: `node src/run/summary.ts <prefix>` reads `reports/<prefix>-<wallet>-<n>.json`
// and writes `reports/<prefix>-summary.json`: smallest, median and largest of each figure.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { arch, availableParallelism, cpus, loadavg, platform, release, totalmem } from 'node:os';

const prefix = process.argv[2] ?? 'five';
interface Report {
  readonly ms: { readonly opened: number; readonly synced?: number; readonly parts: Readonly<Record<string, number>> };
  readonly cost: { readonly processorSeconds: number; readonly peakMemoryMB: number };
  readonly calls: { readonly foreign: number; readonly unlabelled: number; readonly wire?: Readonly<Record<string, { readonly up: number; readonly down: number }>> };
  readonly callsAtSync?: { readonly wire?: Readonly<Record<string, { readonly up: number; readonly down: number }>> };
}
const spread = (values: readonly number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return { smallest: sorted[0], median: sorted[Math.floor(sorted.length / 2)], largest: sorted.at(-1), runs: sorted.length };
};
const files = readdirSync('reports').filter((name) => name.startsWith(`${prefix}-`) && /-\d+\.json$/.test(name));
const byWallet = Map.groupBy(files, (name) => name.slice(prefix.length + 1).replace(/-\d+\.json$/, ''));
const summary = Object.fromEntries(
  [...byWallet].map(([wallet, names]) => {
    const reports = names.map((name) => JSON.parse(readFileSync(`reports/${name}`, 'utf8')) as Report);
    const of = (value: (report: Report) => number | undefined) => spread(reports.map(value).filter((one) => one !== undefined));
    return [
      wallet,
      {
        syncedMs: of(({ ms }) => ms.synced),
        unshieldedMs: of(({ ms }) => ms.parts['unshielded']),
        shieldedMs: of(({ ms }) => ms.parts['shielded']),
        dustMs: of(({ ms }) => ms.parts['dust']),
        processorSeconds: of(({ cost }) => cost.processorSeconds),
        peakMemoryMB: of(({ cost }) => cost.peakMemoryMB),
        umbradbUpBytes: of((report) => (report.callsAtSync ?? report.calls).wire?.['umbradb']?.up),
        umbradbDownBytes: of((report) => (report.callsAtSync ?? report.calls).wire?.['umbradb']?.down),
        foreign: reports.reduce((sum, { calls }) => sum + calls.foreign, 0),
        unlabelled: reports.reduce((sum, { calls }) => sum + calls.unlabelled, 0),
      },
    ];
  }),
);
const machine = {
  processor: cpus()[0]?.model,
  threads: availableParallelism(),
  memoryGB: Math.round(totalmem() / 2 ** 30),
  system: `${platform()} ${release()} ${arch()}`,
  node: process.version,
  load: loadavg().map((value) => Math.round(value * 10) / 10),
};
writeFileSync(`reports/${prefix}-summary.json`, JSON.stringify({ at: new Date().toISOString(), machine, summary }, undefined, 1));
console.log(JSON.stringify({ machine, summary }, undefined, 1));
