import { createHmac, randomBytes } from 'node:crypto';
import type { Digest } from './snapshot.ts';

const key = Buffer.from(process.env['UMBRA_DIGEST_KEY'] ?? randomBytes(32).toString('hex'), 'hex');
delete process.env['UMBRA_DIGEST_KEY'];

/** Under the key of this comparison: a report names no coin and no transaction in plain text. */
export const digest: Digest = (...parts) => createHmac('sha256', key).update(parts.map(String).join('|')).digest('hex').slice(0, 24);
