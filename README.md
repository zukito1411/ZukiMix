# ZukiMix

ZukiMix is a free music discovery and listening app for Android. Tap a track to play it and queue the songs in the current list. The mini player opens the full controls for seeking, repeat, and the queue. Liked tracks, named playlists, and listening history are stored on the device.

[Download the latest ZukiMix APK](https://github.com/zukito1411/ZukiMix/releases/latest)

## Find music

- **Discover** shows Audius trending charts by week, month, or all time and the latest free releases. Use the genre and decade filters to browse specific styles and periods.
- **Search** matches songs, artists, and album names across Audius, Free Music Archive recordings hosted by the Internet Archive, and a selection of Wikimedia Commons recordings. Archive recordings show attribution and license information under the track’s options.
- **Radio** plays public live stations from Radio Browser, including decade stations and Top 40. Station availability varies by location and broadcaster.

On-demand availability depends on what each source publishes. Mainstream hits may be available on live stations and absent from on-demand search. Streaming needs internet access. Cached listings stay visible during temporary catalog outages.

## Playlists and sound

From **Library → Playlists**, choose **New playlist** to create and name a list. Add songs to any playlist from the song’s options menu. You can open a playlist to play it in order or shuffle it, rename it, or remove tracks.

Open **Settings → Equalizer** to apply Flat, Pop, Rock, Hip-hop, Jazz, Classical, or Bass boost to the current audio session. The app saves the selected preset. Equalizer availability depends on the device and audio output.

The Android media playback service keeps playing with the screen off and exposes lock-screen, headset, and notification controls. Use **Settings → Add player widget** or choose **ZukiMix player** in your launcher’s widget picker. The widget shows the current song and controls playback. A call or a change in audio focus can pause playback.

## Build

Use JDK 21, Android SDK Platform 35, Android Build Tools 36.0.0, and the shell zip utility. Set ANDROID_SDK_ROOT or ANDROID_HOME and run:

    bash scripts/build-android.sh

The build writes build/ZukiMix-unsigned.apk. Set ZUKIMIX_KEYSTORE to your release keystore path and provide ZUKIMIX_KEYSTORE_PASSWORD through your local environment or CI secret store to also produce build/ZukiMix-1.0.0.apk. Keep your signing key for the updates you distribute.

The Android package is com.zukito.zukimix. The minimum Android version is 7.0 with a current Android System WebView.

## GitHub releases

Each push to main builds and publishes a versioned APK. The original ZukiMix certificate is required so the APK can update existing installs. The workflow reads the original keystore from the private signing draft. The same key can also be provided through the four Actions secrets ANDROID_KEYSTORE_BASE64, ANDROID_KEYSTORE_PASSWORD, ANDROID_KEY_ALIAS, and ANDROID_KEY_PASSWORD.

After publishing, the workflow keeps the five most recently published APK releases. Older release pages and APK downloads are deleted.

## Credits

- [Audius public API](https://docs.audius.co/api/)
- [Free Music Archive collection](https://archive.org/details/freemusicarchive)
- [Wikimedia Commons sound recordings](https://commons.wikimedia.org/wiki/Commons:Sound_recordings)
- [Radio Browser station directory](https://www.radio-browser.info/)
- Original Zuki mark from [ZukiBox](https://github.com/zukito1411/ZukiBox)
