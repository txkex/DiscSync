package io.github.txkex.discsync;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import org.json.JSONObject;

/** Keeps a sync going with the screen off, and shows its progress as a notification. */
public final class SyncService extends Service {
    private PowerManager.WakeLock awake; private App app;

    @Override public int onStartCommand(Intent intent, int flags, int id) {
        app = (App) getApplication();
        getSystemService(NotificationManager.class).createNotificationChannel(new NotificationChannel("sync", "Sync progress", NotificationManager.IMPORTANCE_LOW));
        if (Build.VERSION.SDK_INT >= 29) startForeground(1, note(), ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC); else startForeground(1, note());
        if (awake == null) { awake = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "discsync:sync"); awake.acquire(6 * 3600 * 1000L); }
        app.notice = this::update; update(); return START_NOT_STICKY;
    }
    private void update() { if (app.core.busy()) getSystemService(NotificationManager.class).notify(1, note()); else { app.notice = null; stopForeground(STOP_FOREGROUND_REMOVE); stopSelf(); } }
    private Notification note() {
        JSONObject j = app.core.state().optJSONObject("job"); Notification.Builder b = new Notification.Builder(this, "sync").setSmallIcon(R.drawable.notice).setContentTitle("Syncing your Disc").setOngoing(true).setOnlyAlertOnce(true)
            .setContentIntent(PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE));
        if (j != null) { long all = Math.max(1, j.optLong("totalBytes")); b.setContentText(j.optString("name")).setProgress(1000, (int) (j.optLong("bytes") * 1000 / all), false); }
        return b.build();
    }
    @Override public void onTimeout(int id, int type) { app.core.stop(); stopSelf(); }
    @Override public void onDestroy() { if (app != null) app.notice = null; if (awake != null && awake.isHeld()) awake.release(); super.onDestroy(); }
    @Override public IBinder onBind(Intent i) { return null; }
}
