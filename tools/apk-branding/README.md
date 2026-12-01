# ZukiMix interface for the supplied APK

This tool applies ZukiMix artwork, dark violet surfaces, and native layout edits to
the audited 9.47.52 APK. The edits cover the Discover and Library cards, search,
navigation, settings, the mini-player, and Now Playing. The APK still draws its
catalog from the original service and uses the original native playback code.
The tool removes the LiteAPKs promo module and disables its download redirects.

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
