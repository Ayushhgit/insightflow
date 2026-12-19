package dev.insightflow.devicetests

import android.graphics.BitmapFactory
import android.graphics.Color
import android.util.Base64
import java.io.BufferedInputStream
import java.io.DataInputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.nio.ByteBuffer
import java.util.concurrent.CopyOnWriteArrayList
import java.util.zip.GZIPInputStream
import kotlin.concurrent.thread
import kotlin.math.abs
import org.json.JSONArray
import org.json.JSONObject

/** An InsightFlow server inside the test: it says yes to everything and remembers what it was sent. */
class Server {
    private val socket = ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"))
    private val known = mutableSetOf<String>()
    private var page = JSONObject()

    val address = "http://127.0.0.1:${socket.localPort}"
    val events = CopyOnWriteArrayList<JSONObject>()
    val pictures = CopyOnWriteArrayList<Picture>()

    init {
        thread(isDaemon = true) {
            while (true) socket.accept().use { runCatching { answer(it) } }
        }
    }

    private fun answer(client: Socket) {
        val input = DataInputStream(BufferedInputStream(client.getInputStream()))
        var length = 0
        while (true) {
            val line = line(input)
            if (line.isEmpty()) break
            if (line.startsWith("Content-Length:", ignoreCase = true)) length = line.substringAfter(':').trim().toInt()
        }
        read(ByteArray(length).also(input::readFully))
        val reply = """{"ok":1,"config":{}}"""
        val head = "HTTP/1.1 200 OK\r\nContent-Length: ${reply.length}\r\nConnection: close\r\n\r\n"
        client.getOutputStream().write((head + reply).toByteArray())
    }

    private fun line(input: DataInputStream) = buildString {
        while (true) {
            val c = input.read()
            if (c < 0 || c == '\n'.code) break
            if (c != '\r'.code) append(c.toChar())
        }
    }

    /** An upload as docs/app-protocol.md describes it: a line of JSON, then replay frames. */
    private fun read(body: ByteArray) {
        val end = body.indexOf('\n'.code.toByte())
        val sent = JSONObject(String(body, 0, end)).getJSONArray("e")
        for (i in 0 until sent.length()) sent.getJSONObject(i).let { if (known.add(it.getString("u"))) events += it }
        val frames = ByteBuffer.wrap(body, end + 1, body.size - end - 1)
        while (frames.hasRemaining()) {
            frames.getInt() // the frame's number
            val frame = ByteArray(frames.getInt()).also { frames.get(it) }
            val replay = JSONArray(GZIPInputStream(frame.inputStream()).bufferedReader().readText())
            for (i in 0 until replay.length()) replayed(replay.getJSONObject(i))
        }
    }

    private fun replayed(event: JSONObject) {
        val data = event.getJSONObject("data")
        if (event.getInt("type") == 1) page = data
        val image = image(data) ?: return
        pictures += Picture(
            page.getString("href"), event.getLong("timestamp"), page.getInt("width"), page.getInt("height"),
            webp = Base64.decode(image.substringAfter(','), Base64.DEFAULT),
        )
    }

    private fun image(json: Any?): String? = when (json) {
        is JSONObject -> json.keys().asSequence().firstNotNullOfOrNull { image(json.get(it)) }
        is JSONArray -> (0 until json.length()).firstNotNullOfOrNull { image(json.get(it)) }
        is String -> json.takeIf { it.startsWith("data:image/") }
        else -> null
    }
}

/** A picture of the app as the server got it. */
class Picture(val url: String, val time: Long, val width: Int, val height: Int, val webp: ByteArray) {
    private val pixels by lazy {
        val bitmap = BitmapFactory.decodeByteArray(webp, 0, webp.size)
        IntArray(bitmap.width * bitmap.height).also { bitmap.getPixels(it, 0, bitmap.width, 0, 0, bitmap.width, bitmap.height) }
    }

    /** How much of the picture has about this colour, 0 to 1. Compression changes colours a little. */
    fun share(colour: Int) = pixels.count { near(it, colour) } / pixels.size.toFloat()

    private fun near(a: Int, b: Int) =
        near(Color.red(a), Color.red(b), 70) && near(Color.green(a), Color.green(b), 70) && near(Color.blue(a), Color.blue(b), 70)

    private fun near(a: Int, b: Int, by: Int) = abs(a - b) < by
}
