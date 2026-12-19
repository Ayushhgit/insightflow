package dev.insightflow.devicetests

import android.Manifest
import android.app.AlertDialog
import android.content.Context
import android.content.Intent
import android.content.pm.ActivityInfo
import android.graphics.Color
import android.graphics.SurfaceTexture
import android.net.Uri
import android.os.Build
import android.os.Process
import android.os.SystemClock
import android.text.InputType
import android.view.Gravity
import android.view.SurfaceHolder
import android.view.SurfaceView
import android.view.TextureView
import android.view.View
import android.view.ViewGroup
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.Window
import android.view.WindowManager
import android.view.inputmethod.InputMethodManager
import android.webkit.WebView
import android.widget.ArrayAdapter
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ListView
import android.widget.PopupWindow
import android.widget.Space
import android.widget.TextView
import androidx.activity.compose.setContent
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.fragment.app.Fragment
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.dialog
import androidx.navigation.compose.rememberNavController
import androidx.test.ext.junit.runners.AndroidJUnit4
import dev.insightflow.InsightFlow
import dev.insightflow.InsightFlowOptions
import java.io.File
import java.lang.ref.WeakReference
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.BeforeClass
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TestName
import org.junit.runner.RunWith
import androidx.compose.ui.graphics.Color as ComposeColor

private val PLAIN = Color.rgb(0, 160, 80)
private const val SECRET = Color.MAGENTA
private const val CARD = "4111 1111 1111 1111"

/** Everything secret on these screens is magenta. Whatever a test does, no picture may ever show any of it. */
@RunWith(AndroidJUnit4::class)
class DeviceTest {
    @get:Rule
    val test = TestName()
    private val began = System.currentTimeMillis()

    companion object {
        private val server = Server()

        @BeforeClass
        @JvmStatic
        fun start() = repeat(2) { // the second time must not change anything
            InsightFlow.start(Phone.app, "if_devicetests", server.address, InsightFlowOptions().debug(true))
        }
    }

    @After
    fun nothingSecretShows() {
        InsightFlow.flush()
        SystemClock.sleep(1000)
        Phone.close()
        // An emulator without a memory card has no folder that others can read.
        val folder = File(Phone.app.getExternalFilesDir(null) ?: Phone.app.filesDir, "pictures").apply { mkdirs() }
        val pictures = server.pictures.filter { it.time >= began }
        pictures.forEachIndexed { i, it -> File(folder, "${test.methodName}-$i.webp").writeBytes(it.webp) }
        pictures.forEachIndexed { i, it -> assertEquals("Secret part of picture $i, ${it.url}", 0f, it.share(SECRET), 0f) }
    }

    // ------------------------------------------------------------------ what arrived

    private fun events(name: String) = server.events.filter { it.getString("n") == name && it.getLong("t") >= began }

    private fun screens() = events("\$pageview").map { Uri.decode(it.getString("url")).substringAfter(Phone.app.packageName) }

    private fun awaitScreen(name: String) = waitFor("the screen $name") {
        InsightFlow.flush()
        screens().lastOrNull().takeIf { it == name }
    }

    private fun pictures(screen: String) = server.pictures.filter { it.time >= began && it.url.endsWith(screen) }

    /** Waits for a picture of this screen that shows what is not secret. */
    private fun awaitPicture(screen: String) = waitFor("a picture of $screen") {
        InsightFlow.flush()
        pictures(screen).lastOrNull { it.share(PLAIN) > 0.01f }
    }

    /** What was reported about the tap on this text. */
    private fun tap(text: String): JSONObject {
        val before = events("\$click").size
        Phone.tap(text)
        return waitFor("the tap on $text") {
            InsightFlow.flush()
            events("\$click").drop(before).lastOrNull()
        }.getJSONObject("pr")
    }

    // ------------------------------------------------------------------ views

    private fun label(context: Context, text: String, colour: Int) = TextView(context).apply {
        this.text = text
        setPadding(40, 40, 40, 40)
        setBackgroundColor(colour)
    }

