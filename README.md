# midnight-wallet on UmbraDB: demo

A web page and command-line runs that show `@midnightntwrk/wallet-sdk-umbradb-sync`, the package that lets midnight-wallet
take its chain data from an UmbraDB server instead of a midnight-indexer.

| Folder | What it is |
|---|---|
| `demo/web` | The demo page: static files, each wallet runs whole in the browser |
| `demo/src`, `demo/contract` | Command-line runs: syncs, transfers, a contract, comparisons with the midnight-indexer |
| `localnet` | A test chain in Docker, with its own UmbraDB and proof server |
| `midnight-wallet` | Not kept here: a clone of midnight-wallet, on the branch that holds the package |

## Build the page

```bash
git clone -b 00097-umbradb-sync https://github.com/midnightntwrk/midnight-wallet midnight-wallet
cd midnight-wallet && yarn install
yarn turbo run dist --filter=@midnightntwrk/wallet-sdk-umbradb-sync --filter=@midnightntwrk/wallet-sdk && cd ..

ln -s ../midnight-wallet/node_modules demo/node_modules
node demo/web/fetch-keys.mjs
(cd demo/contract && npm ci --ignore-scripts)
compact update 0.36.1 && demo/contract/passport/build.sh
cd demo/web && ../../midnight-wallet/node_modules/.bin/vite build
```

`demo/README.md` has the rest: trying the page, deploying it, and every run. To use the package in a project of your own,
see its README in `midnight-wallet/packages/umbradb-sync`.
