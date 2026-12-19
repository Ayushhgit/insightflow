package dev.insightflow;

import android.view.ActionMode;
import android.view.KeyEvent;
import android.view.KeyboardShortcutGroup;
import android.view.Menu;
import android.view.MenuItem;
import android.view.MotionEvent;
import android.view.SearchEvent;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.view.accessibility.AccessibilityEvent;
import androidx.annotation.RequiresApi;
import java.util.List;

/** Sees the touches of a window before the app does, and passes everything on unchanged. */
final class TouchCallback implements Window.Callback {
  private final Window.Callback app;
  private final Window window;
  private final Touches touches;

  private TouchCallback(Window.Callback app, Window window, Touches touches) {
    this.app = app;
    this.window = window;
    this.touches = touches;
  }

  /** Puts one in front of the callback that is there. Returns false when that is one of these already, or there is none. */
  static boolean install(Window window, Touches touches) {
    Window.Callback app = window.getCallback();
    if (app == null || app instanceof TouchCallback) return false;
    window.setCallback(new TouchCallback(app, window, touches));
    return true;
  }

  @Override
  public boolean dispatchTouchEvent(MotionEvent event) {
    touches.onTouch(window.peekDecorView(), event);
    return app.dispatchTouchEvent(event);
  }

  @Override
  public boolean dispatchKeyEvent(KeyEvent event) {
    return app.dispatchKeyEvent(event);
  }

  @Override
  public boolean dispatchKeyShortcutEvent(KeyEvent event) {
    return app.dispatchKeyShortcutEvent(event);
  }

  @Override
  public boolean dispatchTrackballEvent(MotionEvent event) {
    return app.dispatchTrackballEvent(event);
  }

  @Override
  public boolean dispatchGenericMotionEvent(MotionEvent event) {
    return app.dispatchGenericMotionEvent(event);
  }

  @Override
  public boolean dispatchPopulateAccessibilityEvent(AccessibilityEvent event) {
    return app.dispatchPopulateAccessibilityEvent(event);
  }

  @Override
  public View onCreatePanelView(int featureId) {
    return app.onCreatePanelView(featureId);
  }

  @Override
  public boolean onCreatePanelMenu(int featureId, Menu menu) {
    return app.onCreatePanelMenu(featureId, menu);
  }

  @Override
  public boolean onPreparePanel(int featureId, View view, Menu menu) {
    return app.onPreparePanel(featureId, view, menu);
  }

  @Override
  public boolean onMenuOpened(int featureId, Menu menu) {
    return app.onMenuOpened(featureId, menu);
  }

  @Override
  public boolean onMenuItemSelected(int featureId, MenuItem item) {
    return app.onMenuItemSelected(featureId, item);
  }

  @Override
  public void onWindowAttributesChanged(WindowManager.LayoutParams attrs) {
    app.onWindowAttributesChanged(attrs);
  }

  @Override
  public void onContentChanged() {
    app.onContentChanged();
  }

  @Override
  public void onWindowFocusChanged(boolean hasFocus) {
    app.onWindowFocusChanged(hasFocus);
  }

  @Override
  public void onAttachedToWindow() {
    app.onAttachedToWindow();
  }

  @Override
  public void onDetachedFromWindow() {
    app.onDetachedFromWindow();
  }

  @Override
  public void onPanelClosed(int featureId, Menu menu) {
    app.onPanelClosed(featureId, menu);
  }

  @Override
  public boolean onSearchRequested() {
    return app.onSearchRequested();
  }

  @Override
  @RequiresApi(23)
  public boolean onSearchRequested(SearchEvent event) {
    return app.onSearchRequested(event);
  }

  @Override
  public ActionMode onWindowStartingActionMode(ActionMode.Callback callback) {
    return app.onWindowStartingActionMode(callback);
  }

  @Override
  @RequiresApi(23)
  public ActionMode onWindowStartingActionMode(ActionMode.Callback callback, int type) {
    return app.onWindowStartingActionMode(callback, type);
  }

  @Override
  public void onActionModeStarted(ActionMode mode) {
    app.onActionModeStarted(mode);
  }

  @Override
  public void onActionModeFinished(ActionMode mode) {
    app.onActionModeFinished(mode);
  }

  @Override
  @RequiresApi(24)
  public void onProvideKeyboardShortcuts(List<KeyboardShortcutGroup> data, Menu menu, int deviceId) {
    app.onProvideKeyboardShortcuts(data, menu, deviceId);
  }

  @Override
  @RequiresApi(26)
  public void onPointerCaptureChanged(boolean hasCapture) {
    app.onPointerCaptureChanged(hasCapture);
  }
}
