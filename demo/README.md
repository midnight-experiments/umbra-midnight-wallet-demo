# Demo and comparison harness of spec 00097

Runs midnight-wallet on UmbraDB (the package `@midnightntwrk/wallet-sdk-umbradb-sync` of `../midnight-wallet`) and, as
the reference, midnight-wallet as it is on the midnight-indexer. Build the package first:

```bash
cd ../midnight-wallet/packages/umbradb-sync && ../../node_modules/.bin/tsc -b tsconfig.build.json
```

Every run goes through `src/launch.ts`, which loads the call log before anything else and refuses every host but the
wallet's own servers. Reports are written to `reports/<UMBRA_LABEL>.json`; none holds a key, a mnemonic, a coin nonce, a
position or a nullifier.

## The page

`web/` is the demo page: files alone, no server of its own. Each wallet runs whole in a worker of the browser: its keys,
its sync, its proofs. The page asks for a mnemonic, or makes one, and for the package: midnight-wallet-umbradb (this one, on
UmbraDB) or midnight-wallet (classic, on the midnight-indexer). Addresses and token types show short; a click copies the
whole. The look is the Midnight design system's (`web/design/README.md`).

```bash
node web/fetch-keys.mjs      # once: the public proving keys, into web/public/keys
(cd contract && npm ci --ignore-scripts)      # once: midnight-js, for the deposits into a Passport
contract/passport/build.sh      # once: the keys of those deposits (`compact update 0.36.1` first)
cd web && ../../midnight-wallet/node_modules/.bin/vite build      # writes web/dist
```

To try it on this machine, build it for the local Preprod UmbraDB, which answers any origin:

```bash
export VITE_UMBRADB_URL=http://127.0.0.1:10620
../../midnight-wallet/node_modules/.bin/vite build --outDir dist-local
../../midnight-wallet/node_modules/.bin/vite preview --outDir dist-local --port 10870
```

It sends on Preprod without a second question. The words go from the form to the wallet's worker and are not stored; "Save in
this browser" keeps the wallet's state, not its words.

### Deploying it

Put `web/dist` on any host that serves files over https, at the root or in a folder.

- **UmbraDB has to allow the page's origin**: its `apiCorsOrigins` setting, or the proxy before it. `preprod.umbradb.com`
  allows a list of origins; an origin that is not on it reads "UmbraDB did not answer".
- **Headers**: `dist/_headers` holds them for Cloudflare Pages and Netlify; another host needs the same ones set its own
  way. They limit the page to the wallet's servers and isolate it, which gives the first scan its threads.
- **Proving keys**: `web/public/keys` (19 public files, 42 MB) goes along, as their own host answers no page. The page
  loads one when a proof needs it and checks it against the hash the ledger declares.

Build settings, all optional: `VITE_UMBRADB_URL` (`https://preprod.umbradb.com`), `VITE_NODE_URL`, `VITE_INDEXER_URL`,
`VITE_NETWORK_ID`, and `VITE_PROOF_SERVER_URL`: a proof server in place of the page's own prover. It is faster, and learns
the private inputs of every proof.

In the page, a transfer of NIGHT proves in 10 s (Chrome) to 23 s (Firefox), a shielded one in 102 s and with up to 2.6 GB of memory
(Chrome): one proof at a time (`web/proof-worker.ts`), as the SDK's prover starts all at once and Chrome closed the page.

### Sending to a Passport

A Midnight Passport account is a contract, and a normal send cannot pay a contract. "Send to a Passport instead" takes the
account's contract address and calls its `deposit_unshielded` or `deposit_shielded`; the wallet pays for the call, proves
it and submits it like any other transaction. A shielded deposit carries a note with the coin, encrypted to the account's
key: the owner finds the coin through it.

- The page reads the account from the wallet's own server and refuses, before anything is spent, a contract that is not a
  Passport account, one with other deposit circuits than the page has keys for, and one its owner has not finished.
