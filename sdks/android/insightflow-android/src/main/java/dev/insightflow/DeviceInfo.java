package dev.insightflow;

import android.app.ActivityManager;
import android.app.UiModeManager;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.hardware.display.DisplayManager;
import android.net.ConnectivityManager;
import android.net.NetworkCapabilities;
import android.net.NetworkInfo;
import android.os.BatteryManager;
import android.os.Build;
import android.provider.Settings.Global;
import android.telephony.TelephonyManager;
import android.util.DisplayMetrics;
import android.view.Display;
import java.util.Locale;
import java.util.TimeZone;
import org.json.JSONObject;

/**
 * The app and the device, as far as they can be described without asking the user for a permission, and without anything that
 * would recognise the device elsewhere: no advertising id, no serial number, no name its owner gave it.
 */
final class DeviceInfo {
  private static final double GIGABYTE = 1024 * 1024 * 1024;

  private DeviceInfo() {}

  /** The "a" object of an upload. */
  static JSONObject app(Context context) {
    String version = null;
    String build = null;
    try {
      PackageInfo info = context.getPackageManager().getPackageInfo(context.getPackageName(), 0);
      version = info.versionName;
      build = String.valueOf(Build.VERSION.SDK_INT >= 28 ? info.getLongVersionCode() : oldVersionCode(info));
    } catch (PackageManager.NameNotFoundException e) {
      // An app always finds itself.
    }
    return Json.of("pl", "android", "id", context.getPackageName(), "v", version, "b", build, "fw", "android",
        "sdk", BuildConfig.VERSION, "in", installer(context));
  }

  @SuppressWarnings("deprecation")
  private static long oldVersionCode(PackageInfo info) {
    return info.versionCode;
  }

  @SuppressWarnings("deprecation")
  private static String installer(Context context) {
    try {
      PackageManager packages = context.getPackageManager();
      String name = context.getPackageName();
      return Build.VERSION.SDK_INT >= 30
          ? packages.getInstallSourceInfo(name).getInstallingPackageName()
          : packages.getInstallerPackageName(name);
    } catch (Exception e) {
      return null;
    }
  }

  /** The "d" object of an upload, without what only the engine knows. Every part that fails is left out. */
  static JSONObject device(Context context) {
    JSONObject d = Json.of(
        "mf", Build.MANUFACTURER, "mdl", Build.MODEL, "osv", Build.VERSION.RELEASE, "api", Build.VERSION.SDK_INT,
        "cpu", Runtime.getRuntime().availableProcessors(), "arch", Build.SUPPORTED_ABIS.length > 0 ? Build.SUPPORTED_ABIS[0] : null,
        "cd", 24, "tz", TimeZone.getDefault().getID(), "emu", isEmulator() ? 1 : null);
    part(() -> display(context, d));
    part(() -> configuration(context.getResources().getConfiguration(), d));
    part(() -> Json.put(d, "mem", memory(context)));
    part(() -> Json.put(d, "tp", touchPoints(context.getPackageManager())));
    part(() -> Json.put(d, "rm", Global.getFloat(context.getContentResolver(), Global.ANIMATOR_DURATION_SCALE, 1) == 0 ? 1 : null));
    part(() -> Json.put(d, "net", network(context)));
    part(() -> Json.put(d, "car", carrier(context)));
    part(() -> battery(context, d));
    return d;
  }

  private static void part(Runnable part) {
    try {
      part.run();
    } catch (RuntimeException e) { // a permission the app removed, or a manufacturer's own idea of Android
      Log.failed("reading a device detail", e);
    }
  }

  private static void display(Context context, JSONObject d) {
    Display display = ((DisplayManager) context.getSystemService(Context.DISPLAY_SERVICE)).getDisplay(Display.DEFAULT_DISPLAY);
    DisplayMetrics size = new DisplayMetrics();
    display.getRealMetrics(size);
    int width = Math.round(size.widthPixels / size.density);
    int height = Math.round(size.heightPixels / size.density);
    Json.put(d, "sc", width + "x" + height);
    Json.put(d, "dpr", Math.round(size.density * 1000) / 1000.0);
    Json.put(d, "ff", formFactor(context, Math.min(width, height)));
  }

