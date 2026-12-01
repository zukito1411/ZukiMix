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
    private static final String COMMONS = "https://commons.wikimedia.org/w/api.php";
    private static final int COMMONS_PAGE_SIZE = 24;
    private static final String PLYR = "https://api.plyr.fm";
    private static final String INCOMPETECH = "https://incompetech.com/music/royalty-free/";
    private static final String APPLE_STORE = "https://itunes.apple.com";
    private static final String APPLE_CHARTS = "https://rss.marketingtools.apple.com";
    private static final String AGENT = "ZukiMix/1.0 (Android; https://github.com/zukito1411/ZukiMix)";
    private static final int MAX_JSON = 4 * 1024 * 1024;

    private CatalogGateway() {}

    static WebResourceResponse open(Uri request) {
        try {
            switch (request.getPath()) {
                case "/api/release-chart": {
                    String country = storefront(request).toLowerCase(Locale.ROOT);
                    String genre = param(request, "genre", 6);
                    String top = APPLE_STORE + "/" + country + "/rss/topsongs/limit=50";
                    if (genre.matches("[1-9][0-9]{0,4}")) {
                        return response(read(top + "/genre=" + genre + "/json", "itunes"));
                    }
                    try {
                        return response(read(top + "/json", "itunes"));
                    } catch (IOException ignored) {
                        return response(read(APPLE_CHARTS + "/api/v2/" + country + "/music/most-played/50/songs.json"));
                    }
                }
                case "/api/release-search": {
                    String query = param(request, "q", 120);
                    if (query.isEmpty()) return error(400, "Bad Request");
                    return apple(new Uri.Builder().path("/search").appendQueryParameter("term", query)
                            .appendQueryParameter("media", "music").appendQueryParameter("entity", "song,musicArtist")
                            .appendQueryParameter("limit", "35"), request);
                }
                case "/api/release-lookup": {
                    String id = param(request, "id", 17);
                    if (!id.matches("[1-9][0-9]{0,15}")) return error(400, "Bad Request");
                    boolean albums = "albums".equals(param(request, "kind", 10));
                    return apple(new Uri.Builder().path("/lookup").appendQueryParameter("id", id)
                            .appendQueryParameter("entity", albums ? "album" : "song").appendQueryParameter("limit", "200"), request);
                }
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
                case "/api/audius-album": {
                    String id = param(request, "id", 31);
                    if (!id.matches("[A-Za-z0-9]{3,30}")) return error(400, "Bad Request");
                    return audius(audiusRoute("/playlists/" + id + "/tracks", 0));
                }
                case "/api/albums":
                    return response(read(ARCHIVE + albumSearch(request, false)));
                case "/api/concerts":
                    return response(read(ARCHIVE + albumSearch(request, true)));
                case "/api/album": {
                    String id = param(request, "id", 180);
                    return id.matches("[A-Za-z0-9_.-]{1,180}") && !id.startsWith(".")
                            ? response(read(ARCHIVE + "/metadata/" + id)) : error(400, "Bad Request");
                }
                case "/api/commons-audio": {
                    String query = cleanSearch(param(request, "q", 120)).trim();
                    return query.isEmpty() ? error(400, "Bad Request") : response(read(COMMONS + commonsSearch(request, query)));
                }
                case "/api/plyr":
                    return response(read(PLYR + plyrPath(request)));
                case "/api/plyr-track": {
                    String id = param(request, "id", 16);
                    return id.matches("[1-9][0-9]{0,14}")
                            ? response(read(PLYR + "/tracks/" + id)) : error(400, "Bad Request");
                }
                case "/api/incompetech":
                    return response(read(INCOMPETECH + ("genres".equals(param(request, "section", 8)) ? "genre.json" : "pieces.json")));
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

    private static String storefront(Uri request) {
        String country = param(request, "country", 3).toUpperCase(Locale.ROOT);
        return country.matches("US|BR|GB|NG|IN|JP|AU|MX|DE|EG|KR|PH|ID|ZA") ? country : "US";
    }

    private static WebResourceResponse apple(Uri.Builder route, Uri request) throws IOException {
        return response(read(APPLE_STORE + route.appendQueryParameter("country", storefront(request)).build(), "itunes"));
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

    private static String albumSearch(Uri request, boolean concerts) {
        String term = cleanSearch(param(request, "q", 120));
        String genre = cleanSearch(param(request, "genre", 40));
        String decade = param(request, "era", 4);
        String query = concerts ? "collection:etree AND mediatype:etree AND format:\"VBR MP3\""
                : "(collection:freemusicarchive OR collection:netlabels OR collection:musopen)"
                + " AND mediatype:audio AND licenseurl:[* TO *]";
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

    private static String commonsSearch(Uri request, String query) {
        return new Uri.Builder().appendQueryParameter("action", "query")
                .appendQueryParameter("format", "json").appendQueryParameter("formatversion", "2")
                .appendQueryParameter("generator", "search").appendQueryParameter("gsrnamespace", "6")
                .appendQueryParameter("gsrsearch", "filetype:audio -filemime:midi deepcategory:\"Audio files of music\" " + query)
                .appendQueryParameter("gsrlimit", Integer.toString(COMMONS_PAGE_SIZE))
                .appendQueryParameter("gsroffset", Integer.toString(offset(request, COMMONS_PAGE_SIZE, 20)))
                .appendQueryParameter("prop", "imageinfo").appendQueryParameter("iiprop", "url|mediatype|metadata|commonmetadata|extmetadata")
                .appendQueryParameter("iiextmetadatafilter", "Artist|Attribution|AttributionRequired|LicenseUrl|LicenseShortName|Restrictions")
                .appendQueryParameter("maxlag", "5").build().toString();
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

    private static String plyrPath(Uri request) {
        String query = param(request, "q", 120);
        if (!query.isEmpty()) {
            return new Uri.Builder().path("/search/").appendQueryParameter("q", query)
                    .appendQueryParameter("type", "tracks").appendQueryParameter("limit", "16").build().toString();
        }
        String genre = param(request, "genre", 40);
        if (!genre.isEmpty()) {
            return new Uri.Builder().path("/tracks/").appendQueryParameter("tags", genre)
                    .appendQueryParameter("limit", "32").build().toString();
        }
        return "/tracks/top?limit=32&period=month";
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
        return read(address, "json");
    }

    private static byte[] read(String address, String mediaType) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) new URL(address).openConnection();
        try {
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(4500);
            connection.setReadTimeout(6500);
            connection.setRequestProperty("User-Agent", AGENT);
            connection.setRequestProperty("Accept", "application/json");
            int status = connection.getResponseCode();
            String contentType = connection.getContentType();
            String type = contentType == null ? "" : contentType.toLowerCase(Locale.ROOT);
            boolean accepted = "itunes".equals(mediaType) ? type.contains("json") || type.startsWith("text/javascript") : type.contains(mediaType);
            if (status != 200 || !accepted) {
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
