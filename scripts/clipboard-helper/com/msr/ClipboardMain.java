package com.msr;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.os.Looper;
import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
public class ClipboardMain {
  static Context ctx() throws Exception {
    Class<?> at = Class.forName("android.app.ActivityThread");
    Context c = (Context) at.getMethod("currentApplication").invoke(null);
    if (c == null) {
      Object thread = at.getMethod("systemMain").invoke(null);
      c = (Context) at.getMethod("getSystemContext").invoke(thread);
    }
    return c;
  }
  public static void main(String[] args) throws Exception {
    if (Looper.myLooper() == null) Looper.prepare();
    ClipboardManager cm = (ClipboardManager) ctx().getSystemService(Context.CLIPBOARD_SERVICE);
    String mode = args.length > 0 ? args[0] : "get";
    if ("set".equals(mode)) {
      String b64 = args.length > 1 ? args[1] : "";
      String text = new String(Base64.getDecoder().decode(b64), StandardCharsets.UTF_8);
      cm.setPrimaryClip(ClipData.newPlainText("MSRPlay", text));
      System.out.println("MSR_CLIP_SET_OK " + text.length());
    } else {
      ClipData clip = cm.getPrimaryClip();
      String text = "";
      if (clip != null && clip.getItemCount() > 0) {
        CharSequence cs = clip.getItemAt(0).coerceToText(ctx());
        if (cs != null) text = cs.toString();
      }
      System.out.println("MSR_CLIP_GET " + Base64.getEncoder().encodeToString(text.getBytes(StandardCharsets.UTF_8)));
    }
  }
}
