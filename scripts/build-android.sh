#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."

sdk="${ANDROID_SDK_ROOT:-${ANDROID_HOME:-}}"
: "${sdk:?Set ANDROID_HOME or ANDROID_SDK_ROOT to an Android SDK with Build Tools 36.0.0.}"

exec python3 -B tools/apk-branding/build_update.py --build-tools "$sdk/build-tools/36.0.0" "$@"
