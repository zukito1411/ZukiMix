package com.zukito.zukimix;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.view.View;
import android.widget.RemoteViews;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONException;

public final class ZukiMixWidget extends AppWidgetProvider {
    static final String PINNED = "com.zukito.zukimix.WIDGET_PINNED";
    private static boolean playing;

    @Override
    public void onReceive(Context context, Intent intent) {
        if (PINNED.equals(intent.getAction())) {
            Toast.makeText(context, "ZukiMix player added to Home.", Toast.LENGTH_SHORT).show();
            return;
        }
        super.onReceive(context, intent);
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        SharedPreferences preferences = context.getSharedPreferences("playback", Context.MODE_PRIVATE);
        Track track = null;
        try {
            JSONArray queue = new JSONArray(preferences.getString("queue", "[]"));
            track = Track.read(queue.optJSONObject(preferences.getInt("selected", 0)));
        } catch (JSONException ignored) {}
        manager.updateAppWidget(ids, layout(context, track, playing));
    }

    static void updateAll(Context context, Track track, boolean active) {
        playing = active;
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        if (manager == null) return;
        int[] ids = manager.getAppWidgetIds(new ComponentName(context, ZukiMixWidget.class));
        if (ids.length > 0) manager.updateAppWidget(ids, layout(context, track, active));
    }

    private static RemoteViews layout(Context context, Track track, boolean active) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.player_widget);
        PendingIntent open = PendingIntent.getActivity(context, 41, new Intent(context, MainActivity.class),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        views.setOnClickPendingIntent(R.id.widget_root, open);
        views.setTextViewText(R.id.widget_title, track == null ? "ZukiMix" : track.title);
        views.setTextViewText(R.id.widget_artist, track == null ? "Open to play music" : track.artist);
        views.setViewVisibility(R.id.widget_controls, track == null ? View.GONE : View.VISIBLE);
        if (track != null) {
            views.setImageViewResource(R.id.widget_play, active ? R.drawable.ic_pause : R.drawable.ic_play);
            views.setContentDescription(R.id.widget_play, active ? "Pause" : "Play");
            views.setOnClickPendingIntent(R.id.widget_previous, control(context, "previous", 42));
            views.setOnClickPendingIntent(R.id.widget_play, control(context, "toggle", 43));
            views.setOnClickPendingIntent(R.id.widget_next, control(context, "next", 44));
        }
        return views;
    }

    private static PendingIntent control(Context context, String action, int request) {
        Intent intent = new Intent(context, PlaybackService.class).setAction("mix:" + action);
        int flags = PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= 26) return PendingIntent.getForegroundService(context, request, intent, flags);
        return PendingIntent.getService(context, request, intent, flags);
    }
}
