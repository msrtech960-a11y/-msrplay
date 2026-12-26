package com.msr;
import android.app.WallpaperManager;
import android.content.Context;
import java.io.FileInputStream;
import java.lang.reflect.Method;
public class WallpaperMain {
  public static void main(String[] args) throws Exception {
    String path = args.length > 0 ? args[0] : "/sdcard/msr-wallpaper.jpg";
    Class<?> at = Class.forName("android.app.ActivityThread");
    Method m = at.getMethod("currentApplication");
    Context ctx = (Context) m.invoke(null);
    if (ctx == null) {
      Method sys = at.getMethod("systemMain");
      Object thread = sys.invoke(null);
      Method getCtx = at.getMethod("getSystemContext");
      ctx = (Context) getCtx.invoke(thread);
    }
    WallpaperManager wm = WallpaperManager.getInstance(ctx);
    try (FileInputStream in = new FileInputStream(path)) {
      wm.setStream(in, null, true,
        WallpaperManager.FLAG_SYSTEM | WallpaperManager.FLAG_LOCK);
    }
    System.out.println("MSR_WALLPAPER_OK " + path);
  }
}
