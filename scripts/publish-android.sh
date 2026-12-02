#!/usr/bin/env bash
set -euo pipefail
umask 077
export LC_ALL=C

cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
sdk="${ANDROID_SDK_ROOT:-${ANDROID_HOME:-}}"
: "${sdk:?Set ANDROID_HOME or ANDROID_SDK_ROOT.}"
: "${GITHUB_REPOSITORY:?Set the GitHub repository.}"
: "${GITHUB_SHA:?Set the release commit.}"
: "${ZUKIMIX_NATIVE_VERSION:?Set the native APK version.}"
: "${ZUKIMIX_NATIVE_UNSIGNED:?Set the unsigned native APK path.}"
apksigner="$sdk/build-tools/37.0.0/apksigner"
vault_tag="zukimix-private-signing-vault-v1"
vault_file="ZukiMix-private-signing-vault-v1.tar.gz"
# Reuse the stable ZukiMix release key for native builds.
expected="6ecb1d051a00302d9542fe1f87f55c41b6b23262d9b695e4ff4f97a390069f6f"
version="$ZUKIMIX_NATIVE_VERSION"
[[ "$version" =~ ^1\.0\.[1-9][0-9]*$ ]]
tag="android-v$version"
asset="ZukiMix-$version.apk"
apk="$(dirname -- "$ZUKIMIX_NATIVE_UNSIGNED")/$asset"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT

fail() { echo "::error::$*" >&2; exit 1; }

releases="$(gh api --paginate --slurp "repos/$GITHUB_REPOSITORY/releases?per_page=100")"
vault="$(jq -c --arg tag "$vault_tag" '.[][] | select(.tag_name == $tag)' <<< "$releases")"
if [[ -n "$vault" ]]; then
    jq -e --arg file "$vault_file" '.draft and any(.assets[]; .name == $file and .size > 0)' <<< "$vault" >/dev/null ||
        fail 'The signing vault must be a private draft containing the original key archive.'
    gh release download "$vault_tag" --pattern "$vault_file" --dir "$work"
    for file in keystore store-password key-alias key-password; do
        tar -xOzf "$work/$vault_file" "$file" > "$work/$file"
        test -s "$work/$file" || fail 'The signing vault is incomplete.'
    done
else
    [[ -n "${ANDROID_KEYSTORE_BASE64:-}" && -n "${ANDROID_KEYSTORE_PASSWORD:-}" &&
       -n "${ANDROID_KEY_ALIAS:-}" && -n "${ANDROID_KEY_PASSWORD:-}" ]] ||
        fail 'Restore the original ZukiMix signing vault or configure all four Android signing secrets.'
    printf '%s' "$ANDROID_KEYSTORE_BASE64" | base64 --decode > "$work/keystore"
    printf '%s\n' "$ANDROID_KEYSTORE_PASSWORD" > "$work/store-password"
    printf '%s\n' "$ANDROID_KEY_ALIAS" > "$work/key-alias"
    printf '%s\n' "$ANDROID_KEY_PASSWORD" > "$work/key-password"
fi

alias="$(cat "$work/key-alias")"
signer="$(keytool -exportcert -keystore "$work/keystore" -alias "$alias" -storepass:file "$work/store-password" |
    sha256sum | cut -d' ' -f1)"
[[ "$signer" == "$expected" ]] || fail 'The key does not match the original ZukiMix APK certificate.'
"$apksigner" sign --ks "$work/keystore" --ks-key-alias "$alias" \
    --ks-pass "file:$work/store-password" --key-pass "file:$work/key-password" \
    --out "$apk" "$ZUKIMIX_NATIVE_UNSIGNED"
actual="$("$apksigner" verify --print-certs "$apk" | awk '/certificate SHA-256 digest:/ { print tolower($NF) }' | sort -u)"
[[ "$actual" == "$expected" ]] || fail 'The signed APK certificate failed verification.'
"$sdk/build-tools/37.0.0/zipalign" -c -P 16 4 "$apk"

upstream="$(jq -er .tag tools/metrolist/upstream.json)"
printf '%s\n' "ZukiMix $version, based on Metrolist $upstream." '' \
    'Android package: com.zukito.zukimix. Google sign-in is optional; microG is not required.' \
    'The previous compiled native APK uses a different Android package and can remain installed.' '' \
    "Source: https://github.com/$GITHUB_REPOSITORY/tree/$GITHUB_SHA" \
    'License: GPL-3.0; upstream notices and complete fork source are included in the repository.' '' \
    "Commit: $GITHUB_SHA" "Signer SHA-256: $expected" > "$work/notes.md"
latest=--latest=false
main_head="$(gh api "repos/$GITHUB_REPOSITORY/git/ref/heads/main" --jq .object.sha)"
if [[ "$main_head" == "$GITHUB_SHA" ]]; then latest=--latest; fi

existing="$(jq -c --arg tag "$tag" '.[][] | select(.tag_name == $tag)' <<< "$releases")"
if [[ -n "$existing" ]]; then
    jq -e --arg commit "Commit: $GITHUB_SHA" --arg cert "Signer SHA-256: $expected" '
        (.body // "" | split("\n")) | index($commit) != null and index($cert) != null
    ' <<< "$existing" >/dev/null || fail 'The release belongs to a different build.'
    if ! jq -e --arg asset "$asset" 'any(.assets[]; .name == $asset and .size > 0)' <<< "$existing" >/dev/null; then
        gh release upload "$tag" "$apk" --clobber
    fi
    if [[ "$(jq -r '.draft' <<< "$existing")" == true ]]; then
        gh release edit "$tag" --draft=false "$latest"
    fi
else
    gh release create "$tag" "$apk" --target "$GITHUB_SHA" "$latest" --title "ZukiMix $version" --notes-file "$work/notes.md"
fi

release="$(gh release view "$tag" --json isDraft,assets,url)"
jq -er --arg asset "$asset" 'select(.isDraft == false and any(.assets[]; .name == $asset and .size > 0)) | .url' <<< "$release"
