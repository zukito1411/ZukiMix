# ZukiMix

ZukiMix for Android uses the Native UI APK as its base and follows the ZukiMix `1.0.x` release series.

[Download the latest ZukiMix release](https://github.com/zukito1411/ZukiMix/releases/latest)

## Install and open

This native APK requires [MicroG-RE](https://github.com/MorpheApp/MicroG-RE/releases/latest)
with package name `app.revanced.android.gms`, including on devices that already
have Google Play Services. Install MicroG-RE alongside ZukiMix. Use the universal
MicroG APK for an x86_64 Android emulator; the ARM-only downloads target phones.

Open ZukiMix and follow its prompt to exempt MicroG from battery optimization.
Sign in through MicroG on the device to test account-based streaming. Without
an account, the app can open its Device files screen.

Removing the missing-MicroG warning alone does not remove this dependency:
the native app also connects to MicroG services and content providers.

## Build and release

Set `ANDROID_SDK_ROOT` or `ANDROID_HOME` to an Android SDK with Build Tools 36.0.0 and use Python 3.11 or later with Java installed.

```sh
bash scripts/build-android.sh
```

The build downloads and verifies the published baseline against the SHA-256 in
[`base.json`](tools/apk-branding/base.json). It accepts an existing local copy
via `--base-apk`. See the [native update workflow](tools/apk-branding/) for how
to build and ship changes to the APK.

CI publishes native updates as `ZukiMix-1.0.x.apk` using the stable ZukiMix release key.
The 9.47.52 baseline uses a test certificate,
so switching from that build to the stable key requires a clean installation.
The workflow retains the pinned baseline release alongside its normal releases.

<details>
<summary>Build and usage notes for the earlier standalone app</summary>

## Find music

- **Discover** shows **Free to play** with full tracks from plyr.fm, Incompetech, and Audius, alongside Popular artists, Favorite artists, Latest hits, and New releases. New releases are sorted by release date from the chart across multiple markets. Choose a genre to narrow the chart, or tap **Favorite** on an artist page to save that artist on the device.
- **Search** combines Apple storefronts across the Americas, Europe, Africa, Asia, and Oceania. Official releases appear first. **Show more** expands the results. Tap an artist to see their albums and songs. When ZukiMix finds the same recording in a supported audio source, it plays the full track in the app.
- Search also includes public audio from plyr.fm, Incompetech, Audius, Free Music Archive, Netlabels, and Musopen. Use **Playable only** to show results with a supported full stream. **All genres** includes artist-authorized concerts from the Live Music Archive. **All genres** and **All decades** together also include Wikimedia Commons. **Source details** shows the provider and available license or streaming terms.
- **Radio** plays public live stations from Radio Browser, including Top 40, with HTTPS audio streams and supported HLS playlists. Availability varies by location and broadcaster.

On-demand availability depends on the provider and region. Streaming needs internet access. Cached listings stay visible during temporary catalog outages.

## Playlists and sound

From **Library → Playlists**, choose **New playlist** to create and name a list. Add songs to any playlist from the song’s options menu. You can queue or shuffle native audio tracks and open official releases individually from a playlist.

Open **Settings → Equalizer** to apply Flat, Pop, Rock, Hip-hop, Jazz, Classical, or Bass boost to the current audio session. The app saves the selected preset. Equalizer availability depends on the device and audio output.

ZukiMix’s Android player keeps supported in-app music and radio streams playing with the screen off. It exposes lock-screen, headset, and notification controls. Use **Settings → Add player widget** or choose **ZukiMix player** in your launcher’s widget picker. The widget shows the current song and controls playback. A call or a change in audio focus can pause playback.

## Build

Use JDK 21, Android SDK Platform 35, Android Build Tools 36.0.0, and the shell zip utility. Set ANDROID_SDK_ROOT or ANDROID_HOME and run:

    bash scripts/build-standalone-android.sh

The build writes build/ZukiMix-unsigned.apk. Set ZUKIMIX_KEYSTORE to your release keystore path and provide ZUKIMIX_KEYSTORE_PASSWORD through your local environment or CI secret store to also produce build/ZukiMix-1.0.0.apk. Keep your signing key for the updates you distribute.

The Android package is com.zukito.zukimix. The minimum Android version is 7.0 with a current Android System WebView.

## Credits

- [Apple Music charts](https://performance-partners.apple.com/tools) and [iTunes Search API](https://performance-partners.apple.com/search-api)
- [Audius public API](https://docs.audius.co/api/)
- [plyr.fm public API](https://docs.plyr.fm/developers/)
- [Kevin MacLeod’s Incompetech music catalog](https://incompetech.com/music/royalty-free/music.html) (CC BY 4.0)
- [Free Music Archive collection](https://archive.org/details/freemusicarchive)
- [Netlabels collection](https://archive.org/details/netlabels)
- [Musopen collection](https://archive.org/details/musopen)
- [Live Music Archive](https://archive.org/details/etree)
- [Wikimedia Commons sound recordings](https://commons.wikimedia.org/wiki/Commons:Sound_recordings) via the [MediaWiki Action API](https://www.mediawiki.org/wiki/API:Imageinfo)
- [Radio Browser station directory](https://www.radio-browser.info/)
- Original Zuki mark from [ZukiBox](https://github.com/zukito1411/ZukiBox)

</details>
