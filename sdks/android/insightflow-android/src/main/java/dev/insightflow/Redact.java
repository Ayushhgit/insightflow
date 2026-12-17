package dev.insightflow;

import java.io.UnsupportedEncodingException;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.util.Locale;
import java.util.regex.Pattern;

/** Takes out of texts and links what could identify a person, before anything is stored. */
final class Redact {
  private static final String REDACTED = "[redacted]";
  private static final Pattern SPACE = Pattern.compile("[\\s\\p{Z}]+");
  private static final Pattern EMAIL = Pattern.compile("[^\\s@]+@[^\\s@]+");
  private static final Pattern NUMBER = Pattern.compile("\\d{6,}");
  private static final Pattern SCHEME = Pattern.compile("[a-z][a-z0-9+.-]*");
  private static final int MAX_LABEL = 60;
  private static final int MAX_LINK = 1000;
  private static final int SECRET_LENGTH = 20;

  private Redact() {}

  /** The text on a control, without e-mail addresses and long numbers. */
  static String label(CharSequence raw) {
    if (raw == null) return "";
    String text = SPACE.matcher(raw).replaceAll(" ").trim();
    text = EMAIL.matcher(text).replaceAll("[email]");
    text = NUMBER.matcher(text).replaceAll("[number]");
    return cut(text, MAX_LABEL);
  }

  /** Shortens a text without leaving half a character at the end. */
  static String cut(String text, int max) {
    if (text.length() <= max) return text;
    return text.substring(0, Character.isHighSurrogate(text.charAt(max - 1)) ? max - 1 : max);
  }

  /**
   * A link that opened the app, or where it came from. Such links often carry sign-in tokens, so only the campaign
   * parameters stay, there is no fragment, and path segments that look like a token are replaced. Null when it isn't a link.
   */
  static String link(String raw) {
    int colon = raw == null ? -1 : raw.indexOf(':');
    if (colon <= 0) return null;
    String scheme = raw.substring(0, colon).toLowerCase(Locale.ROOT);
    if (!SCHEME.matcher(scheme).matches()) return null;
    String rest = raw.substring(colon + 1);
    // mailto:, tel:, content: and the like hold addresses, phone numbers and file names.
    if (!rest.startsWith("//") || scheme.equals("content") || scheme.equals("file")) return scheme + ":" + REDACTED;

    int hash = rest.indexOf('#');
    if (hash >= 0) rest = rest.substring(0, hash);
    int question = rest.indexOf('?');
    String campaign = question < 0 ? null : campaign(rest.substring(question + 1));
    String[] parts = rest.substring(2, question < 0 ? rest.length() : question).split("/", -1);

    StringBuilder link = new StringBuilder(scheme).append("://");
    String host = parts[0].substring(parts[0].lastIndexOf('@') + 1); // without user:password@
    // Only in an app's own scheme is the part after "//" just another piece of the path.
    boolean real = scheme.startsWith("http") || scheme.endsWith("-app");
    link.append(real ? host : segment(host));
    for (int i = 1; i < parts.length; i++) link.append('/').append(segment(parts[i]));
    if (campaign != null) link.append('?').append(campaign);
    return cut(link.toString(), MAX_LINK);
  }

  /** The utm_* parameters of a query string, as they were written. Null when there are none. */
  static String campaign(String query) {
    if (query == null) return null;
    StringBuilder kept = new StringBuilder();
    for (String pair : query.split("&")) {
      if (!pair.toLowerCase(Locale.ROOT).startsWith("utm_")) continue;
      if (kept.length() > 0) kept.append('&');
      kept.append(pair);
    }
    return kept.length() == 0 ? null : cut(kept.toString(), MAX_LINK);
  }

  /** The address of a screen: app://{package}/{name}. */
  static String screen(String appId, String name) {
    StringBuilder url = new StringBuilder("app://").append(appId);
    boolean empty = true;
    for (String part : name.split("/")) {
      if (part.trim().isEmpty()) continue;
      url.append('/').append(encode(secret(part) ? REDACTED : part));
      empty = false;
    }
    return empty ? url.append('/').toString() : url.toString();
  }

  private static String segment(String raw) {
    return secret(decode(raw)) ? REDACTED : raw;
  }

  /** Long and with a digit in it: more likely a token or an account number than a word. */
  private static boolean secret(String text) {
    if (text.length() < SECRET_LENGTH) return false;
    for (int i = 0; i < text.length(); i++) if (Character.isDigit(text.charAt(i))) return true;
    return false;
  }

  private static String encode(String text) {
    try {
      return URLEncoder.encode(text, "UTF-8").replace("+", "%20");
    } catch (UnsupportedEncodingException e) {
      throw new AssertionError(e); // every Java runtime has UTF-8
    }
  }

  private static String decode(String text) {
    try {
      return URLDecoder.decode(text.replace("+", "%2B"), "UTF-8");
    } catch (UnsupportedEncodingException | IllegalArgumentException e) {
      return text; // a stray % sign
    }
  }
}
