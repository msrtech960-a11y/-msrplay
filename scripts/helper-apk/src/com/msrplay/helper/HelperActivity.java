package com.msrplay.helper;
import android.app.Activity;
import android.app.WallpaperManager;
import android.content.Intent;
import android.os.Bundle;
import android.util.Log;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
public class HelperActivity extends Activity {
  static void writeMarker(String name, String text) {
    try {
      File f = new File("/sdcard/" + name);
      FileOutputStream o = new FileOutputStream(f);
      o.write(text.getBytes("UTF-8")); o.close();
    } catch (Exception e) { Log.i("MSRHelper", "marker fail " + e); }
  }
  @Override protected void onCreate(Bundle b) {
    super.onCreate(b);
    Intent i = getIntent();
    String mode = i != null ? i.getStringExtra("mode") : null;
    try {
      if ("wallpaper".equals(mode)) {
        String path = i.getStringExtra("path");
        if (path == null) path = "/sdcard/msr-wallpaper.jpg";
        WallpaperManager wm = WallpaperManager.getInstance(this);
        FileInputStream in = new FileInputStream(path);
        wm.setStream(in, null, true,
          WallpaperManager.FLAG_SYSTEM | WallpaperManager.FLAG_LOCK);
        in.close();
        writeMarker("msr-wallpaper-done.txt", "MSR_WALLPAPER_OK " + path);
        Log.i("MSRHelper", "MSR_WALLPAPER_OK " + path);
      } else if ("service".equals(mode)) {
        startForegroundService(new Intent(this, HelperService.class));
        writeMarker("msr-helper-service.txt", "MSR_SERVICE_STARTED");
      }
    } catch (Exception e) {
      writeMarker("msr-wallpaper-done.txt", "MSR_WALLPAPER_FAIL " + e);
      Log.i("MSRHelper", "MSR_WALLPAPER_FAIL " + e);
    }
    finish();
  }
}
