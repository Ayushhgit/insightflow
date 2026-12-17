package dev.insightflow;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.os.Build;
import android.os.Handler;
import android.os.SystemClock;
import android.view.PixelCopy;
import android.view.View;
import androidx.annotation.RequiresApi;
import java.util.List;

/**
 * Takes pictures of the app. Since Android 8 the graphics chip copies what is on the screen; before that, the views have to
 * draw themselves once more.
 *
 * <p>A copy shows the last frame that was drawn, or one that is drawn while the copy is being made. What has to be covered
 * must be known for exactly that frame. So a picture only begins when nothing is waiting to be drawn, and until the copy is
 * there, the areas to cover are collected again after every frame. If that fails even once, there is no picture.
 */
final class Camera {
  static final int COPIES_SINCE = 26;
  static final int COPIES_POPUPS_SINCE = 34;

  interface Result {
    /** Called on the worker thread. */
    void onTaken(Shot shot);
  }

  private final Handler main;
  private final Worker worker;
  private final Result result;
  private Shot current;
  /** How long drawing the views kept the main thread busy the last time, in ms. */
  private long drawMs;

  Camera(Handler main, Worker worker, Result result) {
    this.main = main;
    this.worker = worker;
    this.result = result;
  }

  boolean isBusy() {
    return current != null;
  }

  long drawMs() {
    return drawMs;
  }

  /**
   * Begins a picture.
   *
   * @param justDrawn everything on the screen was drawn a moment ago
   * @return false when a frame has to be drawn first; one has been asked for
   */
  boolean take(String url, List<View> roots, Settings settings, boolean stretched, boolean justDrawn) {
    if (Build.VERSION.SDK_INT >= COPIES_SINCE && !justDrawn) {
      boolean waiting = false;
      for (View root : roots) {
        if (!root.isDirty() && !root.isLayoutRequested()) continue;
        root.invalidate();
        waiting = true;
      }
      if (waiting) return false;
    }
    final Shot shot = new Shot(url, roots, settings, stretched);
    current = shot;
    shot.look();
    draw(shot);
    worker.post(() -> copy(shot, 0));
    return true;
  }

  /** A frame was drawn while the copy was being made. It may be the one in the copy. */
  void afterFrame() {
    if (current != null) current.look();
  }

  /** Draws the windows that can't be copied on this version of Android. */
  private void draw(Shot shot) {
    long start = SystemClock.uptimeMillis();
    for (Shot.Layer layer : shot.layers) {
      if (layer.secret || Shot.isCopied(layer)) continue;
      try {
        Bitmap bitmap = Bitmap.createBitmap(layer.width, layer.height, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bitmap);
        canvas.scale(shot.scale, shot.scale);
        layer.root.draw(canvas);
        layer.bitmap = bitmap;
      } catch (Throwable t) { // some views can only be drawn by the graphics chip
        Log.failed("drawing a window", t);
        if (layer == shot.layers.get(0)) shot.spoiled = true; // a popup just stays a block
      }
    }
    drawMs = SystemClock.uptimeMillis() - start;
  }

  /** Copies the windows one after the other. On the worker thread, because before Android 14 this waits for the copy. */
  private void copy(final Shot shot, final int index) {
    if (shot.spoiled || index == shot.layers.size()) {
      main.post(() -> finish(shot));
      return;
    }
    Shot.Layer layer = shot.layers.get(index);
    if (layer.secret || !Shot.isCopied(layer)) {
      copy(shot, index + 1);
      return;
    }
    try {
      layer.bitmap = Bitmap.createBitmap(layer.width, layer.height, Bitmap.Config.ARGB_8888);
      if (Build.VERSION.SDK_INT >= COPIES_POPUPS_SINCE && layer.window == null) copyPopup(shot, layer, index);
      else if (Build.VERSION.SDK_INT >= COPIES_SINCE) copyWindow(shot, layer, index);
    } catch (Throwable t) { // the window has just gone away
      copied(shot, index, false);
    }
  }

  @RequiresApi(26)
  private void copyWindow(final Shot shot, Shot.Layer layer, final int index) {
    PixelCopy.request(layer.window, layer.bitmap, status -> copied(shot, index, status == PixelCopy.SUCCESS), worker.handler());
  }

  @RequiresApi(34)
  private void copyPopup(final Shot shot, Shot.Layer layer, final int index) {
    PixelCopy.request(PixelCopy.Request.Builder.ofWindow(layer.root).setDestinationBitmap(layer.bitmap).build(),
        job -> worker.post(job), copy -> copied(shot, index, copy.getStatus() == PixelCopy.SUCCESS));
  }

  private void copied(Shot shot, int index, boolean success) {
    if (!success) shot.spoiled = true;
    copy(shot, index + 1);
  }

  private void finish(final Shot shot) {
    shot.look();
    Log.d("picture of " + shot.url + ": " + shot.looks() + ", drawing " + drawMs + " ms");
    worker.post(() -> {
      try {
        if (!shot.spoiled) result.onTaken(shot);
      } finally {
        for (Shot.Layer layer : shot.layers) if (layer.bitmap != null) layer.bitmap.recycle();
        main.post(() -> current = null);
      }
    });
  }
}
