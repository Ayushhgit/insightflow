package dev.insightflow;

import android.app.Activity;
import android.graphics.Rect;
import android.view.View;
import androidx.fragment.app.DialogFragment;
import androidx.fragment.app.Fragment;
import androidx.fragment.app.FragmentActivity;
import androidx.fragment.app.FragmentManager;
import java.util.List;

/** In many apps one activity shows one fragment after the other, and those are what people would call its screens. */
final class FragmentScreens extends FragmentManager.FragmentLifecycleCallbacks {
  /** Share of the window a fragment has to fill to be the screen and not just a part of it. */
  private static final float MIN_SHARE = 0.5f;

  private final Runnable changed;

  private FragmentScreens(Runnable changed) {
    this.changed = changed;
  }

  /** Throws NoClassDefFoundError in an app without androidx.fragment. */
  static boolean isSupported() {
    return FragmentActivity.class.getName().length() > 0;
  }

  static void watch(Activity activity, Runnable changed) {
    if (!(activity instanceof FragmentActivity)) return;
    ((FragmentActivity) activity).getSupportFragmentManager()
        .registerFragmentLifecycleCallbacks(new FragmentScreens(changed), true);
  }

  @Override
  public void onFragmentResumed(FragmentManager manager, Fragment fragment) {
    changed.run();
  }

  @Override
  public void onFragmentPaused(FragmentManager manager, Fragment fragment) {
    changed.run();
  }

  static String screenIn(Activity activity, boolean resumed) {
    if (!(activity instanceof FragmentActivity)) return null;
    View window = activity.getWindow().getDecorView();
    float size = (float) window.getWidth() * window.getHeight() * MIN_SHARE;
    Fragment screen = innermost(((FragmentActivity) activity).getSupportFragmentManager(), size, resumed);
    return screen == null ? null : ScreenNames.of(screen.getClass(), "Fragment");
  }

  /** The topmost fragment that fills most of the window, or the one inside it that does. */
  private static Fragment innermost(FragmentManager manager, float size, boolean resumed) {
    List<Fragment> fragments = manager.getFragments();
    for (int i = fragments.size() - 1; i >= 0; i--) {
      Fragment fragment = fragments.get(i);
      if (!shows(fragment, size, resumed)) continue;
      Fragment inside = innermost(fragment.getChildFragmentManager(), size, resumed);
      if (inside != null) return inside;
      // AndroidX's own fragments, such as NavHostFragment, only hold others.
      if (!fragment.getClass().getName().startsWith("androidx.")) return fragment;
    }
    return null;
  }

  @SuppressWarnings("deprecation") // getUserVisibleHint is how the old ViewPager marks the page that is showing
  private static boolean shows(Fragment fragment, float size, boolean resumed) {
    if (fragment == null || fragment.isHidden() || !fragment.getUserVisibleHint()) return false;
    if (fragment instanceof DialogFragment && ((DialogFragment) fragment).getShowsDialog()) return false;
    View view = fragment.getView();
    if (view == null || !view.isShown()) return false;
    if (resumed) return fragment.isResumed() && (float) view.getWidth() * view.getHeight() >= size;
    // Behind another activity no fragment is resumed, not even the one that people see.
    Rect visible = new Rect();
    return view.getGlobalVisibleRect(visible) && (float) visible.width() * visible.height() >= size;
  }
}
