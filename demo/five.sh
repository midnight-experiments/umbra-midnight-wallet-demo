#!/bin/sh
# First syncs of wallets A and B and of an empty one, five each, one at a time: ./five.sh [runs] [prefix]
# The machine has to be idle; what else ran is written into the summary by hand. Then: node src/run/summary.ts <prefix>
set -eu
cd "$(dirname "$0")"
runs=${1:-5}; prefix=${2:-five}
for run in $(seq "$runs"); do
  for wallet in A B empty; do
    UMBRA_LABEL="$prefix-$wallet-$run" ./with.sh "$wallet" sync > /dev/null 2>&1 || echo "$wallet $run failed"
  done
done
exec node --no-warnings src/run/summary.ts "$prefix"
