#!/bin/sh
# Starts the test chain. Its data stays between runs; `down.sh remove` first for a new chain.
set -eu
cd "$(dirname "$0")"
mkdir -p data
[ -f data/run.env ] || (umask 077; printf 'HOST_UID=%s\nHOST_GID=%s\nPG_PASSWORD=%s\n' "$(id -u)" "$(id -g)" "$(openssl rand -hex 32)" > data/run.env)
# New volumes belong to root; the containers run as this user, without capabilities.
image=$(docker compose --env-file data/run.env config --images | grep postgres)
for volume in node postgres umbradb; do
  docker volume create --label com.docker.compose.project=umbra-00097 --label com.docker.compose.volume=$volume "umbra-00097_$volume" > /dev/null
  docker run --rm --network none --user 0 --entrypoint chown -v "umbra-00097_$volume:/data" "$image" "$(id -u):$(id -g)" /data
done
docker compose --env-file data/run.env up -d --wait --wait-timeout 60
# The proof server answers once it has its proving keys, which a new container downloads first.
for _ in $(seq 60); do
  if curl -sf -o /dev/null http://127.0.0.1:10851/version; then exit 0; fi
  sleep 1
done
echo 'the proof server does not answer yet' >&2
exit 1
