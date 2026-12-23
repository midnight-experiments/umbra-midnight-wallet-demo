// Starts one run with the call log loaded before anything else: `node src/launch.ts <run> [argument…]`, a run being a
// file of `src/run`. The hosts the run may reach follow from UMBRA_KIND and UMBRA_URL; any other is refused. Reads
// of the public midnight-indexer are held to 4 at a time and 10 a second, shared by UMBRA_INDEXER_SHARE runs (1, 2 or 4).
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { hostsOf, networkOf } from './wallet/networks.ts';

const [run, ...rest] = process.argv.slice(2);
const script = fileURLToPath(new URL(`run/${run ?? ''}.ts`, import.meta.url));
if (run === undefined || !/^[a-z-]+$/.test(run) || !existsSync(script)) throw new Error('usage: launch.ts <run> [argument…]');

const kind = process.env['UMBRA_KIND'] === 'reference' ? 'reference' : 'umbradb';
const network = networkOf();
const share = Number(process.env['UMBRA_INDEXER_SHARE'] ?? '1');
if (![1, 2, 4].includes(share)) throw new Error('UMBRA_INDEXER_SHARE must be 1, 2 or 4');
const child = spawn(
  process.execPath,
  ['--no-warnings', '--import', new URL('calls/log.ts', import.meta.url).href, script, ...rest],
  {
    stdio: 'inherit',
    env: {
      ...process.env,
      UMBRA_KIND: kind,
      UMBRA_HOSTS: JSON.stringify(hostsOf(network, kind)),
      UMBRA_HOSTS_ONLY: '1',
      UMBRA_LIMIT: JSON.stringify({ indexer: { atOnce: 4 / share, perSecond: Math.floor(10 / share) } }),
    },
  },
);
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => child.kill(signal));
child.on('exit', (code, signal) => process.exit(code ?? (signal === null ? 0 : 1)));
