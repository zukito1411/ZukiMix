# ZukiMix Native UI updates

The [published Native UI 9.47.52 APK](https://github.com/zukito1411/ZukiMix/releases/download/android-v1.0.16/ZukiMix-Native-UI-9.47.52.apk)
is the production base. The build verifies its SHA-256 and Android signature.
It produces an exact copy when there are no native changes.

## Build an update

Add compiled APK entry files under `updates/`, using their paths inside the
APK. For example, `updates/res/example.xml` replaces `res/example.xml`. Keep
all changes needed since the pinned base in this directory. The build runs
against a fresh copy of the baseline each time.

```sh
bash scripts/build-android.sh --base-apk /path/to/ZukiMix-Native-UI-9.47.52.apk --build-number 17
```

The build writes to `build/native/`. When an entry changes, it assigns the ZukiMix
version `1.0.<build-number>` and emits an aligned `ZukiMix-unsigned.apk`. GitHub
Actions uses the next ZukiMix release number and the stable release key. It
publishes `1.0.17` from the pinned base to start this release series. The baseline
is test-signed, so an installation of that APK needs to be replaced when moving
to the stable release key.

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
