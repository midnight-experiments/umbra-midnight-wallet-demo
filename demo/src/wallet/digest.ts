import { createHmac, randomBytes } from 'node:crypto';
import type { Digest } from './snapshot.ts';

const key = Buffer.from(process.env['UMBRA_DIGEST_KEY'] ?? randomBytes(32).toString('hex'), 'hex');
delete process.env['UMBRA_DIGEST_KEY'];

/** Under the key of this comparison; plain with UMBRA_PLAIN=1, for the test chain's public seed alone. */
export const digest: Digest =
  process.env['UMBRA_PLAIN'] === '1' && process.env['UMBRA_NETWORK'] === 'localnet'
    ? (...parts) => parts.map(String).join('|')
    : (...parts) => createHmac('sha256', key).update(parts.map(String).join('|')).digest('hex').slice(0, 24);
