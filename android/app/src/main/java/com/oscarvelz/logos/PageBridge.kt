package com.oscarvelz.logos

import android.content.ClipboardManager
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.provider.Settings
import android.util.Base64
import android.webkit.JavascriptInterface
import android.widget.Toast
import org.json.JSONArray
import org.json.JSONObject

/**
 * The page's doors into the phone («LogosAndroid» in the page). They
 * used to live inside MainActivity, which tied the page to a window
 * that had to exist; now they hang from the application, like the page
 * itself (PageHost), so every door answers with no window at all.
 */
class PageBridge(private val ctx: Context) {
    private fun nameOf(u: Uri): Pair<String, Long> {
        var name = u.lastPathSegment?.substringAfterLast('/') ?: "book"
        var size = -1L
        runCatching {
            ctx.contentResolver.query(u, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
                if (c.moveToFirst()) { c.getString(0)?.let { name = it }; if (!c.isNull(1)) size = c.getLong(1) }
            }
        }
        return name to size
    }

    @JavascriptInterface fun version(): String = BuildConfig.VERSION_NAME


    /** WebView can't grant clipboard-read, so Paste reads the system clipboard here. */
    @JavascriptInterface fun clipboard(): String = runCatching {
        val cm = ctx.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        val clip = cm.primaryClip ?: return@runCatching ""
        buildString { for (i in 0 until clip.itemCount) { val t = clip.getItemAt(i).coerceToText(ctx)?.toString().orEmpty(); if (t.isNotEmpty()) { if (isNotEmpty()) append('\n'); append(t) } } }
    }.getOrDefault("")

    @JavascriptInterface fun sharedList(): String {
        val a = JSONArray()
        for (u in PageHost.shared) {
            val (name, size) = nameOf(u)
            a.put(JSONObject().put("name", name).put("type", ctx.contentResolver.getType(u) ?: "").put("size", size))
        }
        return a.toString()
    }
    @JavascriptInterface fun sharedChunk(i: Int, offset: Double, length: Int): String {
        val u = PageHost.shared.getOrNull(i) ?: return ""
        return runCatching {
            ctx.contentResolver.openInputStream(u)?.use { inp ->
                var skip = offset.toLong()
                while (skip > 0) { val n = inp.skip(skip); if (n <= 0) break; skip -= n }
                val buf = ByteArray(length)
                var got = 0
                while (got < length) { val n = inp.read(buf, got, length - got); if (n < 0) break; got += n }
                if (got == 0) "" else Base64.encodeToString(buf, 0, got, Base64.NO_WRAP)
            } ?: ""
        }.getOrDefault("")
    }
    @JavascriptInterface fun sharedDone() { PageHost.shared = emptyList() }

