# ZukiMix branding for the supplied APK

This tool applies the ZukiMix wordmark, launcher artwork, dark purple surfaces,
and violet controls to the audited 9.47.52 APK. It also removes the LiteAPKs
promotional module and stops its download links from opening. The APK uses its
existing native screen layouts and application ID.

Use Python 3.11 or later with Pillow, Java 21, Android Build Tools 36.0.0, and
the three dexlib2 dependencies listed in the [cleanup audit](../liteapks-audit/).
From the repository root, run the following command with local input and output paths.

```sh
python3 tools/apk-branding/build.py "$input_apk" "$unsigned_apk" \
  --audit-jars "$audit_jars" --build-tools "$ANDROID_SDK_ROOT/build-tools/36.0.0"
```

The tool accepts the audited input by SHA-256 and creates an aligned, unsigned
APK. You can supply a TrueType font for the wordmark via `--font` if DejaVu Sans
Bold is installed elsewhere. Sign the output using Android's `apksigner` before
installing. An in-place Android update requires the signing certificate of the
installed copy.
