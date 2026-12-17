package dev.insightflow;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.PorterDuff;
import android.graphics.Rect;
import android.os.Build;
import android.util.Base64;
import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.util.Arrays;
import java.util.zip.CRC32;

/**
 * Makes one image of a shot: puts the windows on top of each other, covers what must not be seen, and compresses the result.
 * Nothing that is covered is ever compressed, stored or sent. Worker thread only.
 */
final class Painter {
  private static final int QUALITY = 50;
  private static final int COVER = 0xff98a2b3;

  private final Paint cover = new Paint();
  /** The last picture's pixels, to see whether anything changed. Kept, because allocating megabytes twice a second costs. */
  private byte[] pixels = new byte[0];
  private long fingerprint;

  Painter() {
    cover.setColor(COVER);
  }

  /**
   * Returns the image as a data URI, or null when it would look the same as the last one.
   *
   * @param always it is needed even then
   */
  String paint(Shot shot, boolean always) {
    Bitmap picture = compose(shot);
    long now = fingerprint(picture, shot);
    if (now == fingerprint && !always) return null;
    fingerprint = now;
    ByteArrayOutputStream image = new ByteArrayOutputStream(32 * 1024);
    picture.compress(format(), QUALITY, image);
    return "data:image/webp;base64," + Base64.encodeToString(image.toByteArray(), Base64.NO_WRAP);
  }

  /** Gives the memory back while the app isn't in use. */
  void release() {
    pixels = new byte[0];
  }

  @SuppressWarnings("deprecation") // WEBP is what the lossy format was called before Android 11
  private static Bitmap.CompressFormat format() {
    return Build.VERSION.SDK_INT >= 30 ? Bitmap.CompressFormat.WEBP_LOSSY : Bitmap.CompressFormat.WEBP;
  }

  private Bitmap compose(Shot shot) {
    Shot.Layer base = shot.layers.get(0);
    Bitmap picture = base.bitmap;
    if (picture == null) {
      picture = Bitmap.createBitmap(base.width, base.height, Bitmap.Config.ARGB_8888);
      picture.eraseColor(COVER);
    }
    Canvas canvas = new Canvas(picture);
    for (Shot.Layer layer : shot.layers) {
      if (layer != base) {
        if (layer.dim > 0) canvas.drawColor(Color.argb(Math.round(255 * Math.min(1, layer.dim)), 0, 0, 0));
        if (layer.bitmap != null) canvas.drawBitmap(layer.bitmap, layer.left, layer.top, null);
        else canvas.drawRect(layer.left, layer.top, layer.left + layer.width, layer.top + layer.height, cover);
      }
      for (Rect area : layer.covers.solid) canvas.drawRect(shot.inPicture(layer, area), cover);
    }
    // Behind a window that lets its background show through there is black, and no transparency in the image.
    canvas.drawColor(Color.BLACK, PorterDuff.Mode.DST_OVER);
    picture.setHasAlpha(false);
    return picture;
  }

  /** A checksum of the pixels, except where a cursor blinks. */
  private long fingerprint(Bitmap picture, Shot shot) {
    int size = picture.getRowBytes() * picture.getHeight();
    if (pixels.length != size) pixels = new byte[size];
    picture.copyPixelsToBuffer(ByteBuffer.wrap(pixels));
    for (Shot.Layer layer : shot.layers) {
      for (Rect area : layer.covers.restless) {
        Rect r = shot.inPicture(layer, area);
        if (!r.intersect(0, 0, picture.getWidth(), picture.getHeight())) continue;
        for (int y = r.top; y < r.bottom; y++) {
          int row = y * picture.getRowBytes();
          Arrays.fill(pixels, row + r.left * 4, row + r.right * 4, (byte) 0);
        }
      }
    }
    CRC32 sum = new CRC32();
    sum.update(pixels, 0, size);
    return sum.getValue();
  }
}
