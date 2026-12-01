package com.zukito.zukimix;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Intent;
import android.content.ServiceConnection;
import android.content.pm.PackageManager;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.provider.Settings;
import android.view.WindowInsets;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.util.Collections;

public final class MainActivity extends Activity {
    private static final String HOST = "mix.zuki.invalid";
    private static final Uri ORIGIN = Uri.parse("https://" + HOST);
    private static final String HOME = ORIGIN + "/index.html";
    private static final int PLAYBACK_NOTIFICATIONS = 21;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Runnable refresh = new Runnable() {
        @Override public void run() {
            sendState();
            main.postDelayed(this, 750);
        }
    };
    private WebView web;
    private WebMessagePort uiPort;
    private PlaybackService service;
    private boolean bound;
    private boolean askingForNotifications;
    private String previousState;
    private final ServiceConnection connection = new ServiceConnection() {
        @Override public void onServiceConnected(ComponentName name, IBinder binder) {
            service = ((PlaybackService.LocalBinder) binder).service();
            sendState();
        }
        @Override public void onServiceDisconnected(ComponentName name) { service = null; }
    };

    @Override
    @SuppressLint("SetJavaScriptEnabled")
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        PlaybackService.createNotificationChannel(getSystemService(NotificationManager.class));
        setVolumeControlStream(android.media.AudioManager.STREAM_MUSIC);
        FrameLayout content = new FrameLayout(this);
        content.setBackgroundColor(0xff100c19);
        web = new WebView(this);
        web.setBackgroundColor(0xff100c19);
        content.addView(web, new FrameLayout.LayoutParams(-1, -1));
        setContentView(content);
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            content.setOnApplyWindowInsetsListener((view, window) -> {
                Insets bars = window.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                int bottom = Math.max(bars.bottom, window.getInsets(WindowInsets.Type.ime()).bottom);
                view.setPadding(bars.left, bars.top, bars.right, bottom);
                return window;
            });
        }
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccess(false);
        settings.setSupportMultipleWindows(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return true;
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (!bundled(uri)) return request.isForMainFrame() ? CatalogGateway.error(404, "Not Found") : null;
                String path = uri.getEncodedPath();
                if (!"GET".equals(request.getMethod()) || path == null || path.contains("..")) return CatalogGateway.error(404, "Not Found");
                if (request.isForMainFrame() && !"/index.html".equals(path)) return CatalogGateway.error(404, "Not Found");
                if (path.startsWith("/api/") && !request.isForMainFrame()) return CatalogGateway.open(uri);
                return asset(path);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (HOME.equals(url) && view == web) attach();
            }
        });
        web.loadUrl(HOME);
    }

    private static boolean bundled(Uri uri) {
        return "https".equals(uri.getScheme()) && HOST.equals(uri.getHost()) && uri.getUserInfo() == null
                && (uri.getPort() == -1 || uri.getPort() == 443);
    }

    private WebResourceResponse asset(String path) {
        String type;
        switch (path.substring(path.lastIndexOf('.') + 1)) {
            case "html": type = "text/html"; break;
            case "css": type = "text/css"; break;
            case "js": type = "application/javascript"; break;
            case "json": type = "application/json"; break;
            case "webp": type = "image/webp"; break;
            case "png": type = "image/png"; break;
            default: return CatalogGateway.error(404, "Not Found");
        }
        try {
            return new WebResourceResponse(type, type.startsWith("image/") ? null : "UTF-8",
                    200, "OK", Collections.singletonMap("Cache-Control", "no-store"), getAssets().open(path.substring(1)));
        } catch (IOException ignored) {
            return CatalogGateway.error(404, "Not Found");
        }
    }

    private void attach() {
        if (uiPort != null) uiPort.close();
        WebMessagePort[] ports = web.createWebMessageChannel();
        uiPort = ports[0];
        uiPort.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
            @Override public void onMessage(WebMessagePort port, WebMessage message) {
                if (uiPort != port || message.getData() == null || message.getData().length() > 250000) return;
                try {
                    JSONObject command = new JSONObject(message.getData());
                    handle(command.optString("action"), command);
                } catch (JSONException ignored) {}
            }
        });
        web.postWebMessage(new WebMessage("zukimix", new WebMessagePort[]{ports[1]}), ORIGIN);
        previousState = null;
        sendState();
        sendDeviceSettings();
    }

    private void handle(String action, JSONObject payload) {
        switch (action) {
            case "music-video":
                String video = payload.optString("id");
                String chart = payload.optString("chart");
                if (!MusicVideoActivity.videoId(video) && !"PH".equals(chart) && !"global".equals(chart)) return;
                if (service != null && service.isStartingOrPlaying()) service.command("pause", payload);
                startActivity(new Intent(this, MusicVideoActivity.class).putExtra("id", video).putExtra("chart", chart));
                return;
            case "open":
                String page = Track.https(payload, "url");
                if (page.isEmpty()) return;
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(page)).addCategory(Intent.CATEGORY_BROWSABLE));
                } catch (ActivityNotFoundException ignored) {
                    Toast.makeText(this, "No browser is installed.", Toast.LENGTH_SHORT).show();
                }
                return;
            case "queue":
                if (startPlayback(new Intent(this, PlaybackService.class).setAction(PlaybackService.OPEN)
                        .putExtra("queue", payload.toString()))) requestNotifications(false);
                return;
            case "widget":
                pinWidget();
                return;
            case "notifications":
                requestNotifications(true);
                return;
            case "toggle":
                if (service != null && service.isStartingOrPlaying()) {
                    service.command("pause", payload);
                    sendState();
                    return;
                }
                action = "play";
                // Continue to the start actions.
            case "play":
            case "next":
            case "previous":
            case "skip":
                if (startPlayback(new Intent(this, PlaybackService.class).setAction("mix:" + action)
                        .putExtra("data", payload.toString())) && "play".equals(action) && service != null && service.hasTrack()) {
                    requestNotifications(false);
                }
                return;
            case "pause":
            case "repeat":
            case "seek":
            case "enqueue":
            case "equalizer":
                if (service != null) service.command(action, payload);
                sendState();
                break;
        }
    }

    private boolean startPlayback(Intent intent) {
        try {
            if (Build.VERSION.SDK_INT >= 26) startForegroundService(intent);
            else startService(intent);
            return true;
        } catch (IllegalStateException | SecurityException ignored) {
            Toast.makeText(this, "Keep ZukiMix open to start playback.", Toast.LENGTH_SHORT).show();
            return false;
        }
    }

    private boolean needsNotificationPermission() {
        return Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED;
    }

    private boolean canAskForNotifications() {
        return needsNotificationPermission() && (!getPreferences(MODE_PRIVATE).getBoolean("askedForNotifications", false)
                || shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS));
    }

    private void requestNotifications(boolean manual) {
        if (askingForNotifications) return;
        boolean asked = getPreferences(MODE_PRIVATE).getBoolean("askedForNotifications", false);
        if (needsNotificationPermission() && (!asked || manual && canAskForNotifications())) {
            askingForNotifications = true;
            getPreferences(MODE_PRIVATE).edit().putBoolean("askedForNotifications", true).apply();
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, PLAYBACK_NOTIFICATIONS);
        } else if (manual) {
            openNotificationSettings();
        }
    }

    private boolean playbackChannelBlocked(NotificationManager manager) {
        if (Build.VERSION.SDK_INT < 26) return false;
        NotificationChannel channel = manager.getNotificationChannel(PlaybackService.CHANNEL);
        return channel != null && channel.getImportance() == NotificationManager.IMPORTANCE_NONE;
    }

    private void openNotificationSettings() {
        NotificationManager manager = getSystemService(NotificationManager.class);
        Intent appDetails = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()));
        if (Build.VERSION.SDK_INT < 26) {
            startActivity(appDetails);
            return;
        }
        Intent intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName());
        if (manager.areNotificationsEnabled() && playbackChannelBlocked(manager)) {
            intent.setAction(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_CHANNEL_ID, PlaybackService.CHANNEL);
        }
        try { startActivity(intent); }
        catch (ActivityNotFoundException ignored) { startActivity(appDetails); }
    }

    private static boolean canPinWidget(AppWidgetManager widgets) {
        return Build.VERSION.SDK_INT >= 26 && widgets != null && widgets.isRequestPinAppWidgetSupported();
    }

    private void pinWidget() {
        AppWidgetManager widgets = AppWidgetManager.getInstance(this);
        if (canPinWidget(widgets)) {
            Intent pinned = new Intent(this, ZukiMixWidget.class).setAction(ZukiMixWidget.PINNED);
            PendingIntent callback = PendingIntent.getBroadcast(this, 22, pinned, PendingIntent.FLAG_IMMUTABLE);
            try {
                if (widgets.requestPinAppWidget(new ComponentName(this, ZukiMixWidget.class), null, callback)) return;
            } catch (IllegalStateException | SecurityException ignored) { /* The launcher may require the widget picker. */ }
        }
        Toast.makeText(this, "Touch and hold a blank spot on Home, then choose Widgets → ZukiMix player.", Toast.LENGTH_LONG).show();
    }

    private void sendDeviceSettings() {
        if (uiPort == null) return;
        NotificationManager manager = getSystemService(NotificationManager.class);
        AppWidgetManager widgets = AppWidgetManager.getInstance(this);
        try {
            JSONObject status = new JSONObject()
                    .put("notifications", manager.areNotificationsEnabled() && !playbackChannelBlocked(manager))
                    .put("canAskForNotifications", canAskForNotifications())
                    .put("canPinWidget", canPinWidget(widgets))
                    .put("widgetCount", widgets == null ? 0 : widgets.getAppWidgetIds(new ComponentName(this, ZukiMixWidget.class)).length);
            uiPort.postMessage(new WebMessage(new JSONObject().put("device", status).toString()));
        } catch (JSONException ignored) {}
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == PLAYBACK_NOTIFICATIONS) {
            askingForNotifications = false;
            refreshDeviceSettings();
        }
    }

    @Override
    public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if (focused) refreshDeviceSettings();
    }

    private void refreshDeviceSettings() {
        sendDeviceSettings();
        if (service != null) service.refreshNotification();
    }

    private void sendState() {
        if (uiPort == null || service == null) return;
        String state = service.snapshot();
        if (state.equals(previousState)) return;
        previousState = state;
        uiPort.postMessage(new WebMessage(state));
    }

    @Override
    protected void onStart() {
        super.onStart();
        bound = bindService(new Intent(this, PlaybackService.class), connection, BIND_AUTO_CREATE);
        main.post(refresh);
    }

    @Override
    protected void onStop() {
        main.removeCallbacks(refresh);
        if (bound) unbindService(connection);
        bound = false;
        service = null;
        super.onStop();
    }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript("window.ZukiMix && window.ZukiMix.back()", value -> {
            if (!"true".equals(value)) moveTaskToBack(true);
        });
    }

    @Override
    protected void onDestroy() {
        if (uiPort != null) uiPort.close();
        ((FrameLayout) web.getParent()).removeView(web);
        web.destroy();
        web = null;
        super.onDestroy();
    }
}
