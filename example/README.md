# Example: a wallet in a web page

A page, and a sync on the command line, that run `../midnight-wallet` on the deployed UmbraDB of Preprod,
`https://preprod.umbradb.com`, and midnight-wallet as it is on the midnight-indexer next to it.

Once, in this folder:

```bash
(cd ../midnight-wallet && yarn install)
(cd ../midnight-wallet && yarn turbo run dist --filter=@midnightntwrk/wallet-sdk-umbradb-sync --filter=@midnightntwrk/wallet-sdk)
ln -s ../midnight-wallet/node_modules node_modules
```

## The page

`web/` is the page: files alone, no server of its own. Each wallet runs whole in a worker of the browser: its keys,
its sync, its proofs. The page asks for a mnemonic, or makes one, and for the package: midnight-wallet-umbradb (this one, on
UmbraDB) or midnight-wallet (classic, on the midnight-indexer). Addresses and token types show short; a click copies the
whole. The look is the Midnight design system's (`web/design/README.md`).

```bash
node web/fetch-keys.mjs      # once: the public proving keys, into web/public/keys
(cd contract && npm ci --ignore-scripts)      # once: midnight-js, for the deposits into a Passport
contract/passport/build.sh      # once: the keys of those deposits (`compact update 0.36.1` first)
cd web && ../../midnight-wallet/node_modules/.bin/vite build      # writes web/dist
```

To try it on this machine, in `web`: `preprod.umbradb.com` answers the pages on its list alone, so the preview server
passes the page's requests on to it under `/umbradb`.

```bash
export VITE_UMBRADB_URL=http://127.0.0.1:10870/umbradb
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

## The sync on the command line

Only reads. It runs in this folder, on Node 24:

```bash
UMBRA_EMPTY=1 node src/launch.ts sync                    # a new, empty wallet
UMBRA_MNEMONIC="$words" node src/launch.ts sync          # your own; the words are taken out of the environment at once
UMBRA_KIND=reference UMBRA_DUST_MODE=events UMBRA_MNEMONIC="$words" node src/launch.ts sync   # on the midnight-indexer
```

It prints times, bytes and requests, and writes `reports/<UMBRA_LABEL>.json` (`sync` without a label). A report holds no
key, no mnemonic, no coin nonce, no position and no nullifier. `src/launch.ts` loads the call log before anything else and
refuses every host but the wallet's own servers; the midnight-indexer gets at most 4 requests at a time and 10 a second.

| Setting | What it does |
|---|---|
| `UMBRA_URL` | Another UmbraDB than `https://preprod.umbradb.com` |
| `UMBRA_FOLLOW_SECONDS` | Goes on following the chain after the sync |
| `UMBRA_SAVE`, `UMBRA_SAVED` | Saves the wallet to a file, starts from one |
| `UMBRA_HISTORY_BEFORE=1` | Reads the history from before the wallet's first sync too |

`node src/run/compare.ts <label> <label>` holds the balances, coins and history of two reports against each other. Give both
syncs the same `UMBRA_DIGEST_KEY` (32 bytes of hex) and the same `UMBRA_DUST_AT` (a time).
