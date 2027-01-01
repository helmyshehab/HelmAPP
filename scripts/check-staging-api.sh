#!/usr/bin/env bash
set -euo pipefail

: "${API:?Set API to the staging /v1 base URL}"
: "${ORIGIN:?Set ORIGIN to the staging preview origin}"
: "${PREVIEW_URL:?Set PREVIEW_URL to the staging preview URL}"
: "${EXPECTED_PREVIEW_SHA:?Set EXPECTED_PREVIEW_SHA to the full staging release SHA}"

if [[ ! "$EXPECTED_PREVIEW_SHA" =~ ^[a-f0-9]{40}$ ]]; then
  printf '::error::Expected staging release SHA must contain 40 lowercase hex characters.\n' >&2
  exit 1
fi

response_dir=$(mktemp -d)
trap 'rm -rf "$response_dir"' EXIT
request=(curl --silent --show-error --connect-timeout 8 --max-time 20)

check_preview() {
  local attempt
  for attempt in 1 2 3 4 5 6; do
    if "${request[@]}" --fail --max-time 10 \
      "${PREVIEW_URL%/}/main.dart.js?verify=${EXPECTED_PREVIEW_SHA}-${attempt}" \
      -o "$response_dir/bundle.js" \
      && grep -Fq "$EXPECTED_PREVIEW_SHA" "$response_dir/bundle.js"; then
      printf 'Deployed preview contains %s\n' "$EXPECTED_PREVIEW_SHA"
      return
    fi
    printf 'Waiting for preview %s (attempt %s/6)\n' "$EXPECTED_PREVIEW_SHA" "$attempt"
    if [[ "$attempt" != 6 ]]; then
      sleep 5
    fi
  done
  printf '::error::Live preview did not serve %s within the propagation window.\n' "$EXPECTED_PREVIEW_SHA" >&2
  return 1
}

check_preview

# The free staging service can take about a minute to wake.
"${request[@]}" --fail --max-time 75 --retry 4 --retry-delay 5 --retry-max-time 130 \
  "$API/ready" -o "$response_dir/ready.json" \
  -w 'Readiness HTTP %{http_code}, connect %{time_connect}s, total %{time_total}s\n'
jq -e '.status == "ok" and .checks.database == "ok"' "$response_dir/ready.json"

check_api_revision() {
  local attempt backend_sha
  for attempt in 1 2 3 4 5 6; do
    if ! backend_sha=$(
      "${request[@]}" --fail --max-time 8 -H 'Cache-Control: no-cache' \
        "$API/meta" -o "$response_dir/meta.json" &&
        jq -er '.buildSha | strings | select(test("^[a-f0-9]{40}$"))' "$response_dir/meta.json"
    ); then
      backend_sha=unavailable
    fi
    if [[ "$backend_sha" == "$EXPECTED_PREVIEW_SHA" ]]; then
      printf 'Staging API build SHA: %s (matches deployed preview)\n' "$backend_sha"
      return
    fi
    printf 'Waiting for staging API build %s (observed %s, attempt %s/6)\n' \
      "$EXPECTED_PREVIEW_SHA" "$backend_sha" "$attempt"
    if [[ "$attempt" != 6 ]]; then
      sleep 5
    fi
  done
  printf '::error::Staging API revision mismatch: expected %s, observed %s after the propagation window.\n' \
    "$EXPECTED_PREVIEW_SHA" "$backend_sha" >&2
  return 1
}

check_api_revision

check_origin() {
  if ! tr -d '\r' < "$response_dir/headers" |
    grep -Fix "access-control-allow-origin: $ORIGIN" >/dev/null; then
    printf '::error::Response did not allow browser origin %s.\n' "$ORIGIN" >&2
    return 1
  fi
}

check_catalog() {
  local path=$1
  printf 'Checking %s\n' "$path"
  "${request[@]}" --fail -H "Origin: $ORIGIN" "$API/$path" \
    -D "$response_dir/headers" -o "$response_dir/catalog.json" \
    -w 'Catalog HTTP %{http_code}, total %{time_total}s\n'
  check_origin
  jq -e '.items | type == "array" and length > 0' "$response_dir/catalog.json"
}

check_catalog 'destinations?limit=12&offset=0'
check_catalog 'packages'

preflight_status=$("${request[@]}" -X OPTIONS -H "Origin: $ORIGIN" \
  -H 'Access-Control-Request-Method: GET' -H 'Access-Control-Request-Headers: authorization' \
  "$API/trips/demo-bookings" -D "$response_dir/headers" -o /dev/null -w '%{http_code}')
printf 'Trips browser preflight HTTP %s\n' "$preflight_status"
test "$preflight_status" = 204
check_origin
tr -d '\r' < "$response_dir/headers" | grep -Eiq '^access-control-allow-headers: *(.*, *)?authorization( *,.*)?$'

trips_status=$("${request[@]}" -H "Origin: $ORIGIN" "$API/trips/demo-bookings" \
  -D "$response_dir/headers" -o /dev/null -w '%{http_code}')
printf 'Trips without a session HTTP %s\n' "$trips_status"
test "$trips_status" = 401
check_origin
