#!/usr/bin/env bash
set -euo pipefail

: "${GITHUB_REPOSITORY:?Set the GitHub repository.}"
release_pattern='^android(-mobile)?-v[0-9]+\.[0-9]+\.[0-9]+$'
releases="$(gh api --paginate --slurp "repos/$GITHUB_REPOSITORY/releases?per_page=100")"
expired="$(jq -r --arg pattern "$release_pattern" '
    [ .[][] | select(.draft == false and (.published_at | type == "string") and (.tag_name | test($pattern))) ]
    | sort_by(.published_at, .id) | reverse | .[5:][] | [.id, .tag_name] | @tsv
' <<< "$releases")"
if [[ -z "$expired" ]]; then
    echo 'At most five published APK releases are present.'
    exit 0
fi

while IFS=$'\t' read -r id tag; do
    [[ "$id" =~ ^[0-9]+$ ]]
    release="$(gh api "repos/$GITHUB_REPOSITORY/releases/$id")"
    if jq -e --arg tag "$tag" '.draft == false and .tag_name == $tag' <<< "$release" >/dev/null; then
        gh api --method DELETE "repos/$GITHUB_REPOSITORY/releases/$id" --silent
        echo "Deleted old APK release $tag."
    fi
done <<< "$expired"
