/** The call log as a report shows it. */
import type { CallReport, Destination } from './types.ts';

export interface CallSummary {
  readonly requests: Readonly<Partial<Record<Destination, number>>>;
  /** Bytes, headers included, TLS framing left out. */
  readonly wire: CallReport['wire'];
  /** Rows by step, destination, call and what it tells. */
  readonly table: readonly {
    readonly step: string;
    readonly destination: Destination;
    readonly call: string;
    readonly tells: string;
    readonly count: number;
    readonly bytesUp: number;
    readonly bytesDown: number;
  }[];
  /** Calls no rule covers: a run with one fails. */
  readonly unlabelled: number;
  readonly attempts: CallReport['attempts'];
  /** Connection attempts to a host that is none of the run's servers, all refused: SC-006 wants 0. */
  readonly foreign: number;
}

export const callSummary = (report: CallReport): CallSummary => {
  const table = new Map<string, { step: string; destination: Destination; call: string; tells: string; count: number; bytesUp: number; bytesDown: number }>();
  const requests: Partial<Record<Destination, number>> = {};
  for (const row of report.rows) {
    const call = `${row.method} ${row.route.replace(/\/\d+(?=\/|$)/g, '/<n>')}`;
    const tells = row.tells ?? 'NOT LABELLED';
    const key = [row.step, row.destination, call, tells].join('\n');
    const held = table.get(key) ?? { step: row.step, destination: row.destination, call, tells, count: 0, bytesUp: 0, bytesDown: 0 };
    held.count++;
    held.bytesUp += row.bytesUp;
    held.bytesDown += row.bytesDown;
    table.set(key, held);
    if (row.kind === 'http') requests[row.destination] = (requests[row.destination] ?? 0) + 1;
  }
  return {
    requests,
    wire: report.wire,
    table: [...table.values()],
    unlabelled: report.rows.filter((row) => row.tells === undefined).length,
    attempts: report.attempts,
    foreign: Object.values(report.refused).reduce((sum, count) => sum + count, 0),
  };
};
