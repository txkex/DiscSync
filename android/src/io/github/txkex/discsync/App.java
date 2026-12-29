package io.github.txkex.discsync;

import android.app.Application;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;

/** Holds the sync engine, so a sync carries on when the window closes. */
public final class App extends Application {
    Core core; SafPhone phone; Runnable screen, notice; long scanned;
    final Handler ui = new Handler(Looper.getMainLooper()); private boolean queued;

    @Override public void onCreate() {
        super.onCreate();
        core = new Core(getFilesDir(), () -> { synchronized (this) { if (queued) return; queued = true; } ui.postDelayed(this::changed, 120); });
        String m = core.text("musicUri", ""), d = core.text("discUri", "");
        if (!m.isEmpty()) music(Uri.parse(m), false); if (!d.isEmpty()) disc(Uri.parse(d));
        IntentFilter f = new IntentFilter(); for (String a : new String[] { Intent.ACTION_MEDIA_MOUNTED, Intent.ACTION_MEDIA_UNMOUNTED, Intent.ACTION_MEDIA_EJECT, Intent.ACTION_MEDIA_REMOVED, Intent.ACTION_MEDIA_BAD_REMOVAL }) f.addAction(a); f.addDataScheme("file");
        registerReceiver(new BroadcastReceiver() { @Override public void onReceive(Context c, Intent i) { ui.postDelayed(core::check, 1200); ui.postDelayed(core::check, 5000); } }, f);
    }
    void music(Uri tree, boolean isNew) { phone = new SafPhone(this, tree); scanned = System.currentTimeMillis(); core.phone(phone, isNew); }
    void disc(Uri tree) { core.card(new SafCard(this, tree), SafCard.volume(tree)); }

    private void changed() {
        synchronized (this) { queued = false; }
        if (core.busy() && notice == null) try { startForegroundService(new Intent(this, SyncService.class)); } catch (RuntimeException e) { /* not allowed from the background: the sync still runs */ }
        if (notice != null) notice.run(); if (screen != null) screen.run();
    }
}
