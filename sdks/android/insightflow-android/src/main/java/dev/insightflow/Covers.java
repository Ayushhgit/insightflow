package dev.insightflow;

import android.graphics.Rect;
import android.graphics.RectF;
import android.os.Build;
import android.view.SurfaceView;
import android.view.TextureView;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebView;
import android.widget.TextView;
import java.util.LinkedHashSet;
import java.util.Set;

/**
 * The parts of one window that its picture must not show, in pixels of that picture before it is scaled. Views move between
 * the moment they are looked at and the moment the pixels are copied. So this can look several times, and whatever it ever
 * found stays covered. Main thread only, except for reading the result.
 */
final class Covers {
  final boolean inputs;
  final boolean text;
  private final boolean webViews;

  final Set<Rect> solid = new LinkedHashSet<>();
  /** Where a change alone doesn't make a new picture, because a cursor blinks in there. */
  final Set<Rect> restless = new LinkedHashSet<>();

  /** What has to be added to y to get from positions of views, and of Compose, to the picture. */
  private int fromViews;
  private int fromCompose;

  Covers(Settings settings) {
    inputs = settings.maskInputs;
    text = settings.maskText;
    webViews = settings.maskWebViews;
  }

  /** @param copied the picture is a copy of the screen; otherwise the views are drawn into it */
  void look(View root, boolean copied) {
    // To make room for the keyboard, a window can move its content up without telling the views. On the screen it has
    // moved, when the views are drawn it has not. Only Compose includes the move in its positions.
    int[] position = new int[2];
    root.getLocationInWindow(position);
    int moved = position[1];
    fromViews = copied ? moved : 0;
    fromCompose = copied ? 0 : -moved;
    visit(root);
  }

  /** Covers a part of what Compose drew. */
  void add(Rect area) {
    put(solid, area, fromCompose);
  }

  void ignoreChanges(Rect area) {
    put(restless, area, fromCompose);
  }

  private void visit(View view) {
    if (view.getVisibility() != View.VISIBLE) return;
    if (Privacy.isHidden(view)) {
      coverAll(view);
    } else if (view instanceof TextView) {
      visitText((TextView) view);
    } else if (view instanceof WebView) {
      if (webViews) cover(view, solid);
    } else if (Compose.draws(view)) {
      // Before the next question: while somebody types in one of its fields, the whole view says that it is a text editor.
      Compose.cover(view, this);
      visitChildren(view);
    } else if (view instanceof TextureView || view instanceof SurfaceView || view.onCheckIsTextEditor()) {
      // Camera, video and maps, which a copy of the window sometimes has and sometimes hasn't; editors that draw themselves.
      cover(view, solid);
    } else {
      visitChildren(view);
    }
  }

  private void visitChildren(View view) {
    if (!(view instanceof ViewGroup)) return;
    ViewGroup group = (ViewGroup) view;
    for (int i = 0; i < group.getChildCount(); i++) visit(group.getChildAt(i));
  }

  private void visitText(TextView view) {
    boolean input = Privacy.isInput(view);
    if (text || Privacy.isPassword(view) || (inputs && input && view.length() > 0)) cover(view, solid);
    else if (input && view.isFocused()) cover(view, restless);
  }

  /** Covers a view and, if its parent lets it draw outside of itself, the views in it that may do so. */
  private void coverAll(View view) {
    cover(view, solid);
    boolean clipped = !(view.getParent() instanceof ViewGroup) || ((ViewGroup) view.getParent()).getClipChildren();
    if (clipped || !(view instanceof ViewGroup)) return;
    ViewGroup group = (ViewGroup) view;
    for (int i = 0; i < group.getChildCount(); i++) {
      if (group.getChildAt(i).getVisibility() == View.VISIBLE) coverAll(group.getChildAt(i));
    }
  }

  private void cover(View view, Set<Rect> areas) {
    Rect visible = new Rect();
    if (visiblePart(view, visible)) put(areas, visible, fromViews);
  }

  /**
   * The part of a view that can be seen, in its window. Before Android 7 the system cut it down to the parent even where
   * the parent lets its children stick out, and what stuck out would have stayed uncovered.
   */
  private static boolean visiblePart(View view, Rect part) {
    if (Build.VERSION.SDK_INT >= 24) return view.getGlobalVisibleRect(part);
    RectF area = new RectF(0, 0, view.getWidth(), view.getHeight());
    View child = view;
    while (child.getParent() instanceof ViewGroup) {
      ViewGroup group = (ViewGroup) child.getParent();
      if (!child.getMatrix().isIdentity()) child.getMatrix().mapRect(area);
      area.offset(child.getLeft() - group.getScrollX(), child.getTop() - group.getScrollY());
      // What is in a group ends at the group's edges only if the group's own parent clips its children.
      boolean cut = !(group.getParent() instanceof ViewGroup) || ((ViewGroup) group.getParent()).getClipChildren();
      if (cut && !area.intersect(0, 0, group.getWidth(), group.getHeight())) return false;
      child = group;
    }
    area.roundOut(part);
    return !part.isEmpty();
  }

  private static void put(Set<Rect> areas, Rect area, int down) {
    if (area.isEmpty()) return;
    area.offset(0, down);
    areas.add(area);
  }
}
