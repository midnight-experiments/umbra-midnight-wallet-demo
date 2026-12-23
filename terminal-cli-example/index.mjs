// Syncs the wallet of MNEMONIC_WALLET from a deployed UmbraDB, shows its balances, and ends.
import {
  createKeystore,
  DustAddress,
  InMemoryTransactionHistoryStorage,
  mergeWalletEntries,
  MidnightBech32m,
  PublicKey,
  Token,
  WalletEntrySchema,
  WalletFacade,
  WalletSeeds,
} from '@midnightntwrk/wallet-sdk';
import { connect, indexerPlaceholder, umbraWallet } from '@midnightntwrk/wallet-sdk-umbradb-sync';
import { mnemonicToSeedSync, validateMnemonic } from '@scure/bip39';
import { wordlist } from '@scure/bip39/wordlists/english.js';
import { existsSync } from 'node:fs';

const networkId = 'preprod';
const umbradbUrl = 'https://preprod.umbradb.com';
const nodeUrl = 'https://rpc.preprod.shielded.tools';

if (existsSync('.env')) process.loadEnvFile('.env');
const words = (process.env.MNEMONIC_WALLET ?? '').trim().split(/\s+/).join(' ');
if (!validateMnemonic(words, wordlist)) {
  console.error('MNEMONIC_WALLET has to hold the words of your wallet: MNEMONIC_WALLET="a b c d ..." npm start');
  process.exit(1);
}
const seeds = WalletSeeds.fromMasterSeed(mnemonicToSeedSync(words));

console.log(`Syncing from ${umbradbUrl} ...`);
const started = Date.now();
const connection = await connect({ umbradbUrl, nodeRpcUrl: nodeUrl, networkId });
const umbra = umbraWallet(connection);
const wallet = await WalletFacade.init({
  configuration: {
    networkId,
    costParameters: { feeBlocksMargin: 5 },
    relayURL: new URL(nodeUrl.replace('https', 'wss')),
    provingServerUrl: new URL('http://127.0.0.1:6300'), // only a transaction needs it, and this example sends none
    indexerClientConnection: indexerPlaceholder,
    txHistoryStorage: new InMemoryTransactionHistoryStorage(WalletEntrySchema, mergeWalletEntries),
  },
  unshielded: (config) =>
    umbra
      .unshielded(config)
      .startWithPublicKey(PublicKey.fromKeyStore(createKeystore({ kind: 'schnorr', secret: seeds.unshielded }, networkId))),
  shielded: (config) => umbra.shielded(config).startWithSeed(seeds.shielded),
  dust: (config) => umbra.dust(config).startWithSeed(seeds.dust),
  transactionLifecycleService: umbra.transactionLifecycleService,
  fetchBlockData: umbra.fetchBlockData,
});
await wallet.start(seeds);
const state = await wallet.waitForSyncedState();
console.log(`Synced in ${((Date.now() - started) / 1000).toFixed(1)} s\n`);

/** 1234567n with 6 decimals: 1.234567, cut after `shown` of them. */
const amount = (value, decimals = 0, shown = decimals) => {
  const digits = value.toString().padStart(decimals + 1, '0');
  const whole = BigInt(digits.slice(0, digits.length - decimals)).toLocaleString('en-US');
  return shown === 0 ? whole : `${whole}.${digits.slice(digits.length - decimals).slice(0, shown)}`;
};

console.log('Addresses');
console.log('  unshielded ', MidnightBech32m.encode(networkId, await wallet.unshielded.getAddress()).toString());
console.log('  shielded   ', MidnightBech32m.encode(networkId, await wallet.shielded.getAddress()).toString());
console.log('  dust       ', DustAddress.codec.encode(networkId, await wallet.dust.getAddress()).toString());

console.log('\nBalances');
console.log('  NIGHT      ', amount(state.unshielded.balances[Token.night] ?? 0n, 6));
console.log('  DUST       ', amount(state.dust.balance(new Date()), 15, 2));
for (const part of ['unshielded', 'shielded'])
  for (const [token, value] of Object.entries(state[part].balances))
    if (value > 0n && !(part === 'unshielded' && token === Token.night)) console.log(`  ${part.padEnd(11)}`, amount(value), 'of token', token);

await wallet.stop();
await connection.close();
