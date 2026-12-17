package dev.insightflow;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;

/**
 * Starts the SDK without any code when the manifest says which project the app belongs to. Android creates content providers
 * before everything else in an app; this one has no content.
 */
public final class InsightFlowProvider extends ContentProvider {
  private static final String PREFIX = "dev.insightflow.";

  @Override
  public boolean onCreate() {
    try {
      Context context = getContext();
      Bundle manifest = context.getPackageManager()
          .getApplicationInfo(context.getPackageName(), PackageManager.GET_META_DATA).metaData;
      if (manifest != null && manifest.containsKey(PREFIX + "PROJECT_ID")) {
        InsightFlow.start(context, text(manifest, "PROJECT_ID"), text(manifest, "API_HOST"), options(manifest));
      }
    } catch (Throwable t) {
      Log.failed("starting from the manifest", t);
    }
    return true;
  }

  private static InsightFlowOptions options(Bundle manifest) {
    InsightFlowOptions on = new InsightFlowOptions();
    String rate = text(manifest, "SAMPLE_RATE");
    return on
        .captureScreens(flag(manifest, "CAPTURE_SCREENS", on.captureScreens))
        .captureClicks(flag(manifest, "CAPTURE_CLICKS", on.captureClicks))
        .captureErrors(flag(manifest, "CAPTURE_ERRORS", on.captureErrors))
        .capturePerformance(flag(manifest, "CAPTURE_PERFORMANCE", on.capturePerformance))
        .captureSessions(flag(manifest, "CAPTURE_SESSIONS", on.captureSessions))
        .maskAllInputs(flag(manifest, "MASK_ALL_INPUTS", on.maskAllInputs))
        .maskAllText(flag(manifest, "MASK_ALL_TEXT", on.maskAllText))
        .maskWebViews(flag(manifest, "MASK_WEB_VIEWS", on.maskWebViews))
        .requireConsent(flag(manifest, "REQUIRE_CONSENT", on.requireConsent))
        .sampleRate(rate == null ? on.sampleRate : Double.parseDouble(rate))
        .debug(flag(manifest, "DEBUG", on.debug));
  }

  /** The manifest turns values that look like numbers into numbers. */
  @SuppressWarnings("deprecation") // the typed getters would need to know which
  private static String text(Bundle manifest, String key) {
    Object value = manifest.get(PREFIX + key);
    return value == null ? null : String.valueOf(value);
  }

  private static boolean flag(Bundle manifest, String key, boolean otherwise) {
    return manifest.getBoolean(PREFIX + key, otherwise);
  }

  @Override
  public Cursor query(Uri uri, String[] projection, String selection, String[] arguments, String order) {
    return null;
  }

  @Override
  public String getType(Uri uri) {
    return null;
  }

  @Override
  public Uri insert(Uri uri, ContentValues values) {
    return null;
  }

  @Override
  public int delete(Uri uri, String selection, String[] arguments) {
    return 0;
  }

  @Override
  public int update(Uri uri, ContentValues values, String selection, String[] arguments) {
    return 0;
  }
}
