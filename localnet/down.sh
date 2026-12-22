#!/bin/sh
# Stops the containers and keeps them, so the proof server keeps its keys. `down.sh remove` removes them and the chain.
set -eu
cd "$(dirname "$0")"
if [ "${1:-}" = remove ]; then docker compose --env-file data/run.env down --volumes; else docker compose --env-file data/run.env stop; fi
