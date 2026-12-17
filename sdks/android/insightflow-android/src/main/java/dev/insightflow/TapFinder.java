package dev.insightflow;

import android.graphics.Matrix;
import android.view.View;
import android.view.ViewGroup;
import android.widget.AbsListView;
import android.widget.AdapterView;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * Finds what a finger touched. It looks at the views the way Android itself hands out touches: the topmost first, and if it
 * doesn't react, whatever is behind it. Main thread only.
 */
final class TapFinder {
  private View reacting;
  private View deepest;
  private final float[] at = new float[2];
  private final float[] deepestAt = new float[2];
  private Target inCompose;
  private boolean hidden;

  private TapFinder() {}

  /** @param x position in the root view, in its own pixels */
  static Target find(View root, float x, float y) {
    TapFinder finder = new TapFinder();
    finder.visit(root, x, y);
    return finder.result(root);
  }

  private Target result(View root) {
    Target target;
    if (reacting == null && inCompose != null) {
      target = inCompose;
    } else {
      View view = reacting != null ? reacting : deepest != null ? deepest : root;
      float[] p = reacting != null ? at : deepestAt;
      String id = Labels.id(view);
      target = new Target(Labels.type(view), id, id == null ? around(view) : null, hidden ? "" : Labels.of(view),
          p[0] / Math.max(1, view.getWidth()), p[1] / Math.max(1, view.getHeight()));
    }
    return hidden ? target.hidden() : target;
  }

  /** The name of the nearest view around this one that has a name. */
  private static String around(View view) {
    String id = null;
    while (id == null && view.getParent() instanceof View) {
      view = (View) view.getParent();
      id = Labels.id(view);
    }
    return id;
  }

  /** Returns true once something that reacts to taps was found. Positions are in the view's own pixels. */
  private boolean visit(View view, float x, float y) {
    if (view.getVisibility() != View.VISIBLE || x < 0 || y < 0 || x >= view.getWidth() || y >= view.getHeight()) return false;
    if (Privacy.isHidden(view)) hidden = true;
    if (Privacy.isBlocked(view)) return found(view, x, y);

    View row = null;
    float[] inRow = null;
    if (view instanceof ViewGroup) {
      ViewGroup group = (ViewGroup) view;
      for (View child : topmostFirst(group)) {
        float[] p = inChild(group, child, x, y);
        if (p == null) continue;
        if (visit(child, p[0], p[1])) return true;
        if (row == null && p[0] >= 0 && p[1] >= 0 && p[0] < child.getWidth() && p[1] < child.getHeight()) {
          row = child;
          inRow = p;
        }
      }
    }
    if (Compose.draws(view)) {
      Compose.Hit hit = Compose.find(view, x, y);
      if (hit != null && (hit.reacts || inCompose == null)) inCompose = hit.target;
      if (hit != null && hit.reacts) return true;
    }
    // The rows of a list don't react themselves: the list does it for them.
    if (row != null && view instanceof AdapterView && ((AdapterView<?>) view).getOnItemClickListener() != null) {
      return found(row, inRow[0], inRow[1]);
    }
    if ((view.isClickable() || view.isLongClickable()) && !(view instanceof AbsListView)) return found(view, x, y);
    if (deepest == null) {
      deepest = view;
      deepestAt[0] = x;
      deepestAt[1] = y;
    }
    return false;
  }

  private boolean found(View view, float x, float y) {
    reacting = view;
    at[0] = x;
    at[1] = y;
    return true;
  }

  private static List<View> topmostFirst(ViewGroup group) {
    List<View> children = new ArrayList<>(group.getChildCount());
    for (int i = group.getChildCount() - 1; i >= 0; i--) children.add(group.getChildAt(i));
    // A stable sort: views at the same height stay in the order they are drawn in.
    Collections.sort(children, (a, b) -> Float.compare(b.getZ(), a.getZ()));
    return children;
  }

  /** The position as the child sees it: scrolled, moved, scaled, rotated. Null when the child is flattened to nothing. */
  private static float[] inChild(ViewGroup parent, View child, float x, float y) {
    float[] p = {x + parent.getScrollX() - child.getLeft(), y + parent.getScrollY() - child.getTop()};
    Matrix matrix = child.getMatrix();
    if (matrix.isIdentity()) return p;
    Matrix back = new Matrix();
    if (!matrix.invert(back)) return null;
    back.mapPoints(p);
    return p;
  }
}
