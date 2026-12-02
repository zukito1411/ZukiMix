# Metrolist source base

The primary Android build uses the vendored `metrolist/` source, pinned to
Metrolist v14.0.1. `upstream.json` records the exact source and dependency
revisions and archive SHA-256 values. The protocol schema and libopus submodule
contents are vendored too, so a normal checkout does not require submodule setup.

The imported Gradle wrapper verifies its distribution checksum. Java, Kotlin,
Android SDK, NDK, CMake, and dependency versions stay pinned by the upstream
project. See `metrolist/docs/development.md` for the upstream build requirements.

Build from the ZukiMix root with `bash scripts/build-android.sh`. Use `--checks`
for Android lint, backend tests, and Kotlin formatting checks. No account,
cookie, or microG installation is used to build the app. Never collect raw
account-authentication logs during device testing.

The local Windows run reports failures in upstream file, artwork, and font
tests. Symlink privileges and Unix read-permission changes are unavailable on
this host. The verification report lists every remaining failure; the suite
remains available through `--checks`. Release CI builds and signs the production
APK directly; run the full checks manually when validating app changes.

When refreshing upstream, review its agent guide and release changes, verify
the recorded source archives, refresh the two vendored submodules, reapply the
changes in `metrolist/ZUKIMIX.md`, and update the lock file. Preserve the upstream
license and author notices. Confirm real guest audio playback before shipping.