    private fun field(context: Context, typed: String) = EditText(context).apply {
        setText(typed)
        setBackgroundColor(SECRET)
    }

    private fun column(context: Context, vararg views: View) = LinearLayout(context).apply {
        orientation = LinearLayout.VERTICAL
        fitsSystemWindows = true
        setBackgroundColor(Color.WHITE)
        for (view in views) addView(view)
    }

    @Test
    fun whatIsTypedOrMarkedIsCovered() {
        Phone.open<FormActivity> { stage ->
            stage.setContentView(
                column(
                    stage,
                    label(stage, "Nothing to hide", PLAIN),
                    field(stage, CARD),
                    field(stage, "hunter2").apply {
                        inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
                    },
                    label(stage, "Marked in a layout", SECRET).apply { tag = "if-mask" },
                    label(stage, "Marked in code", SECRET).also(InsightFlow::mask),
                    label(stage, "Blocked", SECRET).also(InsightFlow::block),
                    FrameLayout(stage).apply {
                        clipChildren = false
                        addView(withBadge(stage), FrameLayout.LayoutParams(300, 200, Gravity.BOTTOM).apply { topMargin = 100 })
                    },
                ),
            )
        }
        awaitPicture("/Form")
        assertEquals("Nothing to hide", tap("Nothing to hide").getString("text"))
        assertFalse("labels of marked views stay on the device", tap("Marked in code").has("text"))
        assertFalse("labels of blocked views stay on the device", tap("Blocked").has("text"))
    }

    /** A marked view with something in it that sticks out at the top. */
    private fun withBadge(context: Context) = FrameLayout(context).apply {
        tag = "if-mask"
        clipChildren = false
        setBackgroundColor(SECRET)
        addView(View(context).apply { setBackgroundColor(SECRET) }, FrameLayout.LayoutParams(80, 80).apply { topMargin = -60 })
    }

    @Test
    fun webPagesAndVideosAreCovered() {
        Phone.open<FormActivity> { stage ->
            val page = WebView(stage).apply { loadData("<body bgcolor='magenta'>Account</body>", "text/html", null) }
            val texture = TextureView(stage).apply { surfaceTextureListener = MagentaTexture(this) }
            val surface = SurfaceView(stage).apply { holder.addCallback(MagentaSurface) }
            for (view in listOf(page, texture, surface)) view.layoutParams = LinearLayout.LayoutParams(MATCH_PARENT, 300)
            stage.setContentView(column(stage, label(stage, "Nothing to hide", PLAIN), page, texture, surface))
        }
        awaitPicture("/Form")
        SystemClock.sleep(2000) // until the page has loaded
        tap("Nothing to hide")
        SystemClock.sleep(1500)
    }

    private class MagentaTexture(private val view: TextureView) : TextureView.SurfaceTextureListener {
        override fun onSurfaceTextureAvailable(surface: SurfaceTexture, width: Int, height: Int) {
            view.lockCanvas()?.let {
                it.drawColor(SECRET)
                view.unlockCanvasAndPost(it)
            }
        }

        override fun onSurfaceTextureSizeChanged(surface: SurfaceTexture, width: Int, height: Int) = Unit
        override fun onSurfaceTextureDestroyed(surface: SurfaceTexture) = true
        override fun onSurfaceTextureUpdated(surface: SurfaceTexture) = Unit
    }

    private object MagentaSurface : SurfaceHolder.Callback {
        override fun surfaceCreated(holder: SurfaceHolder) {
            holder.lockCanvas()?.let {
                it.drawColor(SECRET)
                holder.unlockCanvasAndPost(it)
            }
        }

        override fun surfaceChanged(holder: SurfaceHolder, format: Int, width: Int, height: Int) = Unit
        override fun surfaceDestroyed(holder: SurfaceHolder) = Unit
    }

