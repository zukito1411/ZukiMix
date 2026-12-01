package com.zukito.zukimix;

import android.net.Uri;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.Locale;

final class Track {
    final String id;
    final String title;
    final String artist;
    final String stream;
    final JSONObject details;
    final boolean live;

    private Track(String id, String title, String artist, String stream, JSONObject details, boolean live) {
        this.id = id;
        this.title = title;
        this.artist = artist;
        this.stream = stream;
        this.details = details;
        this.live = live;
    }

    static Track read(JSONObject value) {
        if (value == null) return null;
        String id = text(value, "id", 150);
        String title = text(value, "title", 190);
        String artist = text(value, "artist", 160);
        String source = value.optString("source");
        String uploader = text(value, "uploader", 160);
        String stream = https(value, "stream");
        boolean live = "Radio Browser".equals(source);
        switch (source) {
            case "Audius":
                if (!id.matches("audius:[A-Za-z0-9]{3,30}")) return null;
                stream = CatalogGateway.AUDIUS + "/tracks/" + id.substring(7) + "/stream?app_name=ZukiMix";
                if (!value.has("uploader")) {
                    uploader = artist;
                    artist = "";
                }
                break;
            case "Free Music Archive":
            case "Netlabels":
            case "Musopen":
                if ((!id.startsWith("fma:") && !id.startsWith("archive:")) || !stream.startsWith("https://archive.org/download/")) return null;
                String path = Uri.parse(stream).getPath();
                if (path == null || path.contains("/../") || !path.toLowerCase(Locale.ROOT).matches(".+\\.(mp3|m4a|ogg|flac|wav)")) return null;
                break;
            case "Wikimedia Commons":
                if (!id.startsWith("commons:") || !stream.startsWith("https://upload.wikimedia.org/wikipedia/commons/")) return null;
                String audioPath = Uri.parse(stream).getPath();
                if (audioPath == null || !audioPath.toLowerCase(Locale.ROOT).matches(".+\\.(ogg|oga|opus|flac|mp3|wav)")) return null;
                break;
            case "plyr.fm":
                if (!id.matches("plyr:[1-9][0-9]{0,14}") || !stream.matches(
                        "https://audio\\.plyr\\.fm/audio/[a-f0-9]{16}\\.(mp3|m4a|wav|flac|ogg|opus)")) return null;
                break;
            case "Incompetech":
                if (!id.matches("incompetech:[A-Z]{2}[A-Z0-9]{3}[0-9]{7}") || !stream.matches(
                        "https://incompetech\\.com/music/royalty-free/mp3-royaltyfree/[A-Za-z0-9_.!~*'()%+-]+\\.mp3")) return null;
                break;
            case "Live Music Archive":
                if (!id.startsWith("concert:") || !stream.startsWith("https://archive.org/download/")) return null;
                String concertPath = Uri.parse(stream).getPath();
                if (concertPath == null || concertPath.contains("/../") || !concertPath.toLowerCase(Locale.ROOT).endsWith(".mp3")) return null;
                break;
            case "Radio Browser":
                if (!id.matches("radio:[a-f0-9-]{36}")) return null;
                break;
            default: return null;
        }
        if (title.isEmpty() || stream.isEmpty()) return null;
        JSONObject fields = new JSONObject();
        try {
            fields.put("id", id).put("title", title).put("artist", artist).put("source", source)
                    .put("genre", text(value, "genre", 120)).put("year", value.optInt("year"))
                    .put("album", text(value, "album", 190))
                    .put("duration", Math.max(0, Math.min(86400, value.optInt("duration"))))
                    .put("live", live).put("cover", https(value, "cover")).put("page", https(value, "page"))
                    .put("license", text(value, "license", 80)).put("licenseUrl", https(value, "licenseUrl"));
            if ("Wikimedia Commons".equals(source)) fields.put("attribution", text(value, "attribution", 160));
            if (!"Audius".equals(source)) fields.put("stream", stream);
            else {
                fields.put("uploader", uploader);
                String artistId = text(value, "artistId", 31);
                if (artistId.matches("[A-Za-z0-9]{3,30}")) {
                    fields.put("artistId", artistId).put("artistCover", https(value, "artistCover"))
                            .put("artistHandle", text(value, "artistHandle", 70));
                }
            }
        } catch (JSONException ignored) {
            return null;
        }
        String displayArtist = "Audius".equals(source) && artist.isEmpty()
                ? (uploader.isEmpty() ? "Artist credit unavailable" : "Uploaded by " + uploader) : artist;
        return new Track(id, title, displayArtist, stream, fields, live);
    }

    static String https(JSONObject value, String key) {
        String address = text(value, key, 2400);
        Uri uri = Uri.parse(address);
        String host = uri.getHost();
        if (!"https".equals(uri.getScheme()) || uri.getUserInfo() != null || host == null) return "";
        host = host.toLowerCase(Locale.ROOT);
        return host.matches("[a-z0-9.-]+\\.[a-z]{2,63}") && !host.endsWith(".localhost")
                && !host.endsWith(".local") && !host.endsWith(".internal") ? address : "";
    }

    static String text(JSONObject value, String key, int limit) {
        String string = value.optString(key, "").trim();
        return string.substring(0, Math.min(string.length(), limit));
    }
}
