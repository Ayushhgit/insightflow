package dev.insightflow;

import android.graphics.Bitmap;
import android.graphics.Rect;
import android.os.Build;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import java.util.ArrayList;
import java.util.List;

/** A picture in the making: the windows on the screen from back to front, and what must not be seen in them. */
final class Shot {
  /** A picture is as wide as the window in logical pixels, but not wider than this. */
  private static final int MAX_WIDTH = 480;
  /** How far Android 12 and later stretch a list that is pulled beyond its end, as a share of its size, rounded up. */
  private static final float STRETCH = 0.035f;

  /** One window. Sizes and positions are in the picture's pixels. */
  static final class Layer {
    final View root;
    final Window window;
    final int left;
    final int top;
    final int width;
    final int height;
    /** How much the window darkens what is behind it, 0 to 1. */
    final float dim;
    /** The app protects this window from screenshots (FLAG_SECURE), so it isn't captured. */
    final boolean secret;
    final Covers covers;
    Bitmap bitmap;

    private Layer(View root, View base, float scale, Settings settings) {
      this.root = root;
      window = Windows.of(root);
      int[] at = new int[2];
      int[] baseAt = new int[2];
      onScreen(root, at);
      onScreen(base, baseAt);
      left = Math.round((at[0] - baseAt[0]) * scale);
      top = Math.round((at[1] - baseAt[1]) * scale);
      width = Math.max(1, Math.round(root.getWidth() * scale));
      height = Math.max(1, Math.round(root.getHeight() * scale));
      ViewGroup.LayoutParams params = root.getLayoutParams();
      WindowManager.LayoutParams how = params instanceof WindowManager.LayoutParams ? (WindowManager.LayoutParams) params : null;
      dim = how != null && (how.flags & WindowManager.LayoutParams.FLAG_DIM_BEHIND) != 0 ? how.dimAmount : 0;
      secret = how != null && (how.flags & WindowManager.LayoutParams.FLAG_SECURE) != 0;
      covers = new Covers(settings);
    }

    /** Where the window itself is, whether or not its content was moved up for the keyboard. */
    private static void onScreen(View root, int[] position) {
      int[] moved = new int[2];
      root.getLocationInWindow(moved);
      root.getLocationOnScreen(position);
      position[1] -= moved[1];
    }
  }

  final Moment at = Moment.now();
  /** The screen it shows. */
  final String url;
  /** Size of the activity's window in logical pixels. */
  final int width;
  final int height;
  /** From the window's pixels to the picture's. */
  final float scale;
  final List<Layer> layers = new ArrayList<>();
  /** The content may be stretched at the moment, which moves it without the views knowing. */
  final boolean stretched;
  /** Something went wrong on the way, so nobody can say whether everything is covered. */
  volatile boolean spoiled;
  /** How often {@link #look} was needed, and how long the main thread was busy with it at most. */
  private int looks;
  private long longestNs;

  /** @param roots visible windows from back to front; the first is the activity's */
  Shot(String url, List<View> roots, Settings settings, boolean stretched) {
    this.url = url;
    this.stretched = stretched;
    View base = roots.get(0);
    float density = base.getResources().getDisplayMetrics().density;
    width = Math.max(1, Math.round(base.getWidth() / density));
    height = Math.max(1, Math.round(base.getHeight() / density));
    scale = Math.min(MAX_WIDTH, width) / (float) base.getWidth();
    for (View root : roots) layers.add(new Layer(root, base, scale, settings));
  }

  /** Finds what has to be covered right now, in addition to what was found before. Main thread only. */
  void look() {
    long start = System.nanoTime();
    try {
      for (Layer layer : layers) {
        if (!layer.secret && layer.root.isAttachedToWindow()) layer.covers.look(layer.root, isCopied(layer));
      }
    } catch (Throwable t) {
      spoiled = true;
      Log.failed("looking for what to cover", t);
    }
    looks++;
    longestNs = Math.max(longestNs, System.nanoTime() - start);
  }

  /** For developers who want to know what pictures cost: "3 looks of up to 420 µs". */
  String looks() {
    return looks + " looks of up to " + longestNs / 1000 + " µs";
  }

  /** Whether the window's pixels are copied from the screen. Otherwise its views are drawn into the picture. */
  static boolean isCopied(Layer layer) {
    return Build.VERSION.SDK_INT >= (layer.window != null ? Camera.COPIES_SINCE : Camera.COPIES_POPUPS_SINCE);
  }

  /** An area of a window as it is in the picture, a little larger rather than smaller. */
  Rect inPicture(Layer layer, Rect area) {
    float slackX = 1;
    float slackY = 1;
    if (stretched) {
      slackX += layer.width * STRETCH;
      slackY += layer.height * STRETCH;
    }
    return new Rect(
        layer.left + (int) Math.floor(area.left * scale - slackX), layer.top + (int) Math.floor(area.top * scale - slackY),
        layer.left + (int) Math.ceil(area.right * scale + slackX), layer.top + (int) Math.ceil(area.bottom * scale + slackY));
  }
}
