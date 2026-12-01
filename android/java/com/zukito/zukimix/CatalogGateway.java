package com.zukito.zukimix;

import android.net.Uri;
import android.webkit.WebResourceResponse;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Collections;
import java.util.Locale;

/** Same-origin access to the public catalog APIs from the bundled UI. */
final class CatalogGateway {
    static final String AUDIUS = "https://api.audius.co/v1";
    private static final String AUDIUS_MIRROR = "https://discoveryprovider.audius.co/v1";
    private static final String RADIO = "https://de1.api.radio-browser.info/json";
    private static final String RADIO_MIRROR = "https://nl1.api.radio-browser.info/json";
    private static final String ARCHIVE = "https://archive.org";
    private static final String AGENT = "ZukiMix/1.0 (Android music player)";
    private static final int MAX_JSON = 4 * 1024 * 1024;

    private CatalogGateway() {}

    static WebResourceResponse open(Uri request) {
        try {
            switch (request.getPath()) {
                case "/api/tracks": {
                    String path = trackPath(request);
                    return response(readWithFallback(AUDIUS, AUDIUS_MIRROR, path));
                }
                case "/api/artists": {
                    String query = param(request, "q", 120);
                    return query.isEmpty() ? error(400, "Bad Request") : audius(audiusRoute("/users/search", 12)
                            .appendQueryParameter("query", query));
                }
                case "/api/artist": {
                    String id = param(request, "id", 31);
                    if (!id.matches("[A-Za-z0-9]{3,30}")) return error(400, "Bad Request");
                    boolean albums = "albums".equals(param(request, "section", 10));
                    int count = albums ? 12 : 32;
                    Uri.Builder route = audiusRoute("/users/" + id + (albums ? "/albums" : "/tracks"), count)
                            .appendQueryParameter("offset", Integer.toString(offset(request, count, 99)));
                    if (!albums) route.appendQueryParameter("sort_method", "release_date").appendQueryParameter("sort_direction", "desc");
                    return audius(route);
                }
                case "/api/audius-albums": {
                    boolean latest = "latest".equals(param(request, "view", 10));
                    Uri.Builder route = audiusRoute(latest ? "/playlists/new-releases" : "/playlists/trending", 12)
                            .appendQueryParameter("type", "album");
                    if (!latest) route.appendQueryParameter("time", chartRange(request)).appendQueryParameter("omit_tracks", "true");
                    return audius(route);
                }
                case "/api/audius-album": {
                    String id = param(request, "id", 31);
                    if (!id.matches("[A-Za-z0-9]{3,30}")) return error(400, "Bad Request");
                    return audius(audiusRoute("/playlists/" + id + "/tracks", 0));
                }
                case "/api/albums":
                    return response(read(ARCHIVE + albumSearch(request)));
                case "/api/album":
                    String id = param(request, "id", 180);
                    return id.matches("[A-Za-z0-9_.-]{1,180}") && !id.startsWith(".")
                            ? response(read(ARCHIVE + "/metadata/" + id)) : error(400, "Bad Request");
                case "/api/stations": {
                    String path = stationPath(request);
                    return response(readWithFallback(RADIO, RADIO_MIRROR, path));
                }
                default: return error(404, "Not Found");
            }
        } catch (IOException | IllegalArgumentException | UnsupportedOperationException ignored) {
            return error(502, "Source Unavailable");
        }
    }

    private static String trackPath(Uri request) {
        String view = param(request, "view", 20);
        if (!"latest".equals(view) && !"search".equals(view)) view = "trending";
        Uri.Builder route = audiusRoute("/tracks/" + view, 32)
                .appendQueryParameter("offset", Integer.toString(offset(request, 32, 20)));
        String genre = param(request, "genre", 50);
        if (!genre.isEmpty()) route.appendQueryParameter("genre", genre);
        if ("trending".equals(view)) route.appendQueryParameter("time", chartRange(request));
        if ("search".equals(view)) route.appendQueryParameter("query", param(request, "q", 120));
        return route.build().toString();
    }

    private static String chartRange(Uri request) {
        String range = param(request, "range", 12);
        return "month".equals(range) || "allTime".equals(range) ? range : "week";
    }

    private static Uri.Builder audiusRoute(String path, int count) {
        Uri.Builder route = new Uri.Builder().path(path).appendQueryParameter("app_name", "ZukiMix");
        if (count > 0) route.appendQueryParameter("limit", Integer.toString(count));
        return route;
    }