  private static String formFactor(Context context, int shortSide) {
    UiModeManager mode = (UiModeManager) context.getSystemService(Context.UI_MODE_SERVICE);
    if (mode != null && mode.getCurrentModeType() == Configuration.UI_MODE_TYPE_TELEVISION) return "tv";
    if (context.getPackageManager().hasSystemFeature("android.hardware.type.pc")) return "desktop"; // also Chromebooks
    return shortSide >= 600 ? "tablet" : "phone";
  }

  @SuppressWarnings("deprecation")
  private static void configuration(Configuration c, JSONObject d) {
    Json.put(d, "fsz", Math.round(c.fontScale * 100) / 100.0);
    Json.put(d, "cs", (c.uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES ? "dark" : "light");
    Json.put(d, "ln", Locale.getDefault().toLanguageTag());
    if (Build.VERSION.SDK_INT >= 24) Json.put(d, "lns", c.getLocales().toLanguageTags());
    else if (c.locale != null) Json.put(d, "lns", c.locale.toLanguageTag());
  }

  private static double memory(Context context) {
    ActivityManager.MemoryInfo info = new ActivityManager.MemoryInfo();
    ((ActivityManager) context.getSystemService(Context.ACTIVITY_SERVICE)).getMemoryInfo(info);
    if (Build.VERSION.SDK_INT >= 34) return Math.round(info.advertisedMem / GIGABYTE);
    double gigabytes = info.totalMem / GIGABYTE; // what is left after the system took its share, so a little less than sold
    return gigabytes > 1.5 ? Math.ceil(gigabytes) : Math.ceil(gigabytes * 2) / 2;
  }

  /** Android only says "one", "two" or "five or more". Browsers report it the same way. */
  private static int touchPoints(PackageManager packages) {
    if (packages.hasSystemFeature(PackageManager.FEATURE_TOUCHSCREEN_MULTITOUCH_JAZZHAND)) return 5;
    if (packages.hasSystemFeature(PackageManager.FEATURE_TOUCHSCREEN_MULTITOUCH)) return 2;
    return packages.hasSystemFeature(PackageManager.FEATURE_TOUCHSCREEN) ? 1 : 0;
  }

  @SuppressWarnings("deprecation")
  private static String network(Context context) {
    ConnectivityManager networks = (ConnectivityManager) context.getSystemService(Context.CONNECTIVITY_SERVICE);
    if (Build.VERSION.SDK_INT >= 23) {
      NetworkCapabilities can = networks.getNetworkCapabilities(networks.getActiveNetwork());
      if (can == null) return "none";
      if (can.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) return "vpn";
      if (can.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) return "wifi";
      if (can.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)) return "cellular";
      return can.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) ? "ethernet" : null;
    }
    NetworkInfo active = networks.getActiveNetworkInfo();
    if (active == null || !active.isConnected()) return "none";
    switch (active.getType()) {
      case ConnectivityManager.TYPE_VPN:
        return "vpn";
      case ConnectivityManager.TYPE_WIFI:
        return "wifi";
      case ConnectivityManager.TYPE_MOBILE:
        return "cellular";
      case ConnectivityManager.TYPE_ETHERNET:
        return "ethernet";
      default:
        return null;
    }
  }

  private static String carrier(Context context) {
    TelephonyManager phone = (TelephonyManager) context.getSystemService(Context.TELEPHONY_SERVICE);
    String name = phone == null ? null : phone.getNetworkOperatorName();
    return name == null || name.isEmpty() ? null : name;
  }

  private static void battery(Context context, JSONObject d) {
    // The system keeps the last one of these broadcasts, so this is an answer and not a registration.
    Intent state = context.registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
    if (state == null) return;
    int level = state.getIntExtra(BatteryManager.EXTRA_LEVEL, -1);
    int full = state.getIntExtra(BatteryManager.EXTRA_SCALE, 100);
    if (level >= 0 && full > 0) Json.put(d, "bt", Math.round(100f * level / full));
    if (state.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) != 0) Json.put(d, "bc", 1);
  }

  private static boolean isEmulator() {
    String hardware = Build.HARDWARE.toLowerCase(Locale.ROOT);
    return hardware.contains("goldfish") || hardware.contains("ranchu") || hardware.contains("vbox")
        || Build.PRODUCT.startsWith("sdk_") || Build.PRODUCT.contains("_sdk") || Build.PRODUCT.equals("sdk")
        || Build.FINGERPRINT.startsWith("generic") || Build.MODEL.contains("Emulator");
  }
}
