# Terminal example

Starts a wallet in the console, syncs it from the deployed UmbraDB of Preprod, `https://preprod.umbradb.com`, shows its
balances, and ends. It sends nothing. All of it is `index.mjs`.

Once, in this folder, with Node 24 and yarn:

```bash
npm run wallet      # installs and builds ../midnight-wallet
npm install
```

Then:

```bash
MNEMONIC_WALLET="a b c d ..." npm start
```

To keep the words out of your shell's history, put the `MNEMONIC_WALLET="..."` line into a file named `.env` in this folder,
which git ignores, and run `npm start` alone.
