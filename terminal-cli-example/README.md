# Terminal example

A console program that syncs your Preprod wallet from UmbraDB (`https://preprod.umbradb.com`), prints its addresses and
balances, and exits. It sends no transactions. All the code is in `index.mjs`.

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
