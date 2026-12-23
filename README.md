# midnight-wallet on UmbraDB: proof of concept

A web page and a command-line sync that show `@midnightntwrk/wallet-sdk-umbradb-sync`, the package that lets midnight-wallet
take its chain data from an UmbraDB server instead of a midnight-indexer. Both use the deployed UmbraDB of Preprod,
`https://preprod.umbradb.com`. The page is live at https://preprod.midnight-wallet.umbradb.com.

| Folder | What it is |
|---|---|
| `demo/web` | The demo page: static files, each wallet runs whole in the browser |
| `demo/src` | The wallet code the page uses, and a sync on the command line |
| `demo/contract` | The two deposits of a Midnight Passport account, for "Send to a Passport instead" |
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

`demo/README.md` has the rest: trying the page on your machine, deploying it, and the command-line sync. To use the package in a project of your own,
see its README in `midnight-wallet/packages/umbradb-sync`.
