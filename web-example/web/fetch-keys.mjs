/**
 * Fetches the public proving keys the page serves (12 files, 30 MB) into `public/keys`, from the host the SDK takes them
 * from itself, and keeps a file only when its hash is the one in `keys.sha256`: `node web/fetch-keys.mjs [folder]`.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const folder = process.argv[2] ?? join(here, 'public/keys');
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

for (const line of (await readFile(join(here, 'keys.sha256'), 'utf8')).trim().split('\n')) {
  const [expected, name] = line.split(/\s+/);
  const file = join(folder, name);
  const held = await readFile(file).catch(() => undefined);
  if (held !== undefined && sha256(held) === expected) continue;
  const answer = await fetch(`https://srs.midnight.network/${name}`);
  if (!answer.ok) throw new Error(`${name}: HTTP ${answer.status}`);
  const bytes = new Uint8Array(await answer.arrayBuffer());
  if (sha256(bytes) !== expected) throw new Error(`${name}: not the expected file`);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, bytes);
  console.log(name, bytes.length);
}
