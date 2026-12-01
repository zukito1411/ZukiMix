package com.zukito.zukimix;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

/** Hosts the publisher's YouTube player without exposing ZukiMix's app bridge. */
public final class MusicVideoActivity extends Activity {
    private static final String YOUTUBE = "https://www.youtube.com";
    private static final int BACKGROUND = 0xff100c19;
    private WebView web;
    private FrameLayout root;
    private View fullScreen;
    private WebChromeClient.CustomViewCallback fullScreenCallback;
    private AlertDialog leavePrompt;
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
        web = new WebView(this);
        root.setBackgroundColor(BACKGROUND);
        web.setBackgroundColor(BACKGROUND);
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
                Uri uri = request.getUrl();
                if (request.hasGesture() && isYouTubePage(uri)) {
                    confirmYouTubeLink(uri);
                    return true;
                }
                return request.isForMainFrame() || !"https".equals(uri.getScheme());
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
        String title = getIntent().getStringExtra("title");
        if (TextUtils.isEmpty(title)) {
            title = video.isEmpty() ? ("PH".equals(region) ? "Philippines chart" : "Worldwide chart") : "Music video";
        }
        root.addView(playerScreen(title), new FrameLayout.LayoutParams(-1, -1));
        setContentView(root);
    }

    private LinearLayout playerScreen(String title) {
        LinearLayout screen = new LinearLayout(this);
        screen.setOrientation(LinearLayout.VERTICAL);
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            screen.setOnApplyWindowInsetsListener((view, window) -> {
                Insets bars = window.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return window;
            });
        }
        LinearLayout header = new LinearLayout(this);
        header.setGravity(Gravity.CENTER_VERTICAL);
        Button back = new Button(this, null, android.R.attr.borderlessButtonStyle);
        back.setText("Back");
        back.setContentDescription("Back to ZukiMix");
        back.setTextColor(0xffd7bbff);
        back.setOnClickListener(view -> finish());
        header.addView(back);
        TextView caption = new TextView(this);
        caption.setText("ZukiMix · " + title);
        caption.setTextColor(Color.WHITE);
        caption.setTextSize(16);
        caption.setMaxLines(2);
        caption.setEllipsize(TextUtils.TruncateAt.END);
        header.addView(caption, new LinearLayout.LayoutParams(0, -2, 1));
        screen.addView(header, new LinearLayout.LayoutParams(-1, -2));
        screen.addView(web, new LinearLayout.LayoutParams(-1, 0, 1));
        return screen;
    }

    private static boolean isYouTubePage(Uri uri) {
        String host = uri.getHost();
        if (!"https".equals(uri.getScheme()) || uri.getUserInfo() != null || host == null) return false;
        if ("youtu.be".equals(host)) return true;
        if (!"www.youtube.com".equals(host) && !"m.youtube.com".equals(host) && !"youtube.com".equals(host)) return false;
        String path = uri.getPath();
        return path != null && !path.startsWith("/embed");
    }

    private void confirmYouTubeLink(Uri uri) {
        if (isFinishing() || leavePrompt != null && leavePrompt.isShowing()) return;
        leavePrompt = new AlertDialog.Builder(this)
                .setMessage("Leave ZukiMix to open this YouTube link?")
                .setNegativeButton("Stay here", null)
                .setPositiveButton("Open YouTube", (dialog, choice) -> {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE)); }
                    catch (ActivityNotFoundException ignored) { Toast.makeText(this, "YouTube could not be opened.", Toast.LENGTH_SHORT).show(); }
                }).show();
    }

    @Override protected void onResume() {
        super.onResume();
        if (web == null || loaded) return;
        loaded = true;
        web.onResume();
        String origin = "https://" + getPackageName();
        Uri.Builder player = Uri.parse(YOUTUBE).buildUpon().path(video.isEmpty() ? "/embed/videoseries" : "/embed/" + video)
                .appendQueryParameter("origin", origin).appendQueryParameter("enablejsapi", "1")
                .appendQueryParameter("playsinline", "1").appendQueryParameter("autoplay", startPlaying ? "1" : "0");
        if (video.isEmpty()) player.appendQueryParameter("list", playlist);
        String frameUrl = TextUtils.htmlEncode(player.build().toString());
        startPlaying = false;
        web.loadDataWithBaseURL(origin + "/", "<!doctype html><html lang='en'><meta charset='utf-8'>"
                + "<meta name='viewport' content='width=device-width, initial-scale=1'><meta name='referrer' content='strict-origin-when-cross-origin'>"
                + "<meta http-equiv='Content-Security-Policy' content=\"default-src 'none'; script-src 'unsafe-inline' https://www.youtube.com https://s.ytimg.com; "
                + "style-src 'unsafe-inline'; frame-src https://www.youtube.com; base-uri 'none'\">"
                + "<title>ZukiMix player</title><style>html,body{height:100%;margin:0;background:#100c19;color:#fff;font:16px system-ui}"
                + "body{display:flex;flex-direction:column}#player{width:100%;flex:1;min-height:200px;border:0}"
                + "#status{padding:12px 16px;text-align:center}#status.failed{margin:auto}</style><body>"
                + "<iframe id='player' title='Music video' src='" + frameUrl + "' allow='autoplay; encrypted-media; fullscreen' allowfullscreen></iframe>"
                + "<div id='status' role='status'>Loading video…</div>"
                + "<script>let player,failed=false;const frame=document.getElementById('player'),status=document.getElementById('status');"
                + "const timeout=setTimeout(()=>status.textContent='The video is taking longer to load.',15000);"
                + "function ready(){clearTimeout(timeout);if(!failed)status.hidden=true;}"
                + "function unavailable(){if(failed)return;failed=true;clearTimeout(timeout);if(player&&player.destroy)player.destroy();else frame.remove();"
                + "status.textContent='This video can’t play in ZukiMix.';status.className='failed';status.hidden=false;}"
                + "frame.addEventListener('load',ready,{once:true});frame.addEventListener('error',unavailable,{once:true});"
                + "function onYouTubeIframeAPIReady(){if(!failed)player=new YT.Player(frame,{events:{onReady:ready,onError:unavailable}});}"
                + "document.addEventListener('visibilitychange',()=>{if(document.hidden&&!failed&&player&&player.pauseVideo)player.pauseVideo();});</script>"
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
        if (leavePrompt != null) leavePrompt.dismiss();
        if (web != null) {
            ((LinearLayout) web.getParent()).removeView(web);
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
