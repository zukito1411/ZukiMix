package com.zukito.zukimix;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

/** Hosts the publisher's YouTube player without exposing ZukiMix's app bridge. */
public final class MusicVideoActivity extends Activity {
    private static final String YOUTUBE = "https://www.youtube.com";
    private WebView web;
    private FrameLayout root;
    private View fullScreen;
    private WebChromeClient.CustomViewCallback fullScreenCallback;
    private String video;
    private String playlist;
    private boolean loaded;
    private boolean startPlaying;

    static boolean videoId(String value) { return value != null && value.matches("[A-Za-z0-9_-]{11}"); }

    static String chart(String region) {
        return "PH".equals(region) ? "PL4fGSI1pDJn4TGgtEDLeFOonvba_jrsdc" : "PL4fGSI1pDJn6puJdseH2Rt9sMvt9E2M4i";
    }

    @Override
    @SuppressLint("SetJavaScriptEnabled")
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        startPlaying = state == null;
        String id = getIntent().getStringExtra("id");
        String region = getIntent().getStringExtra("chart");
        video = videoId(id) ? id : "";
        playlist = "PH".equals(region) || "global".equals(region) ? chart(region) : "";
        if (video.isEmpty() && playlist.isEmpty()) { finish(); return; }

        root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);
        web = new WebView(this);
        web.setBackgroundColor(Color.BLACK);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccess(false);
        settings.setSupportMultipleWindows(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (!request.isForMainFrame()) return false;
                Uri uri = request.getUrl();
                if (request.hasGesture() && "https".equals(uri.getScheme()) && "www.youtube.com".equals(uri.getHost())) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE)); }
                    catch (ActivityNotFoundException ignored) { Toast.makeText(MusicVideoActivity.this, "YouTube could not be opened.", Toast.LENGTH_SHORT).show(); }
                }
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onShowCustomView(View view, CustomViewCallback callback) {
                if (fullScreen != null) { callback.onCustomViewHidden(); return; }
                fullScreen = view;
                fullScreenCallback = callback;
                web.setVisibility(View.INVISIBLE);
                root.addView(view, new FrameLayout.LayoutParams(-1, -1));
            }

            @Override public void onHideCustomView() { leaveFullScreen(); }
        });
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        setContentView(root);
    }

    @Override protected void onResume() {
        super.onResume();
        if (web == null || loaded) return;
        loaded = true;
        web.onResume();
        String origin = "https://" + getPackageName();
        String link = YOUTUBE + (video.isEmpty() ? "/playlist?list=" + playlist : "/watch?v=" + video);
        String media = video.isEmpty() ? "playerVars:{listType:'playlist',list:'" + playlist + "'," : "videoId:'" + video + "',playerVars:{";
        int autoplay = startPlaying ? 1 : 0;
        startPlaying = false;
        web.loadDataWithBaseURL(origin + "/", "<!doctype html><html lang='en'><meta charset='utf-8'>"
                + "<meta name='viewport' content='width=device-width, initial-scale=1'><meta name='referrer' content='strict-origin-when-cross-origin'>"
                + "<meta http-equiv='Content-Security-Policy' content=\"default-src 'none'; script-src 'unsafe-inline' https://www.youtube.com https://s.ytimg.com; "
                + "style-src 'unsafe-inline'; frame-src https://www.youtube.com; base-uri 'none'\">"
                + "<title>YouTube music player</title><style>html,body{height:100%;margin:0;background:#100c19;color:#fff;font:16px system-ui}"
                + "body{display:flex;flex-direction:column}#player{width:100%;flex:1;min-height:200px;border:0}footer{padding:13px;text-align:center}"
                + "a{color:#e1c8ff;padding:8px}p{margin:0 0 9px}</style><body><div id='player'></div>"
                + "<footer><p id='error' hidden>The video can be opened on YouTube.</p><a href='" + link + "'>Open on YouTube</a></footer>"
                + "<script>let player;function onYouTubeIframeAPIReady(){player=new YT.Player('player',{" + media
                + "origin:'" + origin + "',playsinline:1,autoplay:" + autoplay
                + "},events:{onError:()=>document.getElementById('error').hidden=false}}); }"
                + "document.addEventListener('visibilitychange',()=>{if(document.hidden&&player&&player.pauseVideo)player.pauseVideo();});</script>"
                + "<script src='https://www.youtube.com/iframe_api'></script></body></html>", "text/html", "UTF-8", null);
    }

    private void leaveFullScreen() {
        if (fullScreen == null) return;
        root.removeView(fullScreen);
        fullScreen = null;
        web.setVisibility(View.VISIBLE);
        fullScreenCallback.onCustomViewHidden();
        fullScreenCallback = null;
    }

    @Override public void onBackPressed() {
        if (fullScreen != null) leaveFullScreen();
        else super.onBackPressed();
    }

    @Override protected void onStop() {
        if (web != null) {
            leaveFullScreen();
            web.onPause();
            web.loadUrl("about:blank");
            loaded = false;
        }
        super.onStop();
    }

    @Override protected void onDestroy() {
        if (web != null) {
            root.removeView(web);
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
