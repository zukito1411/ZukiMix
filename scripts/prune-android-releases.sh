#!/usr/bin/env bash
set -euo pipefail

cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
: "${GITHUB_REPOSITORY:?Set the GitHub repository.}"
base_tag="$(jq -er .release_tag tools/apk-branding/base.json)"
release_pattern='^(android(-mobile)?-v[0-9]+\.[0-9]+\.[0-9]+|native-v[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+)$'
releases="$(gh api --paginate --slurp "repos/$GITHUB_REPOSITORY/releases?per_page=100")"
expired="$(jq -r --arg pattern "$release_pattern" --arg base "$base_tag" '
    [ .[][] | select(.draft == false and (.published_at | type == "string") and (.tag_name | test($pattern))) ]
    | sort_by(.published_at, .id) | reverse | .[5:][] | select(.tag_name != $base) | [.id, .tag_name] | @tsv
' <<< "$releases")"
if [[ -z "$expired" ]]; then
    echo 'No published APK releases are past the retention policy.'
    exit 0
fi

while IFS=$'\t' read -r id tag; do
    [[ "$id" =~ ^[0-9]+$ ]]
    [[ "$tag" != "$base_tag" ]]
    release="$(gh api "repos/$GITHUB_REPOSITORY/releases/$id")"
    if jq -e --arg tag "$tag" '.draft == false and .tag_name == $tag' <<< "$release" >/dev/null; then
        gh api --method DELETE "repos/$GITHUB_REPOSITORY/releases/$id" --silent
        echo "Deleted old APK release $tag."
    fi
done <<< "$expired"
