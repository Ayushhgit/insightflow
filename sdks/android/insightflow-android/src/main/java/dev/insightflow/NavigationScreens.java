package dev.insightflow;

import android.app.Activity;
import android.content.res.Resources;
import androidx.navigation.FloatingWindow;
import androidx.navigation.NavController;
import androidx.navigation.NavDestination;
import java.lang.ref.WeakReference;
import java.util.Locale;
import java.util.Map;
import java.util.WeakHashMap;

/** Names screens after the destinations of the Navigation component, in Compose and with fragments. Main thread only. */
final class NavigationScreens {
  private static final String[] PREFIXES = {"navigation_", "nav_"};
  private static final String[] SUFFIXES = {"Fragment", "_fragment", "Screen", "_screen", "Destination", "_destination"};

  /** Compose calls again whenever it draws, so each controller is remembered and followed only once. */
  private static final Map<NavController, Boolean> followed = new WeakHashMap<>();

  private NavigationScreens() {}

  /** @param controller null if it has gone in the meantime */
  static void follow(NavController controller, Engine engine) {
    if (controller == null || followed.put(controller, true) != null) return;
    // Its destinations are screens of the activity that is in front now, also while another one covers that.
    WeakReference<Activity> home = new WeakReference<>(engine.activity());
    controller.addOnDestinationChangedListener((source, destination, arguments) -> {
      try {
        // A dialog or a bottom sheet opens above a screen and isn't one itself.
        if (!(destination instanceof FloatingWindow)) engine.onDestination(home.get(), name(destination, engine.resources()));
      } catch (Throwable t) {
        Log.failed("following navigation", t);
      }
    });
  }

  private static String name(NavDestination destination, Resources resources) {
    String route = null;
    try {
      route = destination.getRoute();
    } catch (LinkageError e) {
      // Navigation before 2.4 has no routes.
    }
    return route != null ? ofRoute(route) : ofId(resources.getResourceEntryName(destination.getId()));
  }

  /**
   * "user/{id}?tab={tab}" is "user/[id]": the pattern, never what is filled in. A route that was made from a class, such as
   * "com.example.Product/{id}", is "Product".
   */
  static String ofRoute(String route) {
    int question = route.indexOf('?');
    String path = question < 0 ? route : route.substring(0, question);
    int slash = path.indexOf('/');
    String first = slash < 0 ? path : path.substring(0, slash);
    String name = first.substring(Math.max(first.lastIndexOf('.'), first.lastIndexOf('$')) + 1);
    if (name.length() < first.length() && !name.isEmpty() && Character.isUpperCase(name.charAt(0))) return name;
    return path.replace('{', '[').replace('}', ']');
  }

  /** "productFragment" and "nav_product" in a navigation graph are "Product". */
  static String ofId(String id) {
    String name = id;
    for (String prefix : PREFIXES) {
      if (name.length() > prefix.length() && name.startsWith(prefix)) name = name.substring(prefix.length());
    }
    for (String suffix : SUFFIXES) {
      if (name.length() > suffix.length() && name.endsWith(suffix)) name = name.substring(0, name.length() - suffix.length());
    }
    return name.substring(0, 1).toUpperCase(Locale.ROOT) + name.substring(1);
  }
}