    private static WebResourceResponse audius(Uri.Builder route) throws IOException {
        return response(readWithFallback(AUDIUS, AUDIUS_MIRROR, route.build().toString()));
    }

    private static String albumSearch(Uri request) {
        String term = cleanSearch(param(request, "q", 120));
        String genre = cleanSearch(param(request, "genre", 40));
        String decade = param(request, "era", 4);
        String query = "collection:freemusicarchive AND mediatype:audio AND licenseurl:[* TO *]";
        if (!term.isEmpty()) query += " AND (title:(" + term + ") OR creator:(" + term + ") OR subject:(" + term + "))";
        if (!genre.isEmpty()) query += " AND (title:(" + genre + ") OR description:(" + genre + ") OR subject:(" + genre + "))";
        if (decade.matches("(?:19|20)[0-9]0")) {
            int start = Integer.parseInt(decade);
            query += " AND year:[" + start + " TO " + (start + 9) + "]";
        }
        return new Uri.Builder().path("/advancedsearch.php").appendQueryParameter("q", query)
                .appendQueryParameter("fl[]", "identifier").appendQueryParameter("sort[]", "downloads desc")
                .appendQueryParameter("rows", "6").appendQueryParameter("page", Integer.toString(1 + offset(request, 1, 20)))
                .appendQueryParameter("output", "json").build().toString();
    }

    private static String stationPath(Uri request) {
        Uri.Builder route = new Uri.Builder().path("/stations/search")
                .appendQueryParameter("hidebroken", "true").appendQueryParameter("is_https", "true")
                .appendQueryParameter("order", "clickcount").appendQueryParameter("reverse", "true")
                .appendQueryParameter("limit", "40")
                .appendQueryParameter("offset", Integer.toString(offset(request, 40, 20)));
        String name = param(request, "q", 100);
        String tag = param(request, "tag", 28);
        if (!name.isEmpty()) route.appendQueryParameter("name", name);
        if (!tag.isEmpty()) route.appendQueryParameter("tag", tag);
        return route.build().toString();
    }

    static void tuned(String id) {
        if (!id.matches("[a-f0-9-]{36}")) return;
        try { read(RADIO + "/url/" + id); } catch (IOException ignored) { /* Optional directory statistic. */ }
    }

    private static String cleanSearch(String value) {
        return value.replaceAll("[^\\p{L}\\p{N}]+", " ").trim().replaceAll("\\b(AND|OR|NOT|TO)\\b", " ");
    }

    private static int offset(Uri request, int count, int maxPage) {
        String page = param(request, "page", 3);
        return page.matches("[0-9]{1,2}") ? Math.min(Integer.parseInt(page), maxPage) * count : 0;
    }

    private static String param(Uri request, String key, int limit) {
        String value = request.getQueryParameter(key);
        if (value == null) return "";
        value = value.trim();
        return value.substring(0, Math.min(value.length(), limit));
    }

    private static byte[] readWithFallback(String primary, String fallback, String path) throws IOException {
        try {
            return read(primary + path);
        } catch (IOException ignored) {
            return read(fallback + path);
        }
    }

    private static byte[] read(String address) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) new URL(address).openConnection();
        try {
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(4500);
            connection.setReadTimeout(6500);
            connection.setRequestProperty("User-Agent", AGENT);
            connection.setRequestProperty("Accept", "application/json");
            int status = connection.getResponseCode();
            String contentType = connection.getContentType();
            if (status != 200 || contentType == null || !contentType.toLowerCase(Locale.ROOT).contains("json")) {
                throw new IOException("Unexpected catalog response");
            }
            try (InputStream input = connection.getInputStream(); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
                byte[] buffer = new byte[8192];
                int count;
                while ((count = input.read(buffer)) >= 0) {
                    if (output.size() + count > MAX_JSON) throw new IOException("Catalog response too large");
                    output.write(buffer, 0, count);
                }
                return output.toByteArray();
            }
        } finally {
            connection.disconnect();
        }
    }

    private static WebResourceResponse response(byte[] data) {
        return new WebResourceResponse("application/json", "UTF-8", 200, "OK",
                Collections.singletonMap("Cache-Control", "no-store"), new ByteArrayInputStream(data));
    }

    static WebResourceResponse error(int code, String reason) {
        return new WebResourceResponse("text/plain", "UTF-8", code, reason,
                Collections.singletonMap("Cache-Control", "no-store"), new ByteArrayInputStream(new byte[0]));
    }
}