    @Test
    fun aFieldStaysCoveredWhenTheKeyboardMovesTheWindow() {
        lateinit var field: EditText
        val stage = Phone.open<PannedActivity> { stage ->
            field = field(stage, CARD)
            val space = Space(stage).apply { layoutParams = LinearLayout.LayoutParams(MATCH_PARENT, 0, 1f) }
            stage.setContentView(column(stage, label(stage, "Nothing to hide", PLAIN), space, field))
        }
        awaitPicture("/Panned")
        val before = pictures("/Panned").size
        var moved = 0
        repeat(2) {
            Phone.tap(CARD)
            SystemClock.sleep(3000)
            val at = IntArray(2)
            Phone.onMain { stage.window.decorView.getLocationInWindow(at) }
            moved = minOf(moved, at[1])
            Phone.onMain {
                val keyboard = stage.getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager
                keyboard.hideSoftInputFromWindow(field.windowToken, 0)
            }
            SystemClock.sleep(2000)
        }
        assertTrue("the keyboard should have moved the window", moved < 0)
        waitFor("pictures with and without the keyboard") {
            InsightFlow.flush()
            true.takeIf { pictures("/Panned").size > before + 1 }
        }
    }

    @Test
    fun rowsStayCoveredWhileTheyMove() {
        Phone.open<RowsActivity> { stage ->
            stage.setContentView(
                ListView(stage).apply {
                    adapter = object : ArrayAdapter<Int>(stage, 0, List(300) { it }) {
                        override fun getView(position: Int, old: View?, parent: ViewGroup) =
                            if (position % 2 == 0) label(stage, "Row $position", PLAIN)
                            else label(stage, "Secret $position", SECRET).apply { tag = "if-mask" }
                    }
                },
            )
        }
        scrollAbout("/Rows")
    }

    /** Keeps the rows moving for a while, at the end also beyond the beginning of the list. */
    private fun scrollAbout(screen: String) {
        awaitPicture(screen)
        val before = pictures(screen).size
        repeat(6) {
            Phone.fling(up = true)
            SystemClock.sleep(500)
        }
        repeat(12) {
            Phone.fling(up = false)
            SystemClock.sleep(500)
        }
        // Before Android 8, pictures of something that moves would cost too much.
        val expected = if (Build.VERSION.SDK_INT >= 26) 3 else 1
        waitFor("pictures of moving rows") {
            InsightFlow.flush()
            true.takeIf { pictures(screen).size >= before + expected }
        }
    }

    @Test
    fun dialogsAreSeenAndHeard() {
        val stage = Phone.open<DialogsActivity> { it.setContentView(label(it, "Behind", Color.BLUE)) }
        awaitScreen("/Dialogs")
        Phone.onMain {
            AlertDialog.Builder(stage)
                .setView(column(stage, label(stage, "Really?", PLAIN), field(stage, CARD)))
                .setPositiveButton("Delete", null)
                .show()
        }
        awaitPicture("/Dialogs")
        assertEquals("Delete", tap("Delete").getString("text"))
        assertEquals(listOf("/Dialogs"), screens())
    }

    @Test
    fun tapsAreHeardOnceWhateverTheAppDoesToItsWindow() {
        val stage = Phone.open<FormActivity> { stage ->
            stage.setContentView(column(stage, label(stage, "First", PLAIN), label(stage, "Second", PLAIN)))
        }
        awaitPicture("/Form")
        // Around ours: then every touch comes by twice.
        Phone.onMain { stage.window.callback = object : Window.Callback by stage.window.callback {} }
        Phone.onMain { stage.window.decorView.invalidate() }
        tap("First")
        // Instead of ours, as older versions of AppCompat do.
        Phone.onMain { stage.window.callback = stage }
        Phone.onMain { stage.window.decorView.invalidate() }
        tap("Second")
        assertEquals(listOf("First", "Second"), events("\$click").map { it.getJSONObject("pr").getString("text") })
    }

