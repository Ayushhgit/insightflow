package dev.insightflow;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;

/** What opened the app: a link, a campaign, another app. Everything in here is already cleaned. */
final class Arrival {
  static final Arrival NONE = new Arrival(null, null, null);

  /** The link that was opened, for $app_open. */
  final String link;
  /** Where it was opened from: a web page or android-app://{package}. */
  final String referrer;
  /** utm_source=…&utm_medium=…&utm_campaign=… */
  final String campaign;

  Arrival(String link, String referrer, String campaign) {
    this.link = link;
    this.referrer = referrer;
    this.campaign = campaign;
  }

  /** @param reused the activity was there before and got another intent: Android only remembers who sent the first one */
  static Arrival of(Activity activity, boolean reused) {
    Intent intent = activity.getIntent();
    if (intent == null || isFromHomeScreen(intent)) return NONE;
    Uri data = intent.getData();
    String link = data == null ? null : Redact.link(data.toString());
    String campaign = data == null || data.isOpaque() ? null : Redact.campaign(data.getEncodedQuery());
    Uri from = reused ? named(intent) : sender(activity);
    boolean own = from == null || activity.getPackageName().equals(from.getHost());
    return new Arrival(link, own ? null : Redact.link(from.toString()), campaign);
  }

  private static boolean isFromHomeScreen(Intent intent) {
    if ((intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return true; // the list of recent apps
    return Intent.ACTION_MAIN.equals(intent.getAction())
        && (intent.hasCategory(Intent.CATEGORY_LAUNCHER) || intent.hasCategory(Intent.CATEGORY_LEANBACK_LAUNCHER));
  }

  private static Uri sender(Activity activity) {
    return Build.VERSION.SDK_INT < 22 ? null : activity.getReferrer();
  }

  /** What the sender says about itself. Browsers put the web page there. */
  @SuppressWarnings("deprecation") // the typed getter is new in Android 13
  private static Uri named(Intent intent) {
    try {
      Object page = intent.getExtras() == null ? null : intent.getExtras().get("android.intent.extra.REFERRER");
      return page instanceof Uri ? (Uri) page : null;
    } catch (RuntimeException e) { // the intent carries something only its sender can read
      return null;
    }
  }
}
