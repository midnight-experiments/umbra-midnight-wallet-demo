#!/bin/sh
# What follows `src/preprod.ts` once its report says passed. `contract`: the contract from wallet B. `compare`:
# midnight-wallet on the indexer for A and B side by side, each with half of the indexer's limit, then a fresh read-only
# sync of each from UmbraDB, and every comparison.   ./after-sends.sh contract|compare <run label>
set -u
cd "$(dirname "$0")"
run=$2
grep -q '^ "passed": true' "reports/$run.json" || { echo "the sends did not pass: nothing more is run"; exit 1; }
if [ "$1" = contract ]; then
  UMBRA_PREPROD_SENDS=approved UMBRA_LABEL="$run-contract" ./with.sh B contract
  exit
fi
side() {
  UMBRA_KIND=reference UMBRA_DUST_MODE=events UMBRA_INDEXER_SHARE=2 UMBRA_LABEL="$run-reference-$1" ./with.sh "$1" sync > "state/$run-reference-$1.log" 2>&1
  echo "reference $1 ended with $?"
  UMBRA_LABEL="$run-fresh-$1" ./with.sh "$1" sync > "state/$run-fresh-$1.log" 2>&1
  echo "fresh $1 ended with $?"
}
side A & side B & wait
for wallet in A B; do
  echo "== $wallet: values"; node src/run/compare.ts "$run-fresh-$wallet" "$run-reference-$wallet"; echo "ended with $?"
  echo "== $wallet: entries of the sends"; node src/run/compare-entries.ts "$run" "$run-$wallet" "$run-reference-$wallet"; echo "ended with $?"
done
echo "== B: entries of the contract"; node src/run/compare-entries.ts "$run-contract" "$run-contract" "$run-reference-B"; echo "ended with $?"
