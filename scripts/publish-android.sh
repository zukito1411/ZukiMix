#!/usr/bin/env bash
set -euo pipefail
umask 077
export LC_ALL=C

cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
sdk="${ANDROID_SDK_ROOT:-${ANDROID_HOME:-}}"
: "${sdk:?Set ANDROID_HOME or ANDROID_SDK_ROOT.}"
: "${GITHUB_REPOSITORY:?Set the GitHub repository.}"
: "${GITHUB_SHA:?Set the release commit.}"
: "${GITHUB_RUN_NUMBER:?Set the release number.}"
apksigner="$sdk/build-tools/36.0.0/apksigner"
vault_tag="zukimix-private-signing-vault-v1"
vault_file="ZukiMix-private-signing-vault-v1.tar.gz"
# Pins the signer of ZukiMix 1.0.0 for in-place Android upgrades.
expected="6ecb1d051a00302d9542fe1f87f55c41b6b23262d9b695e4ff4f97a390069f6f"
version="1.0.$GITHUB_RUN_NUMBER"
tag="android-v$version"
asset="ZukiMix-$version.apk"
apk="build/$asset"
initial_branch='ci/signing-bootstrap'
initial_apk='ZukiMix-1.0.0.apk'
initial_blob='f4dfae682eac650d296a2a4a28ae9a9d86cd8eed'
initial_digest='1350413e8a8ad7ff8684c022cc518690e15c7a9db1b55e9e2c0025ba3acc691b'
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT

fail() { echo "::error::$*" >&2; exit 1; }

releases="$(gh api --paginate --slurp "repos/$GITHUB_REPOSITORY/releases?per_page=100")"
vault="$(jq -c --arg tag "$vault_tag" '.[][] | select(.tag_name == $tag)' <<< "$releases")"
if [[ -z "$vault${ANDROID_KEYSTORE_BASE64:-}" ]] && jq -e --arg commit "Commit: $GITHUB_SHA" '
    all(.[][]; .draft or (.tag_name == "android-v1.0.0" and ((.body // "") | split("\n") | index($commit) != null)))
' <<< "$releases" >/dev/null; then
    # The first GitHub release can use the APK signed before the repository was initialized.
    version='1.0.0'
    tag="android-v$version"
    asset="$initial_apk"
    apk="build/$asset"
    if jq -e --arg tag "$tag" --arg asset "$asset" --arg digest "sha256:$initial_digest" '
        any(.[][]; .tag_name == $tag and .draft == false and any(.assets[]; .name == $asset and .digest == $digest))
    ' <<< "$releases" >/dev/null; then
        gh release download "$tag" --pattern "$asset" --dir build --clobber
    else
        gh api --method GET "repos/$GITHUB_REPOSITORY/contents/$initial_apk" -f ref="$initial_branch" |
            jq -er --arg sha "$initial_blob" 'select(.sha == $sha and .encoding == "base64") | .content' |
            base64 --decode > "$apk"
    fi
    printf '%s  %s\n' "$initial_digest" "$apk" | sha256sum --check
else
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
        --out "$apk" build/ZukiMix-unsigned.apk
fi
actual="$("$apksigner" verify --print-certs "$apk" | awk '/Signer #1 certificate SHA-256 digest:/ { print $NF }')"
[[ "$actual" == "$expected" ]] || fail 'The signed APK certificate failed verification.'
"$sdk/build-tools/36.0.0/zipalign" -c 4 "$apk"

printf '%s\n' "Android APK for ZukiMix $version." '' "Commit: $GITHUB_SHA" "Signer SHA-256: $expected" > "$work/notes.md"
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
if [[ "$version" == '1.0.0' ]] && gh api "repos/$GITHUB_REPOSITORY/git/ref/heads/$initial_branch" --silent 2>/dev/null; then
    gh api --method DELETE "repos/$GITHUB_REPOSITORY/git/refs/heads/$initial_branch" --silent
fi
