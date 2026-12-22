#!/bin/sh
# Runs a harness command for test wallet A or B, or an empty one, with the comparison's shared digest key and Dust time:
#   ./with.sh A|B|empty <run> [argument…]       with UMBRA_KIND, UMBRA_LABEL, … set by the caller
set -eu
cd "$(dirname "$0")"
wallet=$1; shift
UMBRA_DIGEST_KEY=$(cat state/digest.key); UMBRA_DUST_AT=$(cat state/dust-at); export UMBRA_DIGEST_KEY UMBRA_DUST_AT
case "$wallet" in
  A|B) exec "$HOME/todo/Umbra/resources/00100-android-native-wallet/with-wallet.sh" "PSS_MNEMONIC_$wallet" node --no-warnings src/launch.ts "$@" ;;
  empty) UMBRA_EMPTY=1 exec node --no-warnings src/launch.ts "$@" ;;
  *) echo "A, B or empty" >&2; exit 2 ;;
esac
