#!/usr/bin/env bash
set -euo pipefail

project="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
source_dir="$project/metrolist"
variant=debug
output_dir="$project/build/metrolist"
checks=false
build_number=
extra_args=()

while (($#)); do
    case "$1" in
        --variant) variant="${2:?Missing variant}"; shift 2 ;;
        --output-dir) output_dir="${2:?Missing output directory}"; shift 2 ;;
        --build-number) build_number="${2:?Missing build number}"; shift 2 ;;
        --checks) checks=true; shift ;;
        --) shift; extra_args=("$@"); break ;;
        *) echo "Unknown option: $1" >&2; exit 2 ;;
    esac
done

case "$variant" in
    debug) task=assembleDebug ;;
    izzy) task=assembleIzzy ;;
    release) task=assembleRelease ;;
    *) echo 'Variant must be debug, izzy, or release.' >&2; exit 2 ;;
esac

tasks=(":androidApp:$task")
if $checks; then
    [[ "$variant" == debug ]] || { echo 'Run --checks separately with the debug variant.' >&2; exit 2; }
    tasks+=(:androidApp:lintDebug :androidApp:testDebugUnitTest :shared:testAndroidHostTest :androidApp:ktlintCheck :shared:ktlintCheck)
fi
if [[ -n "$build_number" ]]; then
    [[ "$build_number" =~ ^[1-9][0-9]{0,8}$ ]] || { echo 'Invalid build number.' >&2; exit 2; }
    extra_args+=("-PzukimixVersionCode=$((100000 + build_number))")
fi

[[ -f "$source_dir/metroproto/listentogether.proto" ]] || {
    echo 'The pinned protocol sources are missing. See tools/metrolist/README.md.' >&2; exit 1;
}
sdk="${ANDROID_SDK_ROOT:-${ANDROID_HOME:-}}"
windows_java="${ZUKIMIX_WINDOWS_JAVA:-/mnt/c/Program Files/Android/Android Studio/jbr/bin/java.exe}"

if [[ -x "$windows_java" ]] && command -v wslpath >/dev/null; then
    sdk="${sdk:-/mnt/c/Users/$USER/AppData/Local/Android/Sdk}"
    [[ -d "$sdk" ]] || { echo 'Set ANDROID_SDK_ROOT to the Windows Android SDK directory.' >&2; exit 1; }
    sdk_windows="$(wslpath -w "$sdk")"
    printf 'sdk.dir=%s\n' "${sdk_windows//\\/\\\\}" > "$source_dir/local.properties"
    "$windows_java" -jar "$(wslpath -w "$source_dir/gradle/wrapper/gradle-wrapper.jar")" \
        -p "$(wslpath -w "$source_dir")" "${tasks[@]}" --no-scan --console=plain "${extra_args[@]}"
else
    : "${sdk:?Set ANDROID_SDK_ROOT or ANDROID_HOME to an Android SDK.}"
    export ANDROID_SDK_ROOT="$sdk"
    (cd -- "$source_dir" && bash ./gradlew "${tasks[@]}" --no-scan --console=plain "${extra_args[@]}")
fi

mkdir -p -- "$output_dir"
mapfile -t apks < <(find "$source_dir/androidApp/build/outputs/apk/$variant" -maxdepth 1 -name '*.apk' -type f)
[[ ${#apks[@]} == 1 ]] || { echo 'Expected one universal APK.' >&2; exit 1; }
if [[ "$variant" == debug ]]; then
    destination="$output_dir/ZukiMix-Metrolist-preview.apk"
else
    destination="$output_dir/ZukiMix-unsigned.apk"
fi
cp -- "${apks[0]}" "$destination"
echo "ZukiMix APK: $destination"
