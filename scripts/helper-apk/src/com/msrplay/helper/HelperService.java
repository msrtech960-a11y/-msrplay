package com.msrplay.helper;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.util.Base64;
import android.util.Log;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
// Clipboard bridge: PC writes /sdcard/msr-clip-in.txt (base64) via adb,
// service sets phone clipboard. Phone clip changes -> /sdcard/msr-clip-out.txt.
public class HelperService extends Service {
  private Handler handler;
  private String lastIn = "";
  private String lastOut = "";
  private ClipboardManager cm;
  @Override public IBinder onBind(Intent i) { return null; }
  @Override public int onStartCommand(Intent i, int flags, int startId) {
    NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
    nm.createNotificationChannel(new NotificationChannel("msr", "MSRPlay", NotificationManager.IMPORTANCE_MIN));
    Notification n = new Notification.Builder(this, "msr")
      .setContentTitle("MSRPlay").setContentText("Copy-paste sync")
      .setSmallIcon(android.R.drawable.ic_dialog_info).build();
    startForeground(1, n);
    cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
    if (handler == null) {
      handler = new Handler(Looper.getMainLooper());
      handler.postDelayed(new Runnable() {
        public void run() { tick(); handler.postDelayed(this, 1000); }
      }, 500);
    }
    HelperActivity.writeMarker("msr-helper-service.txt", "MSR_SERVICE_OK");
    Log.i("MSRHelper", "MSR_SERVICE_OK");
    return START_STICKY;
  }
  private String readFile(String name) {
    try {
      File f = new File("/sdcard/" + name);
      if (!f.exists()) return null;
      FileInputStream in = new FileInputStream(f);
      byte[] buf = new byte[(int) Math.min(f.length(), 262144)];
      int n = in.read(buf); in.close();
      return n > 0 ? new String(buf, 0, n, "UTF-8").trim() : "";
    } catch (Exception e) { return null; }
  }
  private void tick() {
    try {
      String in = readFile("msr-clip-in.txt");
      if (in != null && in.length() > 0 && !in.equals(lastIn)) {
        lastIn = in;
        String text = new String(Base64.decode(in, Base64.DEFAULT), "UTF-8");
        cm.setPrimaryClip(ClipData.newPlainText("MSRPlay", text));
        lastOut = text;
        Log.i("MSRHelper", "MSR_CLIP_SET_OK " + text.length());
      }
      ClipData clip = cm.getPrimaryClip();
      if (clip != null && clip.getItemCount() > 0) {
        CharSequence cs = clip.getItemAt(0).coerceToText(this);
        String text = cs != null ? cs.toString() : "";
        if (text.length() > 0 && !text.equals(lastOut)) {
          lastOut = text;
          String b64 = Base64.encodeToString(text.getBytes("UTF-8"), Base64.NO_WRAP);
          FileOutputStream o = new FileOutputStream(new File("/sdcard/msr-clip-out.txt"));
          o.write(b64.getBytes("UTF-8")); o.close();
        }
      }
    } catch (Exception e) { Log.i("MSRHelper", "clip tick " + e); }
  }
}
