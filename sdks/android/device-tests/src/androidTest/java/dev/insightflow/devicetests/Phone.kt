package dev.insightflow.devicetests

import android.content.Context
import android.content.Intent
import android.graphics.Rect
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

    /** Taps the middle of what shows this text. */
    fun tap(text: String) {
        val area = waitFor("\"$text\" on the screen") { search(automation.rootInActiveWindow, text) }
        drag(area.exactCenterX(), area.exactCenterY(), area.exactCenterY(), 60)
    }

    private fun search(node: AccessibilityNodeInfo?, text: String): Rect? {
        if (node == null) return null
        if (node.isVisibleToUser && (text.equals("${node.text}", true) || text.equals("${node.contentDescription}", true))) {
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
