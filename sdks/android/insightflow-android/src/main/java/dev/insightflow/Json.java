package dev.insightflow;

import java.lang.reflect.Array;
import java.util.Date;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** org.json without its checked exceptions, and the way from an app's own values to JSON. */
final class Json {
  /** The server replaces larger properties too, so there is no point in carrying them around. */
  private static final int MAX_CHARS = 16 * 1024;
  private static final int MAX_DEPTH = 6;

  private Json() {}

  /** Null when the text is not a JSON object. */
  static JSONObject parse(String text) {
    if (text == null || text.isEmpty()) return null;
    try {
      return new JSONObject(text);
    } catch (JSONException e) {
      return null;
    }
  }

  /** From key, value, key, value… Pairs without a value are left out. */
  static JSONObject of(Object... pairs) {
    JSONObject object = new JSONObject();
    for (int i = 0; i + 1 < pairs.length; i += 2) put(object, (String) pairs[i], pairs[i + 1]);
    return object;
  }

  static void put(JSONObject object, String key, Object value) {
    if (value == null) return;
    try {
      object.put(key, value);
    } catch (JSONException e) {
      // NaN or infinite: JSON has no such number, so it is left out.
    }
  }

  /** A copy of an app's properties, taken before the app can change them. Null when there are none. */
  static JSONObject from(Map<String, ?> props) {
    if (props == null || props.isEmpty()) return null;
    JSONObject object = object(props, 0);
    return object.toString().length() > MAX_CHARS ? of("_truncated", true) : object;
  }

  private static JSONObject object(Map<?, ?> map, int depth) {
    JSONObject object = new JSONObject();
    for (Map.Entry<?, ?> entry : map.entrySet()) {
      put(object, String.valueOf(entry.getKey()), value(entry.getValue(), depth));
    }
    return object;
  }

  private static Object value(Object value, int depth) {
    if (value == null) return JSONObject.NULL;
    if (value instanceof Boolean || value instanceof Number) return value;
    if (value instanceof Date) return ((Date) value).getTime();
    if (depth < MAX_DEPTH) {
      if (value instanceof Map) return object((Map<?, ?>) value, depth + 1);
      if (value instanceof Iterable) {
        JSONArray array = new JSONArray();
        for (Object item : (Iterable<?>) value) array.put(value(item, depth + 1));
        return array;
      }
      if (value.getClass().isArray()) {
        JSONArray array = new JSONArray();
        for (int i = 0; i < Array.getLength(value); i++) array.put(value(Array.get(value, i), depth + 1));
        return array;
      }
    }
    return String.valueOf(value);
  }
}
