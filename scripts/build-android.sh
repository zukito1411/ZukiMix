#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."

: "${ANDROID_SDK_ROOT:=${ANDROID_HOME:-}}"
: "${ANDROID_SDK_ROOT:?Set ANDROID_SDK_ROOT to an Android SDK with Platform 35 and Build Tools 36.0.0.}"
build_tools="$ANDROID_SDK_ROOT/build-tools/36.0.0"
platform="$ANDROID_SDK_ROOT/platforms/android-35/android.jar"
javac="${ZUKIMIX_JAVAC:-javac}"
version_code="${ZUKIMIX_VERSION_CODE:-1}"
[[ "$version_code" =~ ^[1-9][0-9]{0,8}$ ]] || { echo 'Invalid Android version code.' >&2; exit 1; }
version="1.0.$((version_code - 1))"

mkdir -p build
temporary="$(mktemp -d)"
trap 'rm -rf -- "$temporary"' EXIT
mkdir -p "$temporary/classes" "$temporary/dex"

"$build_tools/aapt2" compile --dir android/res -o "$temporary/resources.zip"
"$build_tools/aapt2" link -I "$platform" --manifest android/AndroidManifest.xml --java "$temporary" \
    --min-sdk-version 24 --target-sdk-version 35 --version-code "$version_code" --version-name "$version" \
    -A android/assets -o "$temporary/app.apk" "$temporary/resources.zip"

mapfile -d '' -t code < <(find android/java "$temporary/com" -name '*.java' -print0)
"$javac" -encoding UTF-8 -source 8 -target 8 -bootclasspath "$platform:$build_tools/core-lambda-stubs.jar" \
    -d "$temporary/classes" "${code[@]}"
mapfile -d '' -t classes < <(find "$temporary/classes" -name '*.class' -print0)
"$build_tools/d8" --release --min-api 24 --lib "$platform" --output "$temporary/dex" "${classes[@]}"
zip -q -j "$temporary/app.apk" "$temporary/dex/classes.dex"
"$build_tools/zipalign" -f 4 "$temporary/app.apk" build/ZukiMix-unsigned.apk

if [[ -n "${ZUKIMIX_KEYSTORE:-}" ]]; then
    : "${ZUKIMIX_KEYSTORE_PASSWORD:?Provide the password for the release keystore.}"
    export ZUKIMIX_KEYSTORE_PASSWORD
    "$build_tools/apksigner" sign --ks "$ZUKIMIX_KEYSTORE" --ks-pass env:ZUKIMIX_KEYSTORE_PASSWORD \
        --out "build/ZukiMix-$version.apk" build/ZukiMix-unsigned.apk
    "$build_tools/apksigner" verify "build/ZukiMix-$version.apk"
fi
