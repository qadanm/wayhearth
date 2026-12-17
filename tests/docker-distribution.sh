#!/bin/sh
set -eu

if [ "$#" -ne 2 ]; then
  echo "Usage: $0 BASE_IMAGE CANDIDATE_IMAGE" >&2
  exit 2
fi

base=$1
candidate=$2
source=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
umask 077
scratch=$(mktemp -d)
instance=wayhearth-pack-review-$(od -An -N8 -tx1 /dev/urandom | tr -d ' \n')
restore_instance=$instance-restore
port=${WAYHEARTH_TEST_PORT:-18878}
restore_port=${WAYHEARTH_TEST_RESTORE_PORT:-18879}
origin=http://127.0.0.1:$port

compose() {
  docker compose --env-file /dev/null -f "$source/compose.yaml" -p "$instance" "$@"
}

restore_compose() {
  WAYHEARTH_ORIGIN=http://127.0.0.1:$restore_port WAYHEARTH_HOST_PORT=$restore_port \
    docker compose --env-file /dev/null -f "$source/compose.yaml" -p "$restore_instance" "$@"
}

cleanup() {
  compose down --volumes >/dev/null 2>&1 || :
  restore_compose down --volumes >/dev/null 2>&1 || :
  rm -rf -- "$scratch"
}

trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

export WAYHEARTH_HOST_PORT=$port WAYHEARTH_ORIGIN=$origin WAYHEARTH_IMAGE=$base
docker image inspect "$base" "$candidate" >/dev/null
compose config --quiet
compose run -T --rm --no-deps wayhearth sh -ec '
  cd /var/lib/wayhearth
  test ! -e wayhearth.sqlite
  node /app/server/cli.ts demo /var/lib/wayhearth/synthetic
  mv synthetic/wayhearth.sqlite ./
  node /app/server/cli.ts init-owner
  test "$(id -u)" -ne 0
  test "$(stat -c %a wayhearth.sqlite)" = 600
  test "$(stat -c %a owner.key)" = 600
'
compose up --detach --no-build --wait --wait-timeout 45
settings=$(docker inspect --format '{{.Config.User}} {{.HostConfig.ReadonlyRootfs}} {{join .HostConfig.CapDrop ","}}' "$(compose ps -q wayhearth)")
test "$settings" = 'node true ALL'
key_fingerprint() {
  compose exec -T wayhearth node --input-type=module -e 'import {createHash} from "node:crypto"; import {readFileSync} from "node:fs"; console.log(createHash("sha256").update(readFileSync("/var/lib/wayhearth/owner.key")).digest("hex"));'
}
identity() {
  "$@" exec -T wayhearth node --input-type=module - <<'NODE'
import {createHash} from 'node:crypto';
import {get} from 'node:http';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const original = JSON.parse(await readFile('/var/lib/wayhearth/synthetic/demo-links.json', 'utf8'));
const host = new URL(process.env.WAYHEARTH_ORIGIN).host;
const views = [];
const request = (path) => new Promise((resolve, reject) => {
  get({host:'127.0.0.1', port:8787, path, headers:{host}}, (response) => {
    const buffers = [];
    response.on('data', (value) => buffers.push(value));
    response.on('end', () => resolve(new Response(Buffer.concat(buffers), {status:response.statusCode, headers:response.headers})));
    response.on('error', reject);
  }).on('error', reject);
});
for (let attempt = 0; attempt < 20; attempt += 1) {
  if ((await request('/healthz').catch(() => null))?.ok) break;
  await new Promise((resolve) => setTimeout(resolve, 250));
}
for (const [kind, link] of Object.entries(original)) {
  const path = new URL(link).pathname;
  const response = await request(path + '/api/snapshot?lang=en');
  assert.equal(response.status, 200);
  assert.match(response.headers.get('cache-control'), /private, no-store/);
  assert.match(response.headers.get('x-robots-tag'), /noindex/);
  const snapshot = await response.json();
  const cal = await request(path + '/calendar.ics?lang=en');
  assert.equal(cal.status, 200);
  const rows = (await cal.text()).split('\r\n');
  const events = rows.filter((row) => /^(?:UID|SUMMARY|DTSTART|DTEND|SEQUENCE)(?:[:;])/.test(row));
  if (kind === 'trip') {
    assert.ok(snapshot.items.length > 0);
    assert.ok(events.some((row) => row.startsWith('UID:')));
  }
  if (kind.startsWith('guest')) {
    const home = await request(path + '/home?lang=en');
    assert.equal(home.status, 200);
    assert.match(await home.text(), /Meet at the reading room/);
  }
  views.push({kind, title: snapshot.title, events});
}
assert.equal(views.length, 3);
console.log(createHash('sha256').update(JSON.stringify(views)).digest('hex'));
NODE
}

identity compose > "$scratch/original.sha"
key_fingerprint > "$scratch/original-key.sha"
compose exec -T wayhearth node server/cli.ts backup /var/lib/wayhearth/review.sqlite
compose exec -T wayhearth cat /var/lib/wayhearth/review.sqlite > "$scratch/review.sqlite"
compose exec -T wayhearth cat /var/lib/wayhearth/synthetic/demo-links.json > "$scratch/synthetic.json"

compose down
export WAYHEARTH_IMAGE=$candidate
compose up --detach --no-build --wait --wait-timeout 45
identity compose > "$scratch/upgraded.sha"
compose exec -T wayhearth test -r /app/public/ui/brand/wayhearth-lockup.svg
compose exec -T wayhearth test -r /app/public/ui/brand/app-maskable-512.png
cmp "$scratch/original.sha" "$scratch/upgraded.sha"
compose exec -T wayhearth node server/cli.ts doctor > "$scratch/doctor.json"
key_fingerprint > "$scratch/upgraded-key.sha"
cmp "$scratch/original-key.sha" "$scratch/upgraded-key.sha"

restore_compose run -T --rm --no-deps wayhearth sh -ec '
  umask 077
  cd /var/lib/wayhearth
  cat > review.sqlite
  node /app/server/cli.ts restore review.sqlite wayhearth.sqlite
  mkdir synthetic
  test "$(stat -c %a wayhearth.sqlite)" = 600
' < "$scratch/review.sqlite"
restore_compose run -T --rm --no-deps wayhearth sh -ec '
  umask 077
  cat > /var/lib/wayhearth/synthetic/demo-links.json
' < "$scratch/synthetic.json"
restore_compose up --detach --no-build --wait --wait-timeout 45
identity restore_compose > "$scratch/restored.sha"
cmp "$scratch/original.sha" "$scratch/restored.sha"

echo "Clean Compose installation and non-root run passed."
echo "The named volume retained all three scoped projections, calendar identities and the owner key after image replacement."
echo "A separate Compose project restored the private backup and preserved all three scoped projections and calendar identities."
