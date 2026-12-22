// Test chain only: an account like a Midnight Passport's, to pay from the page.
//   UMBRA_NETWORK=localnet UMBRA_SEED_FILE=state/localnet/genesis.seed node src/launch.ts passport deploy
//   UMBRA_NETWORK=localnet node src/launch.ts passport read <identifier>…
// `deploy` prints the account's address and keeps it, with its key, in `state/localnet/passport.json`. `read` prints what the
// account's owner finds, and whether the blocks of the transactions named hold the coins its notes speak of.
import { readFileSync, writeFileSync } from 'node:fs';
import { deployAccount, holdings } from '../../contract/passport-account.ts';
import { json } from '../json.ts';
import { payFor, waitFor } from '../wallet/act.ts';
import { openWallet } from '../wallet/index.ts';
import { networkOf } from '../wallet/networks.ts';

if (process.env['UMBRA_NETWORK'] !== 'localnet') throw new Error('this run makes an account: only UMBRA_NETWORK=localnet');
const [what, ...identifiers] = process.argv.slice(2);
const file = 'state/localnet/passport.json';
const { umbradbUrl, networkId } = networkOf('localnet');
const read = async (path: string): Promise<unknown> => {
  const answer = await fetch(`${umbradbUrl}${path}`);
  if (!answer.ok) throw new Error(`${path}: HTTP ${answer.status}`);
  return answer.json();
};

if (what === 'deploy') {
  const own = (await crypto.subtle.generateKey({ name: 'X25519' }, true, ['deriveBits'])) as CryptoKeyPair;
  const { wallet } = await openWallet();
  await wallet.facade.start(wallet.seeds);
  const { shielded } = await waitFor(wallet, 'the first sync', (state) => state.isSynced);
  const { address, transaction } = await deployAccount(networkId, new Uint8Array(await crypto.subtle.exportKey('raw', own.publicKey)), {
    coinPublicKey: shielded.coinPublicKey.toHexString(),
    encryptionPublicKey: shielded.encryptionPublicKey.toHexString(),
  });
  const sent = await payFor(wallet, () => Promise.resolve(transaction));
  writeFileSync(file, json({ address, key: Buffer.from(await crypto.subtle.exportKey('pkcs8', own.privateKey)).toString('base64') }), { mode: 0o600 });
  console.log(json({ address, sent }));
  await wallet.stop();
} else {
  const { address, key } = JSON.parse(readFileSync(file, 'utf8')) as { readonly address: string; readonly key: string };
  const own = await crypto.subtle.importKey('pkcs8', Buffer.from(key, 'base64'), { name: 'X25519' }, false, ['deriveBits']);
  const { state } = (await read(`/contracts/state?address=0x${address}`)) as { readonly state: { readonly bytes: string } };
  const found = await holdings(address, Uint8Array.from(Buffer.from(state.bytes.slice(2), 'hex')), own);
  const onChain = await Promise.all(
    identifiers.map(async (identifier) => {
      const { transactions } = (await read(`/chain/transaction?identifier=0x${identifier}`)) as { readonly transactions: readonly { readonly height: string }[] };
      return JSON.stringify(await Promise.all(transactions.map(({ height }) => read(`/chain/blocks?from=${height}&to=${height}&include=zswap`))));
    }),
  );
  console.log(json({ address, ...found, coins: found.coins.map((coin) => ({ ...coin, isOnChain: onChain.some((text) => text.includes(coin.commitment)) })) }));
}
setTimeout(() => process.exit(), 3_000).unref();
