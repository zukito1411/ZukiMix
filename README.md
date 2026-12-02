# ZukiMix

ZukiMix now uses Metrolist 14.0.1 as its Android source base. It keeps Metrolist's
YouTube Music guest playback, native player, queue, local library, and background
media controls, with ZukiMix branding and a purple dark theme. Google sign-in is
optional; microG is not required by this app.

## Build

The default build creates a signed development preview in
`build/metrolist/ZukiMix-Metrolist-preview.apk`:

```sh
bash scripts/build-android.sh
```

Use an Android SDK with Platform 37.1 and Build Tools 37.0.0. The pinned Gradle
wrapper provisions Eclipse Temurin 25 through its toolchain resolver. On Linux
and macOS, set `ANDROID_SDK_ROOT` and use Java 25 as the Gradle JVM. In WSL, the
build script can use Windows Android Studio's Java runtime and SDK; Gradle then
resolves the required Java toolchain. Set `ZUKIMIX_WINDOWS_JAVA` to override the
Windows Java executable.

```sh
bash scripts/build-android.sh --checks
bash scripts/build-android.sh --variant izzy --build-number 20
```

The `izzy` variant produces `build/metrolist/ZukiMix-unsigned.apk` for release
signing. ZukiMix's release filenames and tags retain the `1.0.x` series. The
underlying Metrolist app version stays at `14.0.1`; `--build-number` assigns an
increasing Android version code independently. The fork disables Metrolist's
self-updater. The default preview and CI's `izzy` variant exclude crash-report
uploading.

The production Android package is `com.zukito.zukimix`. Development previews use
`com.zukito.zukimix.preview`, so they can coexist with the previous native APK.
Release CI builds and signs the optimized `izzy` APK directly. Run `--checks`
manually when validating app changes. New pushes cancel superseded release runs.

## Guest playback verification

Use a fresh emulator profile with no Google account and no microG. Complete
onboarding without signing in, search for a public track, start playback, and
verify that playback advances with sound, survives screen lock, and responds to
notification controls. Search results or an HTTP 200 alone do not establish
working audio. Track availability depends on YouTube and the user's region.

See `build/metrolist/verification.json`, when present, for checks actually run on
the local build. Guest playback is not considered verified until a device test
has completed.

## Source and attribution

The complete imported source is in [`metrolist/`](metrolist/). Upstream source
revisions and archive hashes are recorded in
[`tools/metrolist/upstream.json`](tools/metrolist/upstream.json); fork changes
are described in [`metrolist/ZUKIMIX.md`](metrolist/ZUKIMIX.md).

ZukiMix's Metrolist-based source is distributed under [GPL-3.0](LICENSE).
Copyright and contributor notices remain in the imported source. Metrolist,
InnerTubeX, Media3, Opus, and the other upstream dependencies retain their own
notices. The Zuki mark comes from the existing ZukiMix artwork.

## Previous implementations

The compiled YouTube Music APK tools remain in `tools/apk-branding/`; build them
with `bash scripts/build-native-android.sh`. The earlier standalone app remains
in `android/` and uses `scripts/build-standalone-android.sh`. These are preserved
for reference and are no longer the primary Android build.
