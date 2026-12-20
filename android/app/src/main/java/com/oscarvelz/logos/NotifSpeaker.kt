package com.oscarvelz.logos

import android.content.Context
import android.os.Bundle
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import org.json.JSONArray
import java.util.Locale

/**
 * The ear's own voice (1.4.294) — the interlude speaker.
 *
 * When a device-voice reading is sounding (a NativeSpeaker session)
 * and a chosen notification arrives, the page cannot pause that
 * session gently: its own pause door on the page's side is a full
 * stop of the shell voice (1.4.124). The interlude therefore lives
 * here, in the shell, beside the session it interrupts: this
 * speaker pauses the native session through its own public pause,
 * speaks the announcement and the message on its own engine, and
 * resumes the session where it stood — the pause-and-resume the
 * design promised, at the session's own sentence grain. When no
 * native session is playing the page prefers its neural voice and
 * never calls here; this door exists for the interruption, and it
 * speaks one interlude at a time (a second call while one sounds
 * is refused, never queued over it).
 */
object NotifSpeaker {

    @Volatile var speaking = false
        private set

    private var tts: TextToSpeech? = null
    private var ready = false
    private var failed = false
    private var parts: List<Pair<String, String>> = emptyList()
    private var idx = 0
    private var gen = 0
    private var pausedNative = false
    private var appCtx: Context? = null

    /** Speak one interlude: a JSON array of {text, lang} parts, in
     *  order. Refused while another interlude sounds. */
    fun say(c: Context, json: String) {
        if (speaking) return
        val parsed = mutableListOf<Pair<String, String>>()
        runCatching {
            val arr = JSONArray(json)
            for (i in 0 until arr.length()) {
                val o = arr.getJSONObject(i)
                val text = o.optString("text").trim()
                if (text.isNotEmpty()) parsed.add(text to o.optString("lang", "en"))
            }
        }
        if (parsed.isEmpty()) return
        appCtx = c.applicationContext
        parts = parsed
        idx = 0
        gen++
        speaking = true
        if (NativeSpeaker.active && NativeSpeaker.playing) {
            NativeSpeaker.pause()
            pausedNative = true
        }
        ensure { ok -> if (ok) speakCurrent() else finish() }
    }

    fun state(): String = if (speaking) "speaking" else "idle"

    private fun ensure(done: (Boolean) -> Unit) {
        if (ready) { done(true); return }
        if (failed) { done(false); return }
        val ctx = appCtx ?: run { done(false); return }
        val myGen = gen
        tts = TextToSpeech(ctx) { status ->
            if (myGen != gen) return@TextToSpeech
            if (status == TextToSpeech.SUCCESS) {
                ready = true
                tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                    override fun onStart(id: String?) {}
                    override fun onDone(id: String?) { step(id) }
                    @Deprecated("Deprecated in Java")
                    override fun onError(id: String?) { step(id) }
                    override fun onError(id: String?, code: Int) { step(id) }
                })
                done(true)
            } else {
                failed = true
                done(false)
            }
        }
    }

    private fun speakCurrent() {
        val engine = tts ?: run { finish(); return }
        if (idx >= parts.size) { finish(); return }
        val (text, lang) = parts[idx]
        val said = runCatching {
            engine.language = if (lang == "es") Locale("es") else Locale.US
            engine.speak(text, TextToSpeech.QUEUE_FLUSH, Bundle(), "logos-notif-$gen-$idx")
        }.getOrDefault(TextToSpeech.ERROR)
        if (said == TextToSpeech.ERROR) step(null)
    }

    private fun step(id: String?) {
        if (!speaking) return
        if (id != null && id != "logos-notif-$gen-$idx") return
        idx++
        speakCurrent()
    }

    private fun finish() {
        speaking = false
        parts = emptyList()
        idx = 0
        if (pausedNative) {
            pausedNative = false
            if (NativeSpeaker.active) NativeSpeaker.resume()
        }
    }
}
