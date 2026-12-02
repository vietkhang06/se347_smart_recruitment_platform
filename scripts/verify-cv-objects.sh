#!/usr/bin/env bash
set -euo pipefail

# Metadata arrives on stdin as base64(path)|size|sha256, never as shell code.
while IFS='|' read -r encoded expected_size expected_hash; do
    [[ -n "$encoded" ]] || continue
    expected_hash=${expected_hash%$'\r'}
    relative=$(printf '%s' "$encoded" | base64 -d)
    resolved=$(realpath -e -- "/source/$relative") || { echo 'Missing referenced CV object.' >&2; exit 1; }
    [[ "$resolved" == /source/* && -f "$resolved" ]] || { echo 'CV object escapes storage or is not a file.' >&2; exit 1; }
    actual_size=$(stat -c '%s' -- "$resolved")
    actual_hash=$(sha256sum -- "$resolved")
    actual_hash=${actual_hash%% *}
    [[ "$actual_size" == "$expected_size" && "$actual_hash" == "$expected_hash" ]] || {
        echo 'CV content/metadata mismatch (size or SHA256).' >&2; exit 1;
    }
done
find /source -type f -printf '.' | wc -c