    @Test
    fun popupsAreSeen() {
        val stage = Phone.open<DialogsActivity> { it.setContentView(label(it, "Behind", Color.BLUE)) }
        awaitScreen("/Dialogs")
        Phone.onMain {
            val content = column(stage, label(stage, "Copy", PLAIN), label(stage, "Secret", SECRET).apply { tag = "if-mask" })
            PopupWindow(content, 600, WRAP_CONTENT).showAtLocation(stage.window.decorView, Gravity.CENTER, 0, 0)
        }
        awaitPicture("/Dialogs")
    }

    @Test
    fun secureWindowsAreNotCaptured() {
        Phone.open<SecureActivity> { stage ->
            stage.window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
            stage.setContentView(label(stage, "Account", SECRET))
        }
        awaitScreen("/Secure")
        tap("Account")
        SystemClock.sleep(1500)
    }

    // ------------------------------------------------------------------ Compose

    private val plain = ComposeColor(PLAIN)
    private val secret = ComposeColor(SECRET)

    @Test
    fun composeIsReadAndCovered() {
        Phone.open<ComposeActivity> { stage ->
            stage.setContent {
                Column(Modifier.fillMaxSize().background(ComposeColor.White).safeDrawingPadding()) {
                    BasicText("Buy", Modifier.testTag("buy").fillMaxWidth().background(plain).clickable {}.padding(20.dp))
                    BasicText("More", Modifier.clickable {}.padding(20.dp))
                    BasicTextField(CARD, {}, decorationBox = { Box(Modifier.background(secret)) { it() } })
                    BasicText("Balance", Modifier.testTag("if-mask-balance").background(secret).padding(20.dp))
                    // What can be tapped is smaller than what is marked.
                    BasicText("Account", Modifier.testTag("if-mask").background(secret).padding(20.dp).clickable {})
                    BasicText("Cleared", Modifier.testTag("if-mask").clearAndSetSemantics {}.background(secret).padding(20.dp))
                    Box(Modifier.testTag("if-block")) {
                        BasicText("Sticks out", Modifier.offset(y = 30.dp).background(secret))
                    }
                    Canvas(Modifier.padding(top = 40.dp).testTag("if-mask").fillMaxWidth().height(60.dp)) { drawRect(secret) }
                    AndroidView({ field(it, CARD) })
                }
            }
        }
        awaitPicture("/Compose")
        val buy = tap("Buy")
        assertEquals("Buy", buy.getString("text"))
        assertEquals("#buy", buy.getString("selector"))
        assertEquals("Text \"More\"", tap("More").getString("selector"))
        assertFalse("labels of marked nodes stay on the device", tap("Account").has("text"))
    }

    /** While somebody types, the view that Compose draws in calls itself a text editor. Only the field is one. */
    @Test
    fun typingInComposeCoversTheFieldOnly() {
        Phone.open<ComposeActivity> { stage ->
            stage.setContent {
                val typing = remember { mutableStateOf(false) }
                Column(Modifier.fillMaxSize().background(ComposeColor.White).safeDrawingPadding()) {
                    BasicText("Total", Modifier.fillMaxWidth().background(plain).padding(if (typing.value) 60.dp else 20.dp))
                    BasicTextField(
                        CARD,
                        {},
                        Modifier.onFocusChanged { typing.value = it.isFocused },
                        decorationBox = { Box(Modifier.background(secret).padding(20.dp)) { it() } },
                    )
                }
            }
        }
        awaitPicture("/Compose")
        Phone.tap(CARD)
        // The label has grown, so there is a new picture, and it has to show the label.
        waitFor("a picture that shows more than the field, which now has the cursor") {
            InsightFlow.flush()
            pictures("/Compose").lastOrNull { it.share(PLAIN) > 0.1f }
        }
    }

    @Test
    fun composeRowsStayCoveredWhileTheyMove() {
        Phone.open<ComposeActivity> { stage ->
            stage.setContent {
                LazyColumn(Modifier.fillMaxSize().background(ComposeColor.White)) {
                    items(300) {
                        if (it % 2 == 0) BasicText("Row $it", Modifier.fillMaxWidth().background(plain).padding(20.dp))
                        else BasicText("Secret $it", Modifier.testTag("if-mask").fillMaxWidth().background(secret).padding(20.dp))
                    }
                }
            }
        }
        scrollAbout("/Compose")
    }

