package com.zukito.zukimix;

import android.media.MediaPlayer;
import android.media.audiofx.AudioEffect;
import android.media.audiofx.Equalizer;

/** Applies the same preset curve to the bands provided by the current audio session. */
final class PlaybackEqualizer {
    private static final int[] FREQUENCIES = {60, 230, 910, 3600, 14000};
    private String preset = "off";
    private String status = "off";
    private Equalizer effect;

    String preset() { return preset; }
    String status() { return status; }

    void select(String name, MediaPlayer player) {
        if (!"off".equals(name) && curve(name) == null) return;
        preset = name;
        release();
        if (player != null) apply(player);
    }

    void apply(MediaPlayer player) {
        int[] gains = curve(preset);
        if (gains == null) return;
        try {
            int session = player.getAudioSessionId();
            if (session <= 0) {
                status = "unavailable";
                return;
            }
            effect = new Equalizer(0, session);
            short bands = effect.getNumberOfBands();
            short[] limits = effect.getBandLevelRange();
            for (short band = 0; band < bands; band++) {
                int level = gain(effect.getCenterFreq(band) / 1000.0, gains);
                effect.setBandLevel(band, (short) Math.max(limits[0], Math.min(limits[1], level)));
            }
            if (effect.setEnabled(true) != AudioEffect.SUCCESS) {
                release();
                status = "unavailable";
            } else status = "ready";
        } catch (RuntimeException unavailable) {
            release();
            status = "unavailable";
        }
    }

    void release() {
        if (effect != null) {
            effect.release();
            effect = null;
        }
        status = "off".equals(preset) ? "off" : "pending";
    }

    private static int gain(double hz, int[] curve) {
        for (int i = 1; i < FREQUENCIES.length; i++) {
            if (hz > FREQUENCIES[i]) continue;
            double fraction = Math.log(Math.max(hz, FREQUENCIES[i - 1]) / FREQUENCIES[i - 1])
                    / Math.log((double) FREQUENCIES[i] / FREQUENCIES[i - 1]);
            return (int) Math.round(100 * (curve[i - 1] + (curve[i] - curve[i - 1]) * fraction));
        }
        return 100 * curve[curve.length - 1];
    }

    private static int[] curve(String name) {
        switch (name) {
            case "flat": return new int[]{0, 0, 0, 0, 0};
            case "pop": return new int[]{-1, 2, 4, 2, -1};
            case "rock": return new int[]{4, 2, -2, 2, 4};
            case "hiphop": return new int[]{5, 3, -1, 1, 3};
            case "jazz": return new int[]{3, 1, -1, 2, 3};
            case "classical": return new int[]{4, 2, -1, 2, 4};
            case "bass": return new int[]{6, 4, 1, 0, 0};
            default: return null;
        }
    }
}
