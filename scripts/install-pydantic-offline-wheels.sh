#!/bin/sh
# Fixed build-only CP311 wheel admission, no external index or arbitrary path discovery.
set -eu
test "$#" = 3
python=$1
wheelhouse=$2
lock=$3
test -x "$python" && test -f "$lock" && test -d "$wheelhouse" && test ! -L "$wheelhouse"
# Avoid accidentally dereferencing a venv executable to its base Python.
"$python" -B -c 'import platform,sys; sys.exit(0 if sys.prefix != sys.base_prefix and sys.version_info[:2] == (3,11) and platform.machine() == "x86_64" else "PYDANTIC_OFFLINE_VENV_REQUIRED")'
# The adopted exact lock has one hash-pinned wheel per package. Reject extra
# directory entries or symlinks; pip validates every wheel against its hash.
expected=$(grep -c ' --hash=sha256:' "$lock")
test "$expected" -gt 0
test "$(find "$wheelhouse" -mindepth 1 -maxdepth 1 | wc -l)" -eq "$expected"
test "$(find "$wheelhouse" -mindepth 1 -maxdepth 1 -type f -name '*.whl' | wc -l)" -eq "$expected"
env -u PIP_FIND_LINKS -u PIP_EXTRA_INDEX_URL PIP_CONFIG_FILE=/dev/null "$python" -m pip --disable-pip-version-check install --no-cache-dir --no-index --only-binary=:all: --find-links "$wheelhouse" --require-hashes -r "$lock"
