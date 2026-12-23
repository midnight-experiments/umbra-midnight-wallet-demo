# midnight-wallet on UmbraDB

`midnight-wallet` in this repository is a modified version of
[midnight-wallet](https://github.com/midnightntwrk/midnight-wallet). Its unshielded, shielded and Dust wallets sync from an
[UmbraDB](https://github.com/midnightntwrk/umbradb) server instead of a midnight-indexer. The folder is complete: copy it
into your own project.

| Folder | What it is |
|---|---|
| `midnight-wallet` | The modified midnight-wallet |
| `terminal-cli-example` | Syncs a wallet in the console and shows its balances: one short file |
| `web-example` | A web page that uses it, live at https://preprod.midnight-wallet.umbradb.com |

## What is modified

One package is added, `midnight-wallet/packages/umbradb-sync`. Every other package is midnight-wallet's own, from its `main`
at `28f2fa05`. The folder holds the same files as the branch
[`00097-umbradb-sync`](https://github.com/midnightntwrk/midnight-wallet/tree/00097-umbradb-sync) at `ac15503e`.

## Use it in your project

Node 24 and yarn. Copy the folder, build the package once, and install it next to the published SDK:

```bash
cp -R midnight-wallet <your project>/midnight-wallet
cd <your project>/midnight-wallet
yarn install
yarn turbo run dist:publish --filter=@midnightntwrk/wallet-sdk-umbradb-sync
(cd packages/umbradb-sync && npm pack)

cd ..
npm install ./midnight-wallet/packages/umbradb-sync/midnightntwrk-wallet-sdk-umbradb-sync-0.0.1.tgz @midnightntwrk/wallet-sdk
```

Then connect to a deployed UmbraDB:

```typescript
import { connect, umbraWallet } from '@midnightntwrk/wallet-sdk-umbradb-sync';

const connection = await connect({
  umbradbUrl: 'https://preprod.umbradb.com',
  nodeRpcUrl: 'https://rpc.preprod.shielded.tools',
  networkId: 'preprod',
});
const umbra = umbraWallet(connection);
```

`midnight-wallet/packages/umbradb-sync/README.md` shows the whole wallet: starting it, saving and restoring it, and every
option. Each example has a README too.