- `contract/passport/deposit.compact` holds the two circuits alone. `build.sh` checks their keys against the hashes the
  Passport SDK 0.1.0-beta.0 publishes; an account of another version needs its own.
- With `VITE_PROOF_SERVER_URL` there is no such link: the SDK gives a proof server no keys for a contract's circuits.

### Checking it

`PUPPETEER=<folder of puppeteer-core> node web/check.mjs <url> <file with the words, or "new"> start send-shielded=25 …`
drives the page in the installed Chrome. The desktop app's own browser pane does not start the SDK's proof workers: sends
fail there, everything else works.

## Runs

| Command | What it does |
|---|---|
| `UMBRA_LABEL=<name> ./with.sh A sync` (or `B`, `empty`) | First sync on Preprod, read only. `UMBRA_FOLLOW_SECONDS`, `UMBRA_HISTORY_BEFORE=1`, `UMBRA_SAVE=<file>`, `UMBRA_SAVED=<file>` |
| `UMBRA_KIND=reference UMBRA_DUST_MODE=events UMBRA_LABEL=<name> ./with.sh A sync` | The same wallet on the midnight-indexer, at most 4 requests at a time and 10 a second (about 16 minutes); two at once with `UMBRA_INDEXER_SHARE=2` each |
| `node src/run/compare.ts <label> <label>` | Balances, coins and history of two reports |
| `UMBRA_URL=http://127.0.0.1:10860 ./with.sh empty recovery cut` (or `silent`) | UmbraDB goes away behind a proxy, and comes back |
| `./five.sh` | Five first syncs a wallet, on an idle machine; smallest, median, largest |
| `UMBRA_NETWORK=localnet UMBRA_LABEL=<name> node src/launch.ts transfers` | Test chain: NIGHT, shielded token, Dust registration, both ways |
| `UMBRA_NETWORK=localnet UMBRA_LABEL=mismatch node src/launch.ts mismatch` | Test chain: an output whose ciphertext names another coin, next to an honest payment (question 8) |
| `… UMBRA_SEED_FILE=state/localnet/genesis.seed … contract` | Test chain: deploys a counter contract and calls it (`npm install` in `contract/` first) |
| `… UMBRA_SEED_FILE=state/localnet/genesis-3.seed … fees 12` | Test chain: fees from a Dust state that many minutes old |
| `… UMBRA_SEED_FILE=state/localnet/genesis.seed … passport deploy`, then `… passport read <identifier>…` | Test chain: an account like a Passport's, to pay from the page (`PASSPORT=<address> node web/check.mjs … passport-shielded=70`), and what its owner finds |
| `… saved` | Test chain: a saved wallet loaded with and without coins that came meanwhile |
| `browser/run.sh chrome chrome-gpu 'network=localnet&wallet=genesis&send=1&scan=gpu'` | The wallet in a browser's worker (`firefox`, `safari`; `scan=cpu`); `(cd browser && ../../midnight-wallet/node_modules/.bin/vite build)` first |

The test chain is `../localnet` (`up.sh`, `down.sh`). Its seeds are public development seeds or random ones. Runs that
send refuse any other network, but for two, once their transactions on Preprod are approved (the proof server of the test
chain has to run):

| Command | What it sends on Preprod |
|---|---|
| `UMBRA_PREPROD_SENDS=approved node --no-warnings src/preprod.ts <name>` | A to B and back: 1 NIGHT, 1,000 of an unshielded and of a shielded token. B to a new wallet and back: 500 NIGHT, with a Dust registration |
| `./after-sends.sh contract <name>` | From B: a counter contract and one call of it |

`./after-sends.sh compare <name>` then holds A, B and every history entry of those transactions against midnight-wallet on
the indexer (a reference's history is read once it has stopped changing), and `node chain-spends.mjs <height> …` gives the
Dust each transaction of a block paid.
