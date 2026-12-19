package dev.insightflow.devicetests

import android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_HOME
import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.graphics.Rect
import android.os.Build
import android.os.SystemClock
import android.view.InputDevice
import android.view.MotionEvent
import android.view.accessibility.AccessibilityNodeInfo
import androidx.test.platform.app.InstrumentationRegistry

/** What a person does with a phone: open something, look for it on the screen, touch it. */
object Phone {
    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val automation = instrumentation.uiAutomation
    private val opened = mutableListOf<Stage>()
    val app: Context = instrumentation.targetContext

    inline fun <reified T : Stage> open(noinline setUp: (Stage) -> Unit) = open(T::class.java, setUp)

    fun open(type: Class<out Stage>, setUp: (Stage) -> Unit): Stage {
        Stage.setUp = setUp
        val intent = Intent(app, type).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        return (instrumentation.startActivitySync(intent) as Stage).also { opened += it }
    }

    /** Closes what was opened. */
    fun close() {
        onMain { opened.forEach { it.finish() } }
        val last = opened.lastOrNull()
        opened.clear()
        if (last != null) waitFor("the app to be closed") { true.takeIf { last.isDestroyed } }
    }

    fun onMain(job: () -> Unit) = instrumentation.runOnMainSync(job)

    fun home() = automation.performGlobalAction(GLOBAL_ACTION_HOME)

    /** One of the app's processes, while it is there. */
    fun process(name: String) = (app.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager)
        .runningAppProcesses?.firstOrNull { it.processName.endsWith(name) }

    /**
     * Android says when an app has crashed, in a dialog that stays in front of everything else. Before Android 7 it always
     * does, and keeps the process until somebody answers.
     */
    fun closeErrors() {
        val until = SystemClock.uptimeMillis() + if (Build.VERSION.SDK_INT < 24) 15_000 else 3000
        var answered = false
        while (SystemClock.uptimeMillis() < until) {
            val front = automation.rootInActiveWindow?.takeIf { "${it.packageName}" == "android" }
            val button = search(front, Regex("(?i)ok|close|close app"))
            if (button == null && answered) return
            // A dialog that is still moving into place doesn't feel a tap, so this asks again whether it has gone.
            if (button != null) {
                tap(button)
                answered = true
            }
            SystemClock.sleep(500)
        }
    }

    /** Taps this text until it has gone, for the same reason. */
    fun dismiss(text: Regex) {
        tap(text)
        waitFor("\"$text\" to go away") {
            SystemClock.sleep(500)
            val still = search(automation.rootInActiveWindow, text)
            if (still != null) tap(still)
            true.takeIf { still == null }
        }
    }

    /** Taps the middle of what shows this text. */
    fun tap(text: String) = tap(Regex(Regex.escape(text), RegexOption.IGNORE_CASE))

    fun tap(text: Regex) = tap(waitFor("\"$text\" on the screen") { search(automation.rootInActiveWindow, text) })

    private fun tap(area: Rect) = drag(area.exactCenterX(), area.exactCenterY(), area.exactCenterY(), 60)

    private fun search(node: AccessibilityNodeInfo?, text: Regex): Rect? {
        if (node == null) return null
        if (node.isVisibleToUser && (text.matches("${node.text}") || text.matches("${node.contentDescription}"))) {
            return Rect().also(node::getBoundsInScreen)
        }
        return (0 until node.childCount).firstNotNullOfOrNull { search(node.getChild(it), text) }
    }

    /** Throws the content of the screen up or down. */
    fun fling(up: Boolean) {
        val screen = app.resources.displayMetrics
        val low = screen.heightPixels * 0.75f
        val high = screen.heightPixels * 0.3f
        drag(screen.widthPixels / 2f, if (up) low else high, if (up) high else low, 120)
    }

    private fun drag(x: Float, fromY: Float, toY: Float, ms: Long) {
        val down = SystemClock.uptimeMillis()
        send(down, MotionEvent.ACTION_DOWN, x, fromY)
        while (true) {
            SystemClock.sleep(10)
            val share = (SystemClock.uptimeMillis() - down) / ms.toFloat()
            if (share >= 1) break
            send(down, MotionEvent.ACTION_MOVE, x, fromY + (toY - fromY) * share)
        }
        send(down, MotionEvent.ACTION_UP, x, toY)
    }

    private fun send(down: Long, action: Int, x: Float, y: Float) {
        val event = MotionEvent.obtain(down, SystemClock.uptimeMillis(), action, x, y, 0)
        event.source = InputDevice.SOURCE_TOUCHSCREEN
        automation.injectInputEvent(event, true)
        event.recycle()
    }
}

/** Asks again and again until there is an answer. */
fun <T : Any> waitFor(what: String, ask: () -> T?): T {
    val until = SystemClock.uptimeMillis() + 20_000
    while (true) {
        ask()?.let { return it }
        if (SystemClock.uptimeMillis() > until) throw AssertionError("Waited in vain for $what")
        SystemClock.sleep(250)
    }
}