    /** Audio and text files the page saves land in Download/Logos. */
    @JavascriptInterface fun saveChunk(name: String, b64: String, first: Boolean): String = runCatching {
        val bytes = Base64.decode(b64, Base64.DEFAULT)
        val safe = name.replace(Regex("[/\\\\:*?\"<>|]"), "-").ifBlank { "logos" }
        var u = PageHost.saving[safe]
        if (first || u == null) {
            val v = ContentValues().apply {
                put(MediaStore.MediaColumns.DISPLAY_NAME, safe)
                put(MediaStore.MediaColumns.RELATIVE_PATH, "Download/Logos/")
                put(MediaStore.MediaColumns.IS_PENDING, 1)
            }
            u = ctx.contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v) ?: throw IllegalStateException("no file")
            PageHost.saving[safe] = u
            ctx.contentResolver.openOutputStream(u, "wt")!!.use { it.write(bytes) }
        } else ctx.contentResolver.openOutputStream(u, "wa")!!.use { it.write(bytes) }
        "ok"
    }.getOrElse { it.message ?: "error" }

    @JavascriptInterface fun saveDone(name: String, mime: String, share: Boolean) {
        val safe = name.replace(Regex("[/\\\\:*?\"<>|]"), "-").ifBlank { "logos" }
        val u = PageHost.saving.remove(safe) ?: return
        runCatching { ctx.contentResolver.update(u, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null) }
        PageHost.onMain {
            if (share) {
                val send = Intent(Intent.ACTION_SEND).setType(mime).putExtra(Intent.EXTRA_STREAM, u).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                PageHost.launch(Intent.createChooser(send, safe))
            } else Toast.makeText(ctx, BubbleService.s("Saved to Download/Logos", "Guardado en Download/Logos"), Toast.LENGTH_SHORT).show()
        }
    }

    /** Playback state for the media notification and lock screen. */
    @JavascriptInterface fun playing(on: Boolean, title: String, text: String) {
        val i = Intent(ctx, PlaybackService::class.java).putExtra("playing", on).putExtra("title", title).putExtra("text", text)
        PageHost.onMain {
            runCatching { ctx.startForegroundService(i) }
        }
    }

    /** Shell 17: the same state with the book's title and the artist line kept apart, so the
     *  media card can head with the book (and wear the bundled artwork) instead of scrolling
     *  the current sentence. Older pages keep using playing() above. */
    @JavascriptInterface fun media(on: Boolean, book: String, artist: String, text: String) {
        val i = Intent(ctx, PlaybackService::class.java).putExtra("playing", on).putExtra("book", book).putExtra("artist", artist).putExtra("text", text)
        PageHost.onMain {
            runCatching { ctx.startForegroundService(i) }
        }
    }

    /** The finished reading's publish (1.4.160): same road as
     *  media(), plus the finished mark, so the service parks a
     *  standing replay card instead of retiring. Older pages never
     *  call this; newer pages fall back to media() without it. */
    @JavascriptInterface fun mediaF(on: Boolean, book: String, artist: String, text: String) {
        val i = Intent(ctx, PlaybackService::class.java).putExtra("playing", on).putExtra("book", book).putExtra("artist", artist).putExtra("text", text).putExtra("finished", true)
        PageHost.onMain {
            runCatching { ctx.startForegroundService(i) }
        }
    }

    /** The session's progress truth (1.4.193): position and
     *  duration in milliseconds on the book's own timeline, the
     *  session's true speed, and the sentence coordinates — the
     *  page measures, this seats them in PlaybackService, whose
     *  session finally publishes a duration, a position and a
     *  speed instead of UNKNOWN at 1f. Older pages never call
     *  this; older shells never hear it (the page calls it
     *  optionally), and either pairing keeps its old face. */
    @JavascriptInterface fun mediaP(json: String) {
        val j = runCatching { JSONObject(json) }.getOrNull() ?: return
        PlaybackService.noteProgress(
            j.optLong("pos", -1),
            j.optLong("dur", 0),
            j.optDouble("spd", 1.0).toFloat(),
            j.optInt("ci", -1),
            j.optInt("ct", 0),
        )
    }

    // ── The floating bubble (shell android-18) ──────────────────────────
    /** The bubble's native truth for the Settings card: permission + service + the last clipboard try. */
    @JavascriptInterface fun bubbleState(): String =
        JSONObject().put("permission", Settings.canDrawOverlays(ctx)).put("running", BubbleService.running)
            .put("last", BubbleService.prefs(ctx).getString("lastTry", "") ?: "").toString()

    /** Paste & play asked by hand and the bubble could not read: the page reads it itself as Logos opens. */
    @JavascriptInterface fun bubbleWantClip(): Boolean {
        val w = BubbleService.wantClip
        BubbleService.wantClip = false
        return w
    }

    /** The double-tap's catch (1.4.315, re-seated on PageBridge
     *  in 1.4.317): the link the eyes took, pulled once by the
     *  page, which converts it in the background and plays it;
     *  and the page's verdict door, so a failed conversion is
     *  spoken where he stands instead of dying in silence. */
    @JavascriptInterface fun bubbleGrab(): String = BubbleService.takeGrab()

    @JavascriptInterface fun bubbleGrabResult(ok: Boolean) {
        BubbleService.grabResult(ctx, ok)
    }

    /** The stage lock, so the page's own automatic reads honour it too. */
    @JavascriptInterface fun bubbleLock(): Boolean = BubbleService.isLocked(ctx)

    /** A transport press that arrived while the page was asleep, pulled once as it wakes. */
    /** The pending command, collected once — and only while it is
     *  still the press he just made (1.4.153: takePendingCmd drops
     *  a stored order older than twenty seconds; M-9: it also
     *  drops one whose session context has moved on — the stamp
     *  is checked at this execution door, not only at queue time).
     *  A drop leaves its receipt on the Settings line, never a
     *  silence (T2-21). */
    @JavascriptInterface fun bubblePendingCmd(): String {
        val cmd = BubbleService.takePendingCmd() ?: ""
        // Every drop since the last collection surfaces together
        // (R3-T2-5): the reasons accumulate shell-side, so a busy
        // stretch's earlier deaths are not overwritten by its
        // last one before this door opens.
        BubbleService.takeDropNote()?.let { note ->
            BubbleService.noteTry(ctx, note)
        }
        return cmd
    }

    /** The context stamp of the command most recently collected
     *  (M-9): the session identity (title + sentence total) the
     *  press was stored against, read-and-cleared. The page
     *  compares it against the session it is about to execute on
     *  — above all a session its recovery just restored — and
     *  drops the command when they differ, rather than firing it
     *  into whatever context the page shows by then. Empty when
     *  the press was stored with no session context. Older pages
     *  never call this; newer pages degrade to the shell-side
     *  check alone when it answers empty. */
    @JavascriptInterface fun bubblePendingCtx(): String {
        val stamp = BubbleService.lastTakenCtx
        BubbleService.lastTakenCtx = ""
        return stamp
    }

    /** The panel's seek bar: the chosen fraction, pulled once by the page. */
    /** The page hands its session to the shell's device voice
     *  (1.4.122): its own speech bridge can run silently inside a
     *  WebView, and a wedged or silent render must end in a voice
     *  that exists. */
    @JavascriptInterface fun bubbleNative(text: String, title: String, idx: Int) {
        BubbleService.handToNative(ctx, text, title, idx)
    }

    /** The page ends a handed-over session (1.4.124): the shell's
     *  voice stops with it. */
    @JavascriptInterface fun bubbleNativeStop() {
        BubbleService.stopNativeFromPage()
    }

    /** The native voice's live position, pulled by the page on
     *  the shell's "nativepos" poke (H-12 / WR-1 — poke+pull,
     *  the same shape as bubbleSeek / bubblePendingCmd):
     *  {"idx":Int,"total":Int,"playing":Boolean,"active":Boolean,
     *  "done":Boolean}, where total is the shell's own sentence
     *  count so the page can map foreign segmentations
     *  proportionally, and done is true only for a reading that
     *  ran past its last sentence. Empty string when no native
     *  session has ever run. Older pages never call this; newer
     *  pages degrade silently on shells that answer nothing. */
    @JavascriptInterface fun bubbleNativePos(): String = NativeSpeaker.snapshotJson()

    /** The panel's seek, pulled once — and only while it is
     *  still the seek he just made (T2-13/T2-19): a fraction
     *  older than twenty seconds, or stamped against a session
     *  that has since moved on, is dropped here, never obeyed
     *  against whatever session the page shows now. A drop
     *  leaves its receipt on the Settings line. A taken seek's
     *  stamp travels in bubbleSeekCtx below. */
    @JavascriptInterface fun bubbleSeek(): String {
        val f = BubbleService.seekFrac
        BubbleService.seekFrac = -1.0
        if (f < 0) return ""
        if (System.currentTimeMillis() - BubbleService.seekFracAt > 20_000) {
            BubbleService.noteTry(ctx, BubbleService.s("a stored seek went stale", "una búsqueda guardada caducó"))
            return ""
        }
        val stamp = BubbleService.seekCtx
        if (stamp.isNotEmpty()) {
            val cur = BubbleService.currentContext()
            if (cur.isNotEmpty() && cur != stamp) {
                BubbleService.noteTry(ctx, BubbleService.s("a stored seek's session had moved on", "la sesión de una búsqueda guardada había cambiado"))
                return ""
            }
        }
        BubbleService.lastTakenSeekCtx = stamp
        BubbleService.seekCtx = ""
        return f.toString()
    }

    /** The context stamp of the seek most recently collected
     *  (T2-19): the session identity (title + sentence total)
     *  the seek was chosen against, read-and-cleared — the
     *  seek twin of bubblePendingCtx. The page compares it
     *  against the session it is about to seek in — above all
     *  a session its recovery just restored — and drops the
     *  seek when they differ. Empty when the seek was chosen
     *  with no session on the panel. */
    @JavascriptInterface fun bubbleSeekCtx(): String {
        val stamp = BubbleService.lastTakenSeekCtx
        BubbleService.lastTakenSeekCtx = ""
        return stamp
    }

    /** The media session's seek target (1.4.193), pulled once —
     *  judged at this door by the same laws as the panel's
     *  fraction: twenty seconds of life, and the session it was
     *  chosen against must still be the session standing. A
     *  drop leaves its receipt on the Settings line. */
    @JavascriptInterface fun bubbleSeekTo(): String {
        val ms = BubbleService.seekToMs
        BubbleService.seekToMs = -1
        if (ms < 0) return ""
        if (System.currentTimeMillis() - BubbleService.seekToAt > 20_000) {
            BubbleService.noteTry(ctx, BubbleService.s("a stored seek went stale", "una búsqueda guardada caducó"))
            return ""
        }
        val stamp = BubbleService.seekToCtx
        if (stamp.isNotEmpty()) {
            val cur = BubbleService.currentContext()
            if (cur.isNotEmpty() && cur != stamp) {
                BubbleService.noteTry(ctx, BubbleService.s("a stored seek's session had moved on", "la sesión de una búsqueda guardada había cambiado"))
                return ""
            }
        }
        BubbleService.lastTakenSeekToCtx = stamp
        BubbleService.seekToCtx = ""
        return ms.toString()
    }

    /** The context stamp of the seek target most recently
     *  collected (1.4.193): the seekTo twin of bubbleSeekCtx. */
    @JavascriptInterface fun bubbleSeekToCtx(): String {
        val stamp = BubbleService.lastTakenSeekToCtx
        BubbleService.lastTakenSeekToCtx = ""
        return stamp
    }

    /** An absolute rate from the panel's speed list (1.4.205),
     *  pulled once — twenty seconds of life, like the seek's.
     *  No session judgment at this door: the rate is a global
     *  setting, not a seat in a session. A stale drop leaves
     *  its receipt on the Settings line. */
    @JavascriptInterface fun bubbleRate(): String {
        val v = BubbleService.ratePick
        BubbleService.ratePick = -1.0
        if (v <= 0) return ""
        if (System.currentTimeMillis() - BubbleService.ratePickAt > 20_000) {
            BubbleService.noteTry(ctx, BubbleService.s("a stored rate went stale", "una velocidad guardada caducó"))
            return ""
        }
        return v.toString()
    }

    /** The confirmed front paste's stamp (1.4.206), pulled
     *  once — twenty seconds of life, like the rate's. No
     *  session judgment: the stamp names a delivery, and the
     *  line it jumps belongs to no single session. */
    @JavascriptInterface fun bubblePasteFront(): String {
        val on = BubbleService.pasteFront
        BubbleService.pasteFront = false
        if (!on) return ""
        if (System.currentTimeMillis() - BubbleService.pasteFrontAt > 20_000) {
            BubbleService.noteTry(ctx, BubbleService.s("a front paste went stale", "un pegado al frente caducó"))
            return ""
        }
        return "1"
    }

    /** A copy-queue row the panel chose to play (1.4.198),
     *  pulled once — judged at this door by the same laws as
     *  the seek's: twenty seconds of life, and the session it
     *  was chosen against must still be the session standing.
     *  A drop leaves its receipt on the Settings line. */
    @JavascriptInterface fun bubbleQueuePlay(): String {
        val i = BubbleService.queuePlayIdx
        BubbleService.queuePlayIdx = -1
        if (i < 0) return ""
        if (System.currentTimeMillis() - BubbleService.queuePlayAt > 20_000) {
            BubbleService.noteTry(ctx, BubbleService.s("a stored queue choice went stale", "una elección de la cola guardada caducó"))
            return ""
        }
        val stamp = BubbleService.queuePlayCtx
        if (stamp.isNotEmpty()) {
            val cur = BubbleService.currentContext()
            if (cur.isNotEmpty() && cur != stamp) {
                BubbleService.noteTry(ctx, BubbleService.s("a stored queue choice's session had moved on", "la sesión de una elección de la cola había cambiado"))
                return ""
            }
        }
        BubbleService.lastTakenQueuePlayCtx = stamp
        BubbleService.queuePlayCtx = ""
        return i.toString()
    }

    /** The context stamp of the queue-play most recently
     *  collected (1.4.198): the seek twin, for the queue. */
    @JavascriptInterface fun bubbleQueuePlayCtx(): String {
        val stamp = BubbleService.lastTakenQueuePlayCtx
        BubbleService.lastTakenQueuePlayCtx = ""
        return stamp
    }

    /** A copy-queue row the panel chose to drop (1.4.198):
     *  the play pull's twin, with its own seats and stamp. */
    @JavascriptInterface fun bubbleQueueDrop(): String {
        val i = BubbleService.queueDropIdx
        BubbleService.queueDropIdx = -1
        if (i < 0) return ""
        if (System.currentTimeMillis() - BubbleService.queueDropAt > 20_000) {
            BubbleService.noteTry(ctx, BubbleService.s("a stored queue choice went stale", "una elección de la cola guardada caducó"))
            return ""
        }
        val stamp = BubbleService.queueDropCtx
        if (stamp.isNotEmpty()) {
            val cur = BubbleService.currentContext()
            if (cur.isNotEmpty() && cur != stamp) {
                BubbleService.noteTry(ctx, BubbleService.s("a stored queue choice's session had moved on", "la sesión de una elección de la cola había cambiado"))
                return ""
            }
        }
        BubbleService.lastTakenQueueDropCtx = stamp
        BubbleService.queueDropCtx = ""
        return i.toString()
    }

    /** The context stamp of the queue-drop most recently
     *  collected (1.4.198). */
    @JavascriptInterface fun bubbleQueueDropCtx(): String {
        val stamp = BubbleService.lastTakenQueueDropCtx
        BubbleService.lastTakenQueueDropCtx = ""
        return stamp
    }

    /** One queue row the panel chose to save to Listen later
     *  (1.4.232): the drop pull's twin, with its own seats. */
    @JavascriptInterface fun bubbleQueueSave(): String {
        val i = BubbleService.queueSaveIdx
        BubbleService.queueSaveIdx = -1
        if (i < 0) return ""
        if (System.currentTimeMillis() - BubbleService.queueSaveAt > 20_000) {
            BubbleService.noteTry(ctx, BubbleService.s("a stored queue choice went stale", "una elección de la cola guardada caducó"))
            return ""
        }
        val stamp = BubbleService.queueSaveCtx
        if (stamp.isNotEmpty()) {
            val cur = BubbleService.currentContext()
            if (cur.isNotEmpty() && cur != stamp) {
                BubbleService.noteTry(ctx, BubbleService.s("a stored queue choice's session had moved on", "la sesión de una elección de la cola había cambiado"))
                return ""
            }
        }
        BubbleService.lastTakenQueueSaveCtx = stamp
        BubbleService.queueSaveCtx = ""
        return i.toString()
    }

    /** The context stamp of the queue-save most recently
     *  collected (1.4.232). */
    @JavascriptInterface fun bubbleQueueSaveCtx(): String {
        val stamp = BubbleService.lastTakenQueueSaveCtx
        BubbleService.lastTakenQueueSaveCtx = ""
        return stamp
    }

    /** A copy-queue row the panel chose to move (1.4.274):
     *  the play pull's twin, with its own seats and stamp —
     *  the direction rides its own little door below. */
    @JavascriptInterface fun bubbleQueueMove(): String {
        val i = BubbleService.queueMoveIdx
        BubbleService.queueMoveIdx = -1
        if (i < 0) return ""
        if (System.currentTimeMillis() - BubbleService.queueMoveAt > 20_000) {
            BubbleService.noteTry(ctx, BubbleService.s("a stored queue choice went stale", "una elección de la cola guardada caducó"))
            return ""
        }
        val stamp = BubbleService.queueMoveCtx
        if (stamp.isNotEmpty()) {
            val cur = BubbleService.currentContext()
            if (cur.isNotEmpty() && cur != stamp) {
                BubbleService.noteTry(ctx, BubbleService.s("a stored queue choice's session had moved on", "la sesión de una elección de la cola había cambiado"))
                return ""
            }
        }
        BubbleService.lastTakenQueueMoveCtx = stamp
        BubbleService.queueMoveCtx = ""
        return i.toString()
    }

    /** The context stamp of the queue-move most recently
     *  collected (1.4.274). */
    @JavascriptInterface fun bubbleQueueMoveCtx(): String {
        val stamp = BubbleService.lastTakenQueueMoveCtx
        BubbleService.lastTakenQueueMoveCtx = ""
        return stamp
    }

    /** The direction of the queue-move most recently stored
     *  (1.4.274): -1 up the line, 1 down. Pulled once. */
    @JavascriptInterface fun bubbleQueueMoveDir(): String {
        val dir = BubbleService.queueMoveDir
        BubbleService.queueMoveDir = 0
        return if (dir == 0) "" else dir.toString()
    }

    @JavascriptInterface fun bubble(on: Boolean) {
        BubbleService.prefs(ctx).edit().putBoolean("on", on).apply()
        PageHost.onMain {
            val i = Intent(ctx, BubbleService::class.java)
            if (on) runCatching { ctx.startForegroundService(i) }
            else runCatching { ctx.startService(i.setAction("hide")) }
        }
    }

    @JavascriptInterface fun bubblePermission() {
        PageHost.onMain {
            PageHost.launch(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:${ctx.packageName}")))
        }
    }

    /** The lever, kept natively too: the bubble must know it even with the page asleep. */
    /** The page pushes its lever value down — through the
     *  panel's authority first (T2-17): a panel flip the page
     *  never heard stands as the native truth, and a stale
     *  init push that disagrees with it is refused (and the
     *  page is poked "lever" so it pulls the truth) instead of
     *  silently reverting his switch. */
    @JavascriptInterface fun bubblePrefs(auto: Boolean) {
        BubbleService.pageLeverPush(ctx, auto)
    }
    /** The page pulls the lever value: the pull acknowledges a
     *  standing panel flip (T2-17). */
    @JavascriptInterface fun bubbleAuto(): Boolean = BubbleService.pageLeverPull(ctx)

    /** The floating window's look (1.4.157): opacities, size — from Settings, via the page. */
    @JavascriptInterface fun bubbleLook(json: String) {
        runCatching {
            val j = JSONObject(json)
            BubbleService.setLook(ctx, j.optInt("ba", 100), j.optInt("pa", 100), j.optString("size", "m"))
            if (j.has("df") || j.has("da") || j.has("ds")) BubbleService.setDockLook(ctx, j.optInt("df", 0) == 1, j.optInt("da", 40), j.optInt("ds", 50))
            if (j.has("sp") || j.has("hp")) BubbleService.setBehavior(ctx, j.optInt("sp", 0) == 1, j.optInt("hp", 0) == 1)
            if (j.has("nl")) NotifStore.setEnabled(ctx, j.optInt("nl", 0) == 1)
            if (j.has("np")) NotifStore.setLine(ctx, j.optInt("np", 0) == 1)
            if (j.has("na")) NotifStore.setSelected(ctx, j.optString("na", "[]"))
            if (j.has("mx")) PlaybackService.setMix(ctx, j.optInt("mx", 0) == 1)
            if (j.has("dt")) BubbleService.setDoubleTapLink(ctx, j.optInt("dt", 1) == 1)
            if (j.has("jb") || j.has("jf")) BubbleService.setJump(ctx, j.optInt("jb", 15), j.optInt("jf", 30))
            if (j.has("th")) BubbleService.setTheme(ctx, j.optString("th", "dark"))
        }
    }

    /** The notification ear's truths for its Settings card
     *  (1.4.291): whether the system's grant stands, the door to
     *  the system's own grant screen (the grant is given once,
     *  there, never inside Logos), and the probe's recorded
     *  dumps, which live only on this phone. */
    @JavascriptInterface fun bubbleNotifAccess(): String =
        JSONObject().put("granted", NotifStore.accessGranted(ctx)).toString()

    @JavascriptInterface fun bubbleOpenNotifAccess() {
        PageHost.launch(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
    }

    /** The double-tap's eyes (1.4.314): whether his hand has
     *  enabled the link service in the system's settings,
     *  and the door to that screen — the grant is given once,
     *  there, never inside Logos. Mirrors the ear's pair. */
    @JavascriptInterface fun bubbleA11yAccess(): String =
        JSONObject().put("granted", LinkGrabService.enabled(ctx)).toString()

    @JavascriptInterface fun bubbleOpenA11yAccess() {
        PageHost.launch(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
    }

    @JavascriptInterface fun bubbleNotifDumps(): String = NotifStore.dumps(ctx)

    /** The ear's census (1.4.294): every app that has notified
     *  him, with its last time and count — the filter's list.
     *  No texts ride in it, by design. */
    @JavascriptInterface fun bubbleNotifCensus(): String = NotifStore.census(ctx)

    /** An app's icon for the picker page (1.4.295): the icon is
     *  drawn at 96px and handed over as base64 PNG; an empty
     *  string means no icon came, and the page stands a
     *  monogram in its place. */
    @JavascriptInterface fun bubbleAppIcon(pkg: String): String = runCatching {
        val d = ctx.packageManager.getApplicationIcon(pkg)
        val size = 96
        val bmp = android.graphics.Bitmap.createBitmap(size, size, android.graphics.Bitmap.Config.ARGB_8888)
        val canvas = android.graphics.Canvas(bmp)
        d.setBounds(0, 0, size, size)
        d.draw(canvas)
        val out = java.io.ByteArrayOutputStream()
        bmp.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, out)
        android.util.Base64.encodeToString(out.toByteArray(), android.util.Base64.NO_WRAP)
    }.getOrDefault("")

    /** The ear's interlude (1.4.294): when a device-voice
     *  session is sounding, the notification is spoken by the
     *  shell's own interlude speaker, which pauses the session
     *  and resumes it after. The page polls the state door
     *  until the interlude ends. */
    @JavascriptInterface fun bubbleNotifSay(json: String) { NotifSpeaker.say(ctx, json) }

    @JavascriptInterface fun bubbleNotifSayState(): String = NotifSpeaker.state()

    @JavascriptInterface fun bubbleNotifClear() { NotifStore.clear(ctx) }

    /** Player state for the bubble's panel (title, sentence, play state). */
    @JavascriptInterface fun bubbleNow(json: String) {
        BubbleService.nowJson = json
        BubbleService.nowAt = System.currentTimeMillis()
        // The push is latched under its incarnation (R4-T2-2):
        // the poke watches judge receipt by which page pushed,
        // remembered across any reload that follows the answer.
        BubbleService.notePushTime()
        // A push that agrees with the last commanded state
        // confirms it (M-6): the snapshot rules taps again.
        BubbleService.confirmPush()
        // The stored pause's witness (R4-T2-1): silence answers
        // a standing pause; sound after an answer retires it.
        BubbleService.judgePushForPause()
        BubbleService.syncWakeLock(ctx)
        BubbleService.onNow?.invoke()
    }

    /** The clipboard text the bubble caught, pulled once by the page. */
    /** The pull is the delivery's confirmation (T2-7) and its
     *  expiry gate (T2-13): a catch older than twenty seconds
     *  is dropped there — with its uncommitted dedupe key, and a
     *  receipt on the Settings line — instead of ambushing this
     *  opening hours after it was copied. A catch pulled inside
     *  its law commits its dedupe key (confirmClipPulled), so
     *  the same text is never delivered twice, even across a
     *  process restart; a catch never pulled commits nothing,
     *  so copying it again delivers it fresh. The pull itself
     *  lives in BubbleService.takeClip (R3-T2-4): snapshot,
     *  clear and commit as one locked step, so a delivery
     *  landing mid-pull can neither be destroyed by it nor have
     *  its key committed unheard. */
    @JavascriptInterface fun bubbleClip(): String = BubbleService.takeClip(ctx)
}
