#!/bin/sh
# Runs the page once in an installed browser with a throwaway profile and prints what it found:
#   browser/run.sh chrome|firefox|safari <label> 'network=localnet&wallet=genesis&send=1&scan=gpu'
# Build first: (cd browser && vite build). The result is kept in reports/browser-<label>.json.
set -eu
cd "$(dirname "$0")"
browser=$1; label=$2; query=$3; port=${PORT:-10880}
profile=$(mktemp -d "${TMPDIR:-/tmp}/umbradb-sync-browser.XXXXXX")
result="$PWD/../reports/browser-$label.json"; rm -f "$result"
RESULT_FILE="$result" ../../midnight-wallet/node_modules/.bin/vite preview --port "$port" > "$profile/server.log" 2>&1 &
server=$!
trap 'kill $server $page 2>/dev/null || true; sleep 1; rm -rf "$profile"' EXIT
page=
sleep 1
url="http://127.0.0.1:$port/?$query"
case "$browser" in
  chrome) "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --user-data-dir="$profile/chrome" \
    --no-first-run --no-default-browser-check --disable-background-networking --disable-sync --enable-unsafe-webgpu "$url" > "$profile/browser.log" 2>&1 & ;;
  firefox) mkdir "$profile/firefox"
    printf 'user_pref("datareporting.policy.dataSubmissionEnabled", false);\nuser_pref("app.update.enabled", false);\nuser_pref("dom.webgpu.enabled", true);\n' > "$profile/firefox/user.js"
    /Applications/Firefox.app/Contents/MacOS/firefox --headless --no-remote --profile "$profile/firefox" "$url" > "$profile/browser.log" 2>&1 & ;;
  # The user's own Safari, in the background: it has no throwaway profile, and the page's tab stays open.
  safari) open -g -a Safari "$url"; sleep 100000 & ;;
esac
page=$!
for _ in $(seq "${LIMIT:-90}"); do [ -s "$result" ] && break; sleep 1; done
[ -s "$result" ] || { echo "no result from $browser"; tail -5 "$profile/browser.log" "$profile/server.log"; exit 1; }
python3 - "$result" <<'P'
import json, sys
r = json.load(open(sys.argv[1])); x = r['result']
print(json.dumps({'agent': r['agent'][-60:], 'gpu': r['gpu'], 'isolated': r['isolated'], 'refused': r['refused'] + x.get('refused', []),
  **({'error': x['error'][:1500]} if 'error' in x else {'ms': x['ms'], 'sent': x['sent'], 'saved': x['saved'], 'hosts': x['hosts'],
  'coins': {k: len(v) for k, v in x['snapshot']['coins'].items()}, 'synced': x['snapshot']['synced'], 'lines': x.get('lines'), 'entries': x.get('entries') if not x['saved']['history'] else None, 'calls': len(x['privateCalls'])})}, indent=1))
P
