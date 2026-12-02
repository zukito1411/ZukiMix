# ZukiMix fork

Source: https://github.com/MetrolistGroup/Metrolist
Base: v14.0.1, commit c7b6590d3b45d5acd1875608794fb8aef37b8d49.
Dependency revisions and original archive hashes: `../tools/metrolist/upstream.json`.

The existing YouTube integration, guest sessions, streaming resolver, native
Media3 playback, queue, and library behavior are retained. No Google login or
microG dependency is added. All upstream copyrights and GPL notices remain.

ZukiMix changes:

- Android application ID `com.zukito.zukimix`; previews append `.preview`.
- ZukiMix launcher labels, original launcher artwork, and in-app logo.
- Project links in About and Discord point to the ZukiMix repository. Upstream
  community links, service integration identifiers, and license links remain.
- Product-name substitutions in resource catalogs; original author, license,
  support credits, and legacy Metrolist migration descriptions remain credited.
  Locale edits change the product proper name, not the translated wording.
- Purple dark theme defaults. The existing appearance controls remain available.
  Existing preference tests retain their write/restore coverage with non-default
  fixture values and expect the new dark-theme fallback.
- Upstream self-updater disabled. Release CI uses the `izzy` variant, which also
  excludes Sentry; debug uses upstream's no-op reporters.
  Updater tests verify that disabled checks ignore upstream releases and leave
  staged packages untouched.
- Optional `zukimixVersionCode` Gradle property for ZukiMix release numbering.
  Upstream `appVersion` remains 14.0.1.
- Include the upstream daemon toolchain configuration and maintainer writing
  guide in normal checkouts, even though upstream's ignore rules hide them.

The top-level `scripts/build-android.sh` builds this source. The previous APK
patching and standalone source remain available through their separate scripts.
