# Legacy ZukiMix Native UI updates

The primary Android app now uses Metrolist source; see the [project README](../../README.md).
This directory preserves the previous compiled APK workflow.

The [published Native UI 9.47.52 APK](https://github.com/zukito1411/ZukiMix/releases/download/android-v1.0.16/ZukiMix-Native-UI-9.47.52.apk)
is the legacy base. The build verifies its SHA-256 and Android signature.
It produces an exact copy when there are no native changes.

## Build an update

Add compiled APK entry files under `updates/`, using their paths inside the
APK. For example, `updates/res/example.xml` replaces `res/example.xml`. Keep
all changes needed since the pinned base in this directory. The build runs
against a fresh copy of the baseline each time.

The build applies the ZukiMix wordmark to the signed-in toolbar at every screen
density. The browse header, feed spacing, and navigation use ZukiMix's palette
and typography. The feed sections come from the native client.

```sh
bash scripts/build-native-android.sh --base-apk /path/to/ZukiMix-Native-UI-9.47.52.apk --build-number 17
```

The build writes to `build/native/`. When an entry changes or you pass
`--publish-baseline`, it emits an aligned `ZukiMix-unsigned.apk`. Use that flag
to produce an unsigned copy for signing even when `updates/` is empty. The baseline is test-signed, so an installation of that
APK needs to be replaced when moving to the stable release key.

The ZukiMix `1.0.x` number identifies the release tag and APK filename. Android's
`versionName` stays at the baseline's `9.47.52`: the native client also reads this
field when building its network identity. Updates advance `versionCode` with
`versionCodeMajor=1` so Android can install successive releases. Do not replace
the native version name with the ZukiMix release number.

An unauthenticated `FEmusic_home` request reproduced the compatibility failure:
the same request returned HTTP 404 (`Requested entity was not found`) with
client version `1.0.17`, and HTTP 200 with `9.47.52`. This check isolates the
version issue; account loading and streaming still need a device test.

## Reproduce the original restyle

The separate `build.py` tool reproduces the branding, native layout, and
LiteAPKs promo cleanup that were used to create the baseline. It targets the
original audited input APK. It uses Python 3.11 or later with Pillow, Java 21,
Android Build Tools 36.0.0, DejaVu Sans Bold, and the three dexlib2 dependencies
listed in the [cleanup audit](../liteapks-audit/).

```sh
python3 tools/apk-branding/build.py "$input_apk" "$unsigned_apk" \
  --audit-jars "$audit_jars" --build-tools "$ANDROID_SDK_ROOT/build-tools/36.0.0"
```