    // ------------------------------------------------------------------ screens

    @Test
    fun fragmentsAreScreens() {
        val stage = Phone.open<FragmentsActivity> { show(it, ProfileFragment()) }
        awaitScreen("/Profile")
        Phone.onMain { show(stage, SettingsFragment()) }
        awaitScreen("/Settings")
        assertEquals(listOf("/Profile", "/Settings"), screens())
    }

    private fun show(stage: Stage, fragment: Fragment) =
        stage.supportFragmentManager.beginTransaction().replace(android.R.id.content, fragment).commitNow()

    @Test
    fun leavingAndComingBackIsNotANewScreen() {
        Phone.open<FragmentsActivity> { show(it, ProfileFragment()) }
        awaitScreen("/Profile")
        Phone.home()
        waitFor("the app to be left") { events("\$app_background").firstOrNull() }
        val back = Intent(Phone.app, FragmentsActivity::class.java)
        Phone.app.startActivity(back.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP))
        waitFor("the app to be back") {
            InsightFlow.flush()
            events("\$app_open").getOrNull(1)
        }
        SystemClock.sleep(2000)
        InsightFlow.flush()
        assertEquals(listOf("/Profile"), screens())
    }

    @Test
    fun aScreenBehindAPermissionDialogHasItsName() {
        assumeTrue("permissions are granted at installation", Build.VERSION.SDK_INT >= 23)
        Phone.open<FragmentsActivity> { stage ->
            show(stage, ProfileFragment())
            stage.requestPermissions(arrayOf(Manifest.permission.CAMERA), 1)
        }
        awaitScreen("/Profile")
        Phone.dismiss(Regex("(?i)deny|don.t allow"))
        SystemClock.sleep(2000)
        InsightFlow.flush()
        assertEquals(listOf("/Profile"), screens())
    }

    @Test
    fun destinationsAreScreens() {
        Phone.open<NavigationActivity> { stage ->
            stage.setContent {
                val navController = rememberNavController()
                InsightFlow.trackNavigation(navController)
                NavHost(navController, "home", Modifier.safeDrawingPadding()) {
                    composable("home") { BasicText("Open user", Modifier.clickable { navController.navigate("user/7") }) }
                    composable("user/{id}") { BasicText("Open help", Modifier.clickable { navController.navigate("help") }) }
                    dialog("help") { BasicText("Help") }
                }
            }
        }
        awaitScreen("/home")
        tap("Open user")
        awaitScreen("/user/[id]")
        tap("Open help")
        assertEquals("Help", tap("Help").getString("text"))
        assertEquals("a dialog is not a screen", listOf("/home", "/user/[id]"), screens())
    }

    @Test
    fun aNameFromTheAppWins() {
        Phone.open<NamedActivity> { stage ->
            stage.setContentView(label(stage, "Welcome", PLAIN))
            InsightFlow.screen("Onboarding", mapOf("step" to 1))
        }
        awaitScreen("/Onboarding")
        InsightFlow.screen("Onboarding", mapOf("step" to 2))
        waitFor("the second step") {
            InsightFlow.flush()
            events("\$pageview").getOrNull(1)
        }
        assertEquals(listOf("/Onboarding", "/Onboarding"), screens())
    }

    @Test
    fun turningThePhoneIsNotANewScreen() {
        val stage = Phone.open<FormActivity> { it.setContentView(column(it, label(it, "Nothing to hide", PLAIN))) }
        awaitPicture("/Form")
        Phone.onMain { stage.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE }
        waitFor("a picture of the turned screen") {
            InsightFlow.flush()
            pictures("/Form").lastOrNull { it.width > it.height }
        }
        SystemClock.sleep(3000)
        InsightFlow.flush()
        assertEquals(listOf("/Form"), screens())
        assertTrue("the app was in front all the time", events("\$app_background").isEmpty())
    }

    // ------------------------------------------------------------------ crashes at launch

    /** Opens the activity that has a process of its own. The process ends right away if it is to crash. */
    private fun launch(crash: Boolean, ask: Boolean = false) {
        val marker = File(Phone.app.filesDir, "launched").apply { delete() }
        val plan = JSONObject().put("server", server.address).put("crash", crash).put("ask", ask)
        File(Phone.app.filesDir, "launch.json").writeText(plan.toString())
        Phone.app.startActivity(Intent(Phone.app, LaunchActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        waitFor("the other process to begin") { true.takeIf { marker.exists() } }
        if (!crash) return
        waitFor("the other process to crash") { true.takeIf { Phone.process(":launch") == null } }
        Phone.closeErrors()
    }

    private fun storage(process: String) = File(Phone.app.noBackupFilesDir, "insightflow$process")

    @Test
    fun aCrashAtLaunchIsReportedByTheNextLaunch() {
        // The first launch must not know the project's settings yet. This process keeps them too, and may be writing them
        // right now; a launch that found them later would find this process's visitor with them, and begin a new visit.
        InsightFlow.flush()
        SystemClock.sleep(3000)
        File(storage(""), "state").delete()
        storage("-${Phone.app.packageName}-launch").deleteRecursively()
        fun crashes() = server.events.filter { "Broken at launch" in it.toString() }
        launch(crash = true)
        launch(crash = true)
        waitFor("the report of the first crash, although the app crashes every time") { crashes().firstOrNull() }
        launch(crash = false)
        fun visit() = server.events.filter { it.getString("s") == crashes()[0].getString("s") }.sortedBy { it.getLong("t") }
        // The activity closes itself. After that its process has nothing more to say, and must not say it in another test.
        waitFor("the app to be left again") { visit().firstOrNull { it.getString("n") == "\$app_background" } }
        Phone.process(":launch")?.let { Process.killProcess(it.pid) }
        val crash = listOf("\$app_open", "\$exception")
        assertEquals(crash + crash + listOf("\$app_open", "\$pageview"), visit().take(6).map { it.getString("n") })
        for (event in visit().take(5)) {
            val props = event.getJSONObject("pr")
            assertTrue("$event", props.getBoolean(if (event.getString("n") == "\$app_open") "cold" else "fatal"))
        }
    }

    @Test
    fun withoutConsentACrashLeavesNothingOnTheDevice() {
        val folder = storage("-${Phone.app.packageName}-launch")
        folder.deleteRecursively()
        launch(crash = true, ask = true)
        val kept = folder.walk().filter { it.isFile }.toList()
        assertEquals("only the project's settings may be kept", emptyList<String>(), kept.map { it.name } - "state")
        for (file in kept) assertFalse(file.readText(), Regex("\"(visitor|session|user)\"").containsMatchIn(file.readText()))
    }

    // ------------------------------------------------------------------ the rest of the app

    @Test
    fun otherProcessesKeepQuiet() {
        val there = Intent(Phone.app, ElsewhereActivity::class.java).putExtra("server", server.address)
        Phone.app.startActivity(there.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        Phone.tap("Elsewhere")
        SystemClock.sleep(5000)
        assertTrue(server.events.none { "elsewhere" in it.toString().lowercase() })
    }

    @Test
    fun activitiesAreLetGo() {
        val gone = List(5) {
            val stage = Phone.open<FormActivity> { stage -> stage.setContentView(label(stage, "Nothing to hide", PLAIN)) }
            awaitPicture("/Form")
            Phone.close()
            WeakReference(stage)
        }
        Phone.open<RowsActivity> { it.setContentView(label(it, "Something else", PLAIN)) }
        waitFor("the memory of closed activities") { // Android itself may hold on to the last one
            Runtime.getRuntime().gc()
            true.takeIf { gone.count { it.get() != null } <= 1 }
        }
    }
}
