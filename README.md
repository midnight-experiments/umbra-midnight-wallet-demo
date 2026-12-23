# midnight-wallet on UmbraDB

A Midnight wallet normally gets its coins and balances from a midnight-indexer. This repository has a version of
[midnight-wallet](https://github.com/midnightntwrk/midnight-wallet) that gets them from an
[UmbraDB](https://github.com/midnightntwrk/umbradb) server instead.

Try it in the browser: https://preprod.midnight-wallet.umbradb.com

| Folder | What it is |
|---|---|
| `midnight-wallet` | The official midnight-wallet plus one new package, `umbradb-sync`, which syncs the wallet from UmbraDB |
| `terminal-cli-example` | A small console program: syncs your wallet and prints its balances |
| `web-example` | The web page behind the link above |

## Run the terminal example

You need Node 24 and yarn. It uses the Preprod network and sends no transactions.

```bash
git clone https://github.com/midnight-experiments/umbra-midnight-wallet-poc.git
cd umbra-midnight-wallet-poc/terminal-cli-example

npm run wallet      # installs and builds the midnight-wallet folder
npm install
MNEMONIC_WALLET="your wallet words" npm start
```

## Use it in your own project

1. Copy the `midnight-wallet` folder into your project and build the new package:

   ```bash
   cd midnight-wallet
   yarn install
   yarn turbo run dist:publish --filter=@midnightntwrk/wallet-sdk-umbradb-sync
   (cd packages/umbradb-sync && npm pack)
   cd ..
   ```

2. Install it together with the official wallet SDK from npm:

   ```bash
   npm install ./midnight-wallet/packages/umbradb-sync/midnightntwrk-wallet-sdk-umbradb-sync-*.tgz @midnightntwrk/wallet-sdk
   ```

3. Connect to an UmbraDB server and start the wallet from that connection.
   [`terminal-cli-example/index.mjs`](terminal-cli-example/index.mjs) is a complete program to copy from, and the
   [package's README](midnight-wallet/packages/umbradb-sync/README.md) explains saving a wallet, the options, and what each
   server learns about it.

## Release the package

[Releases](https://github.com/midnight-experiments/umbra-midnight-wallet-poc/releases) hold the new package as one file.
To make a new one:

1. Raise `version` in `midnight-wallet/packages/umbradb-sync/package.json`, and the file name in the README next to it.
   Push both to `main`.
2. Push a tag with that version:

   ```bash
   git tag umbradb-sync-0.0.2 && git push origin umbradb-sync-0.0.2
   ```

GitHub then runs the package's tests, builds the file and publishes it. Never replace a published file: projects that use it
check its hash, so any change needs a new version.

## Differences from the official midnight-wallet

- **Added:** the package [`midnight-wallet/packages/umbradb-sync`](midnight-wallet/packages/umbradb-sync).
- **Unchanged:** the code of every other package. It is the official `main` branch at commit `28f2fa05`.

The same code is on the [`00097-umbradb-sync`](https://github.com/midnightntwrk/midnight-wallet/tree/00097-umbradb-sync)
branch of the official repository.
