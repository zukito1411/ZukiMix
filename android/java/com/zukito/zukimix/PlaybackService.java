package com.zukito.zukimix;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.MediaPlayer;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Binder;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Executors;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Future;

/** Owns the active queue and Android media session independently of the app screen. */
public final class PlaybackService extends Service {
    static final String OPEN = "com.zukito.zukimix.OPEN";
    static final String CHANNEL = "music_playback";
    private static final int NOTIFICATION = 12;
    private static final int MAX_QUEUE = 80;
    private static final long[] RETRY_DELAY = {1200, 3500};
    private final Handler main = new Handler(Looper.getMainLooper());
    private final LocalBinder binding = new LocalBinder();
    private final List<Track> queue = new ArrayList<>();
    private final ExecutorService artworkWorker = Executors.newSingleThreadExecutor();
    private final AudioAttributes attributes = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build();
    private final AudioManager.OnAudioFocusChangeListener focus = this::onAudioFocus;
    private final BroadcastReceiver unplugged = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) { pause(false); }
    };
    private final Runnable timeout = this::retry;
    private final Runnable idle = () -> {
        removeForeground();
        stopSelf();
    };
    private final Runnable checkpoint = new Runnable() {
        @Override public void run() {
            if ("playing".equals(status)) retries = 0;
            position = playhead();
            save();
            if (wantPlay) main.postDelayed(this, 8000);
        }
    };
    private NotificationManager notifications;
    private AudioManager audio;
    private AudioFocusRequest audioRequest;
    private MediaSession session;
    private SharedPreferences preferences;
    private MediaPlayer player;
    private PendingIntent openScreen;
    private Future<?> artworkRequest;
    private String artworkAddress = "";
    private Bitmap artwork;
    private int selected;
    private int retries;
    private int position;
    private int duration;
    private boolean wantPlay;
    private boolean prepared;
    private boolean foreground;
    private boolean focusHeld;
    private boolean resumeOnFocus;
    private boolean tuned;
    private String status = "idle";
    private String message = "";
    private String repeat = "off";
    private final PlaybackEqualizer equalizer = new PlaybackEqualizer();

    final class LocalBinder extends Binder {
        PlaybackService service() { return PlaybackService.this; }
    }

    static void createNotificationChannel(NotificationManager manager) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationChannel channel = new NotificationChannel(CHANNEL, "Music playback", NotificationManager.IMPORTANCE_LOW);
        channel.setShowBadge(false);
        manager.createNotificationChannel(channel);
    }

    @Override
    public void onCreate() {
        super.onCreate();
        notifications = getSystemService(NotificationManager.class);
        audio = getSystemService(AudioManager.class);
        preferences = getSharedPreferences("playback", MODE_PRIVATE);
        equalizer.select(preferences.getString("equalizer", "off"), null);
        createNotificationChannel(notifications);
        if (Build.VERSION.SDK_INT >= 26) {
            audioRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                    .setAudioAttributes(attributes).setOnAudioFocusChangeListener(focus, main)
                    .setWillPauseWhenDucked(true).build();
        }
        openScreen = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        session = new MediaSession(this, "ZukiMix");
        session.setFlags(MediaSession.FLAG_HANDLES_MEDIA_BUTTONS | MediaSession.FLAG_HANDLES_TRANSPORT_CONTROLS);
        session.setSessionActivity(openScreen);
        session.setPlaybackToLocal(attributes);
        session.setCallback(new MediaSession.Callback() {
            @Override public void onPlay() { resume(); }
            @Override public void onPause() { pause(false); }
            @Override public void onStop() { pause(false); }
            @Override public void onSkipToNext() { next(false); }
            @Override public void onSkipToPrevious() { previous(); }
            @Override public void onSeekTo(long milliseconds) { seek(milliseconds); }
        }, main);
        IntentFilter filter = new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY);
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(unplugged, filter, Context.RECEIVER_NOT_EXPORTED);
        else registerReceiver(unplugged, filter);
        restore();
    }

    @Override public IBinder onBind(Intent intent) { return binding; }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) return START_NOT_STICKY;
        if (OPEN.equals(intent.getAction())) {
            promote();
            try {
                JSONObject request = new JSONObject(intent.getStringExtra("queue"));
                if (!installQueue(request)) {
                    if (current() == null) {
                        removeForeground();
                        stopSelf(startId);
                    } else publish();
                }
            } catch (JSONException | NullPointerException ignored) {
                if (current() == null) {
                    removeForeground();
                    stopSelf(startId);
                } else publish();
            }
        } else {
            String action = intent.getAction();
            if (action != null && action.startsWith("mix:")) {
                if (!"mix:pause".equals(action)) promote();
                JSONObject data = new JSONObject();
                try {
                    String argument = intent.getStringExtra("data");
                    if (argument != null) data = new JSONObject(argument);
                } catch (JSONException ignored) {}
                command(action.substring(4), data);
                if (!wantPlay) publish();
            }
        }
        return START_NOT_STICKY;
    }

    private boolean installQueue(JSONObject request) {
        List<Track> items = readQueue(request.optJSONArray("items"));
        String id = request.optString("id");
        int index = 0;
        while (index < items.size() && !items.get(index).id.equals(id)) index++;
        if (index == items.size()) return false;
        queue.clear();
        queue.addAll(items);
        select(index);
        return true;
    }

    void command(String command, JSONObject data) {
        switch (command) {
            case "toggle": if (wantPlay) pause(false); else resume(); break;
            case "play": resume(); break;
            case "pause": pause(false); break;
            case "previous": previous(); break;
            case "next": next(false); break;
            case "seek": seek(data.optLong("position")); break;
            case "skip": {
                int index = data.optInt("index", -1);
                if (index >= 0 && index < queue.size()) select(index);
                break;
            }
            case "enqueue": {
                Track track = Track.read(data.optJSONObject("item"));
                Track current = current();
                if (current == null || track == null || current.id.equals(track.id)) break;
                queue.removeIf(item -> item.id.equals(track.id));
                selected = queue.indexOf(current);
                if (queue.size() >= MAX_QUEUE) {
                    int remove = selected == queue.size() - 1 ? 0 : queue.size() - 1;
                    queue.remove(remove);
                    selected = queue.indexOf(current);
                }
                queue.add(selected + 1, track);
                save();
                break;
            }
            case "repeat":
                repeat = "off".equals(repeat) ? "all" : "all".equals(repeat) ? "one" : "off";
                save();
                break;
            case "equalizer":
                equalizer.select(data.optString("preset"), prepared ? player : null);
                preferences.edit().putString("equalizer", equalizer.preset()).apply();
                break;
        }
    }

    private Track current() { return selected >= 0 && selected < queue.size() ? queue.get(selected) : null; }

    private void select(int index) {
        cancelPending();
        releasePlayer();
        selected = index;
        position = duration = retries = 0;
        tuned = false;
        resumeOnFocus = false;
        wantPlay = true;
        openTrack();
    }

    private void openTrack() {
        Track track = current();
        if (track == null || !wantPlay) return;
        releasePlayer();
        status = "buffering";
        message = retries > 0 ? "Reconnecting…" : "Connecting…";
        publish();
        if (!requestFocus()) {
            fail("Audio is in use. Tap Play to try again.");
            return;
        }
        MediaPlayer media = new MediaPlayer();
        player = media;
        media.setAudioAttributes(attributes);
        media.setWakeMode(this, PowerManager.PARTIAL_WAKE_LOCK);
        media.setOnPreparedListener(ready -> {
            if (ready != player) return;
            prepared = true;
            equalizer.apply(ready);
            main.removeCallbacks(timeout);
            duration = track.live ? 0 : Math.max(0, media.getDuration());
            if (position > 0 && duration > 0) media.seekTo(Math.min(position, duration));
            if (wantPlay) startAudio();
        });
        media.setOnErrorListener((failed, what, extra) -> {
            if (failed == player) retry();
            return true;
        });
        media.setOnCompletionListener(ended -> {
            if (ended != player || !wantPlay) return;
            if (track.live) retry();
            else next(true);
        });
        media.setOnInfoListener((reported, what, extra) -> {
            if (reported != player || !wantPlay || !prepared) return false;
            if (what == MediaPlayer.MEDIA_INFO_BUFFERING_START) {
                status = "buffering";
                message = "Buffering…";
                main.removeCallbacks(timeout);
                main.postDelayed(timeout, 25000);
                publish();
                return true;
            }
            if (what == MediaPlayer.MEDIA_INFO_BUFFERING_END) {
                main.removeCallbacks(timeout);
                status = "playing";
                message = "";
                publish();
                return true;
            }
            return false;
        });
        try {
            media.setDataSource(track.stream);
            media.prepareAsync();
            main.postDelayed(timeout, 18000);
        } catch (IOException | IllegalArgumentException | SecurityException | IllegalStateException ignored) {
            retry();
        }
    }

    private void startAudio() {
        try {
            player.start();
        } catch (IllegalStateException ignored) {
            retry();
            return;
        }
        status = "playing";
        message = "";
        Track track = current();
        if (track.live && !tuned) {
            tuned = true;
            new Thread(() -> CatalogGateway.tuned(track.id.substring(6)), "ZukiMix radio count").start();
        }
        publish();
    }

    private void resume() {
        if (current() == null || wantPlay) return;
        resumeOnFocus = false;
        wantPlay = true;
        retries = 0;
        if (!prepared) {
            openTrack();
        } else {
            promote();
            if (!requestFocus()) fail("Audio is in use. Tap Play to try again.");
            else startAudio();
        }
    }

    private void pause(boolean transientLoss) {
        if (current() == null) return;
        resumeOnFocus = transientLoss && (wantPlay || resumeOnFocus);
        wantPlay = false;
        cancelPending();
        position = playhead();
        if (prepared) {
            try { player.pause(); } catch (IllegalStateException ignored) { releasePlayer(); }
        } else releasePlayer();
        if (!transientLoss) abandonFocus();
        status = "paused";
        message = "";
        publish();
    }

    private void retry() {
        cancelPending();
        position = playhead();
        releasePlayer();
        if (!wantPlay) return;
        if (retries >= RETRY_DELAY.length) {
            fail("This stream is unavailable. Tap Play to retry.");
            return;
        }
        status = "buffering";
        message = "Reconnecting…";
        main.postDelayed(openAfterRetry, RETRY_DELAY[retries++]);
        publish();
    }

    private void fail(String explanation) {
        wantPlay = false;
        cancelPending();
        releasePlayer();
        abandonFocus();
        status = "error";
        message = explanation;
        publish();
    }

    private void next(boolean completed) {
        Track track = current();
        if (track == null) return;
        if (completed && "one".equals(repeat)) {
            select(selected);
        } else if (!completed || selected + 1 < queue.size() || "all".equals(repeat)) {
            if (!completed && queue.size() == 1 && track.live) return;
            select((selected + 1) % queue.size());
        } else {
            pause(false);
            releasePlayer();
            position = 0;
            publish();
        }
    }

    private void previous() {
        Track track = current();
        if (track == null) return;
        if (!track.live && playhead() > 3500) seek(0);
        else if (queue.size() > 1) select((selected + queue.size() - 1) % queue.size());
    }

    private void seek(long target) {
        Track track = current();
        if (track == null || track.live || duration <= 0) return;
        position = (int) Math.max(0, Math.min(duration - 1L, target));
        if (prepared) {
            try { player.seekTo(position); } catch (IllegalStateException ignored) { return; }
        }
        updateSession();
        save();
    }

    private int playhead() {
        Track track = current();
        if (track == null || track.live) return 0;
        if (prepared && player != null) {
            try { return Math.max(0, player.getCurrentPosition()); } catch (IllegalStateException ignored) {}
        }
        return position;
    }

    private boolean requestFocus() {
        if (focusHeld) return true;
        int result = Build.VERSION.SDK_INT >= 26 ? audio.requestAudioFocus(audioRequest)
                : audio.requestAudioFocus(focus, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN);
        focusHeld = result == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
        return focusHeld;
    }

    private void abandonFocus() {
        focusHeld = false;
        if (Build.VERSION.SDK_INT >= 26) audio.abandonAudioFocusRequest(audioRequest);
        else audio.abandonAudioFocus(focus);
    }

    private void onAudioFocus(int change) {
        if (change == AudioManager.AUDIOFOCUS_GAIN) {
            focusHeld = true;
            if (resumeOnFocus) resume();
        } else if (change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT || change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK) {
            focusHeld = false;
            pause(true);
        } else if (change == AudioManager.AUDIOFOCUS_LOSS) pause(false);
    }

    private void cancelPending() {
        main.removeCallbacks(timeout);
        main.removeCallbacks(openAfterRetry);
    }

    private final Runnable openAfterRetry = this::openTrack;

    private void releasePlayer() {
        prepared = false;
        equalizer.release();
        if (player == null) return;
        MediaPlayer old = player;
        player = null;
        old.release();
    }

    private void publish() {
        main.removeCallbacks(idle);
        main.removeCallbacks(checkpoint);
        loadArtwork();
        updateSession();
        save();
        ZukiMixWidget.updateAll(this, current(), wantPlay);
        if (wantPlay) {
            promote();
            main.postDelayed(checkpoint, 8000);
        } else {
            if (foreground) {
                stopForeground(STOP_FOREGROUND_DETACH);
                foreground = false;
            }
            if (current() != null && session.isActive()) notifications.notify(NOTIFICATION, notification());
            main.postDelayed(idle, 10 * 60 * 1000);
        }
    }

    private void promote() {
        if (Build.VERSION.SDK_INT >= 29) startForeground(NOTIFICATION, notification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        else startForeground(NOTIFICATION, notification());
        foreground = true;
    }

    private void removeForeground() {
        if (foreground) stopForeground(STOP_FOREGROUND_REMOVE);
        foreground = false;
        notifications.cancel(NOTIFICATION);
    }

    private PendingIntent control(String action, int request) {
        Intent intent = new Intent(this, PlaybackService.class).setAction("mix:" + action);
        return PendingIntent.getService(this, request, intent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    @SuppressWarnings("deprecation")
    private Notification notification() {
        Track track = current();
        Notification.Builder builder = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CHANNEL) : new Notification.Builder(this);
        if (Build.VERSION.SDK_INT >= 31) builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
        if (track != null && artwork != null && artworkAddress.equals(track.details.optString("cover"))) builder.setLargeIcon(artwork);
        return builder.setSmallIcon(R.drawable.ic_music).setContentTitle(track == null ? "ZukiMix" : track.title)
                .setContentText(track == null ? "Preparing playback" : track.artist)
                .setContentIntent(openScreen).setColor(0xff773fee).setShowWhen(false).setOnlyAlertOnce(true)
                .setCategory(Notification.CATEGORY_TRANSPORT).setOngoing(wantPlay)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setStyle(new Notification.MediaStyle().setMediaSession(session.getSessionToken()).setShowActionsInCompactView(0, 1, 2))
                .addAction(R.drawable.ic_previous, "Previous", control("previous", 1))
                .addAction(wantPlay ? R.drawable.ic_pause : R.drawable.ic_play, wantPlay ? "Pause" : "Play",
                        control(wantPlay ? "pause" : "play", wantPlay ? 2 : 3))
                .addAction(R.drawable.ic_next, "Next", control("next", 4)).build();
    }

    private void loadArtwork() {
        Track track = current();
        String address = track == null ? "" : track.details.optString("cover");
        if (artworkAddress.equals(address)) return;
        if (artworkRequest != null) artworkRequest.cancel(true);
        artworkAddress = address;
        artwork = null;
        if (address.isEmpty()) return;
        artworkRequest = artworkWorker.submit(() -> {
            Bitmap image = MediaArtwork.read(address);
            if (image == null || Thread.currentThread().isInterrupted()) return;
            main.post(() -> {
                if (artworkWorker.isShutdown() || !address.equals(artworkAddress)) return;
                artwork = image;
                updateSession();
                refreshNotification();
            });
        });
    }

    void refreshNotification() {
        if (foreground && current() != null && session.isActive()) notifications.notify(NOTIFICATION, notification());
    }

    private void updateSession() {
        Track track = current();
        if (track == null) return;
        long actions = PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE
                | PlaybackState.ACTION_SKIP_TO_NEXT | PlaybackState.ACTION_SKIP_TO_PREVIOUS | PlaybackState.ACTION_STOP;
        if (!track.live) actions |= PlaybackState.ACTION_SEEK_TO;
        int state;
        switch (status) {
            case "playing": state = PlaybackState.STATE_PLAYING; break;
            case "buffering": state = PlaybackState.STATE_BUFFERING; break;
            case "error": state = PlaybackState.STATE_ERROR; break;
            default: state = PlaybackState.STATE_PAUSED;
        }
        MediaMetadata.Builder metadata = new MediaMetadata.Builder().putString(MediaMetadata.METADATA_KEY_MEDIA_ID, track.id)
                .putString(MediaMetadata.METADATA_KEY_TITLE, track.title).putString(MediaMetadata.METADATA_KEY_ARTIST, track.artist)
                .putString(MediaMetadata.METADATA_KEY_DISPLAY_TITLE, track.title)
                .putString(MediaMetadata.METADATA_KEY_DISPLAY_SUBTITLE, track.artist)
                .putString(MediaMetadata.METADATA_KEY_ALBUM, track.details.optString("album"))
                .putLong(MediaMetadata.METADATA_KEY_DURATION, track.live ? -1 : duration);
        if (artwork != null) metadata.putBitmap(MediaMetadata.METADATA_KEY_ART, artwork);
        session.setMetadata(metadata.build());
        session.setPlaybackState(new PlaybackState.Builder().setActions(actions)
                .setState(state, track.live ? PlaybackState.PLAYBACK_POSITION_UNKNOWN : playhead(),
                        state == PlaybackState.STATE_PLAYING ? 1f : 0f, SystemClock.elapsedRealtime()).build());
        session.setActive(true);
    }

    String snapshot() {
        JSONObject state = new JSONObject();
        Track track = current();
        try {
            state.put("track", track == null ? JSONObject.NULL : track.details)
                    .put("status", status).put("message", message).put("wantPlay", wantPlay)
                    .put("position", playhead()).put("duration", duration).put("index", selected)
                    .put("repeat", repeat).put("queue", queueData())
                    .put("equalizer", equalizer.preset()).put("equalizerStatus", equalizer.status());
        } catch (JSONException ignored) {}
        return state.toString();
    }

    boolean isStartingOrPlaying() { return wantPlay; }

    boolean hasTrack() { return current() != null; }

    private JSONArray queueData() {
        JSONArray items = new JSONArray();
        for (Track track : queue) items.put(track.details);
        return items;
    }

    private static List<Track> readQueue(JSONArray items) {
        List<Track> tracks = new ArrayList<>();
        for (int i = 0; items != null && i < Math.min(items.length(), MAX_QUEUE); i++) {
            Track track = Track.read(items.optJSONObject(i));
            if (track != null && tracks.stream().noneMatch(item -> item.id.equals(track.id))) tracks.add(track);
        }
        return tracks;
    }

    private void restore() {
        try { queue.addAll(readQueue(new JSONArray(preferences.getString("queue", "[]")))); }
        catch (JSONException ignored) {}
        if (queue.isEmpty()) return;
        selected = Math.min(queue.size() - 1, Math.max(0, preferences.getInt("selected", 0)));
        position = Math.max(0, preferences.getInt("position", 0));
        duration = Math.max(0, preferences.getInt("duration", 0));
        repeat = preferences.getString("repeat", "off");
        status = "paused";
    }

    private void save() {
        if (current() == null) return;
        preferences.edit().putString("queue", queueData().toString()).putInt("selected", selected)
                .putInt("position", playhead()).putInt("duration", duration).putString("repeat", repeat).apply();
    }

    @Override public void onDestroy() {
        save();
        artworkWorker.shutdownNow();
        main.removeCallbacksAndMessages(null);
        unregisterReceiver(unplugged);
        releasePlayer();
        abandonFocus();
        session.release();
        removeForeground();
        ZukiMixWidget.updateAll(this, current(), false);
        super.onDestroy();
    }
}
