package dev.insightflow;

import android.opengl.EGL14;
import android.opengl.EGLConfig;
import android.opengl.EGLContext;
import android.opengl.EGLDisplay;
import android.opengl.EGLSurface;
import android.opengl.GLES20;
import org.json.JSONObject;

/** Asks the graphics chip for its name. Only OpenGL knows, so this opens a tiny drawing surface and closes it again. */
final class Gpu {
  private Gpu() {}

  /** Null when there is no answer. Takes some milliseconds; not for the main thread. */
  static JSONObject read() {
    // The app draws with the same display, so it is never shut down here.
    EGLDisplay display = EGL14.eglGetDisplay(EGL14.EGL_DEFAULT_DISPLAY);
    int[] version = new int[2];
    if (display == EGL14.EGL_NO_DISPLAY || !EGL14.eglInitialize(display, version, 0, version, 1)) return null;
    EGLConfig[] config = new EGLConfig[1];
    int[] found = new int[1];
    int[] wanted = {EGL14.EGL_RENDERABLE_TYPE, EGL14.EGL_OPENGL_ES2_BIT, EGL14.EGL_SURFACE_TYPE, EGL14.EGL_PBUFFER_BIT, EGL14.EGL_NONE};
    if (!EGL14.eglChooseConfig(display, wanted, 0, config, 0, 1, found, 0) || found[0] == 0) return null;

    EGLContext context = EGL14.eglCreateContext(display, config[0], EGL14.EGL_NO_CONTEXT,
        new int[] {EGL14.EGL_CONTEXT_CLIENT_VERSION, 2, EGL14.EGL_NONE}, 0);
    EGLSurface surface = EGL14.eglCreatePbufferSurface(display, config[0],
        new int[] {EGL14.EGL_WIDTH, 1, EGL14.EGL_HEIGHT, 1, EGL14.EGL_NONE}, 0);
    try {
      if (!EGL14.eglMakeCurrent(display, surface, surface, context)) return null;
      return Json.of("gpu", GLES20.glGetString(GLES20.GL_RENDERER), "gv", GLES20.glGetString(GLES20.GL_VENDOR));
    } finally {
      EGL14.eglMakeCurrent(display, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_CONTEXT);
      EGL14.eglDestroySurface(display, surface);
      EGL14.eglDestroyContext(display, context);
      EGL14.eglReleaseThread();
    }
  }
}
