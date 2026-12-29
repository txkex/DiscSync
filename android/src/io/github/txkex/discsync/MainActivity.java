package io.github.txkex.discsync;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Insets;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.storage.StorageManager;
import android.os.storage.StorageVolume;
import android.provider.DocumentsContract;
import android.provider.Settings;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import org.json.JSONException;
import org.json.JSONTokener;

/** The window. The screens are the pages in assets, drawn by a WebView that never goes online. */
public final class MainActivity extends Activity {
    private static final int MUSIC = 1, DISC = 2;
    private static final String HOME = "file:///android_asset/index.html", ART = "https://art.invalid/", FILES = "com.android.externalstorage.documents";
    private App app; private WebView web; private FrameLayout frame; private boolean loaded;

    @SuppressLint("SetJavaScriptEnabled")
    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved); app = (App) getApplication();
        web = new WebView(this); web.setBackgroundColor(Color.TRANSPARENT); web.getSettings().setJavaScriptEnabled(true); web.getSettings().setAllowContentAccess(false); web.setOverScrollMode(WebView.OVER_SCROLL_NEVER);
        web.addJavascriptInterface(new Bridge(), "phone");
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return true; }
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) { String u = r.getUrl().toString(); return u.startsWith(ART) ? art(u.substring(ART.length())) : u.startsWith("file:///android_asset/") || u.startsWith("data:") ? null : none(); }
            @Override public void onPageFinished(WebView v, String url) { loaded = true; push(); }
        });
        frame = new FrameLayout(this); frame.addView(web);
        frame.setOnApplyWindowInsetsListener((v, in) -> {
            if (Build.VERSION.SDK_INT >= 30) { Insets i = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime()); v.setPadding(i.left, i.top, i.right, i.bottom); return WindowInsets.CONSUMED; }
            v.setPadding(in.getSystemWindowInsetLeft(), in.getSystemWindowInsetTop(), in.getSystemWindowInsetRight(), in.getSystemWindowInsetBottom()); return in.consumeSystemWindowInsets();
        });
        setContentView(frame); web.loadUrl(HOME);
    }
    @Override protected void onStart() { super.onStart(); app.screen = this::push; push(); }
    @Override protected void onResume() { super.onResume(); app.core.check(); if (app.phone != null && !app.core.busy() && System.currentTimeMillis() - app.scanned > 60000) { app.scanned = System.currentTimeMillis(); app.core.scan(); } }
    @Override protected void onStop() { app.screen = null; super.onStop(); }
    @Override protected void onDestroy() { frame.removeView(web); web.destroy(); super.onDestroy(); }
    @SuppressWarnings("deprecation") @Override public void onBackPressed() { web.evaluateJavascript("back()", r -> { if (!"true".equals(r)) moveTaskToBack(true); }); }
    private void push() { if (loaded) web.evaluateJavascript("onState(" + app.core.state() + ")", null); }

    private static WebResourceResponse none() { return new WebResourceResponse("text/plain", "utf-8", 404, "Not found", null, new ByteArrayInputStream(new byte[0])); }
    private WebResourceResponse art(String id) {
        Core.Song s = app.core.byId(id); SafPhone p = app.phone; if (s == null || p == null) return none();
        File dir = new File(getCacheDir(), "art"), f = new File(dir, s.id + Long.toHexString(s.mtime)); byte[] b;
        try {
            if (f.exists()) b = Files.readAllBytes(f.toPath()); else { b = p.art(s); dir.mkdirs(); Files.write(f.toPath(), b == null ? new byte[0] : b); }
            return b == null || b.length == 0 ? none() : new WebResourceResponse("image/jpeg", null, new ByteArrayInputStream(b));
        } catch (IOException e) { return none(); }
    }

    /** What the pages may ask for. Called on a background thread. */
    private final class Bridge {
        @JavascriptInterface public String state() { return app.core.state().toString(); }
        @JavascriptInterface public String albums() { return app.core.albums().toString(); }
        @JavascriptInterface public void option(String k, String json) { try { app.core.option(k, new JSONTokener(json).nextValue()); } catch (JSONException e) { /* not a value */ } }
        @JavascriptInterface public void album(String key, boolean on) { app.core.album(key, on); }
        @JavascriptInterface public void sync() { runOnUiThread(() -> { if (Build.VERSION.SDK_INT >= 33) requestPermissions(new String[] { "android.permission.POST_NOTIFICATIONS" }, 0); }); app.core.start(); }
        @JavascriptInterface public void stop() { app.core.stop(); }
        @JavascriptInterface public void rescan() { app.scanned = System.currentTimeMillis(); app.core.scan(); app.core.check(); }
        @JavascriptInterface public void pickMusic() { runOnUiThread(() -> pick(MUSIC)); }
        @JavascriptInterface public void pickDisc() { runOnUiThread(() -> pick(DISC)); }
        @JavascriptInterface public void eject() { runOnUiThread(() -> open(new Intent(Settings.ACTION_INTERNAL_STORAGE_SETTINGS), 0)); }
        @JavascriptInterface public void tint(int top, int bottom) { int a = 0xff000000 | top, b = 0xff000000 | bottom; runOnUiThread(() -> frame.setBackground(new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, new int[] { a, a, a, b, b, b }))); }
    }
    private void open(Intent i, int code) { try { if (code == 0) startActivity(i); else startActivityForResult(i, code); } catch (ActivityNotFoundException e) { app.core.tell("This phone has no file picker."); } }
    private void pick(int what) {
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        if (what == MUSIC) i.putExtra(DocumentsContract.EXTRA_INITIAL_URI, DocumentsContract.buildDocumentUri(FILES, "primary:Music"));
        else if (Build.VERSION.SDK_INT >= 29) for (StorageVolume v : getSystemService(StorageManager.class).getStorageVolumes()) if (v.isRemovable() && v.getUuid() != null && !v.getUuid().equalsIgnoreCase(volumeOf("musicUri"))) i = v.createOpenDocumentTreeIntent();
        open(i, what);
    }
    private String volumeOf(String k) { String u = app.core.text(k, ""); return u.isEmpty() ? "" : SafCard.volume(Uri.parse(u)); }

    @Override protected void onActivityResult(int what, int result, Intent data) {
        Uri u = data == null ? null : data.getData(); if (result != RESULT_OK || u == null) return;
        String vol = FILES.equals(u.getAuthority()) ? SafCard.volume(u) : "";
        if (vol.isEmpty() || vol.equals("home")) { app.core.tell("Pick a folder on your " + (what == MUSIC ? "phone or its memory card." : "Disc.")); return; }
        if (what == DISC && vol.equals("primary")) { app.core.tell("That folder is on your phone. Pick your Disc instead."); return; }
        if (vol.equalsIgnoreCase(volumeOf(what == MUSIC ? "discUri" : "musicUri"))) { app.core.tell(what == MUSIC ? "That folder is on your Disc. Pick the music on your phone." : "That's where your music is. Pick your Disc instead."); return; }
        int access = Intent.FLAG_GRANT_READ_URI_PERMISSION | (what == DISC ? Intent.FLAG_GRANT_WRITE_URI_PERMISSION : 0); // the music folder is never opened for writing
        String key = what == MUSIC ? "musicUri" : "discUri", old = app.core.text(key, "");
        try { getContentResolver().takePersistableUriPermission(u, access); } catch (SecurityException e) { app.core.tell("Android didn't allow access to that folder."); return; }
        if (!old.isEmpty() && !old.equals(u.toString())) try { getContentResolver().releasePersistableUriPermission(Uri.parse(old), access); } catch (SecurityException e) { /* already gone */ }
        app.core.set(key, u.toString()); app.core.set(what == MUSIC ? "folder" : "disc", name(u, vol));
        if (what == MUSIC) app.music(u, !old.equals(u.toString())); else app.disc(u);
    }
    private String name(Uri u, String vol) {
        String id = DocumentsContract.getTreeDocumentId(u), path = id.substring(id.indexOf(':') + 1); if (!path.isEmpty()) return path;
        for (StorageVolume v : getSystemService(StorageManager.class).getStorageVolumes()) if (vol.equalsIgnoreCase(v.getUuid())) return v.getDescription(this);
        return vol;
    }
}
