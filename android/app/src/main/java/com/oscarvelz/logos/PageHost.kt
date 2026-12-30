package com.oscarvelz.logos

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.content.MutableContextWrapper
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.ViewGroup
import android.webkit.*
import android.widget.FrameLayout
import android.widget.Toast
import org.json.JSONObject

/**
 * The page's owner — and the page is the audio engine: the voice models,
 * the player and the queue all live in it.
 *
 * It used to belong to MainActivity, so every rescue of the engine had to
 * open that activity: the «ghost visit», a window dressed as invisible
 * over an opaque near-black ground. Whenever the engine was slow or dead,
 * that ground is what Oscar saw — the black screen — and with the
 * activity gone there was no engine left at all until he opened the app.
 *
 * Now the page belongs to the process. MainActivity only borrows it while
 * it stands in front; with the bubble on, at every other moment it lives
 * in the Backstage window. Whatever the engine needs — to be born, woken,
 * reloaded, replaced after its renderer died — happens right here, and
 * NOTHING IN THIS FILE EVER OPENS AN ACTIVITY to do it. That is the law
 * that keeps the black window from coming back.
 *
 * Main thread only, except wake() and onMain(), which hop there.
 */
@SuppressLint("StaticFieldLeak") // the activity is dropped in detach(); the rest is application-scoped
object PageHost {
    const val HOME = "https://oscarvelz.github.io/Logos/"
    val BG = Color.parseColor("#0A0A0F")

    /** How long a page may take to answer the whisper before it is judged
     *  hung. Generous on purpose: a phone deep in a synthesis is busy, not
     *  dead, and killing a busy page restarts the very load it was in. */
    private const val PATIENCE_FRONT = 5_000L
    private const val PATIENCE_BACK = 8_000L
    private const val LOAD_GRACE = 25_000L
    private const val PULSE = 10_000L

    private val main = Handler(Looper.getMainLooper())
    private lateinit var app: Context
    private var wrap: MutableContextWrapper? = null

    var web: WebView? = null
        private set
    private var activity: MainActivity? = null
    private var home: FrameLayout? = null
    /** MainActivity is on screen (between its start and its stop). */
    private var front = false

    /** Files shared into Logos, waiting for the page to read them. */
    var shared: List<Uri> = emptyList()
    /** Files the page is saving to Download/Logos, by name. */
    val saving = HashMap<String, Uri>()
    var fileCb: ValueCallback<Array<Uri>>? = null
    /** Land on the listening area once the page can hear the word. */
    var pendingListen = false

    // One number per page born, so a late callback never speaks for the
    // page that replaced its own.
    private var bornSeq = 0
    private var loadStartedAt = 0L
    private var loadFinishedAt = 0L
    private var repairedAt = 0L
    private var heardAt = 0L
    private var asking = false
    private val crashes = ArrayList<Long>()
    private var coolUntil = 0L
    private var lastW = 0
    private var lastH = 0

    private fun now() = SystemClock.elapsedRealtime()

    fun onMain(f: () -> Unit) { if (Looper.myLooper() == Looper.getMainLooper()) f() else main.post(f) }

    // ── MainActivity borrows the page ────────────────────────────────

    /** The activity is born: true when the page had to be born with it (the
     *  caller then chooses what it loads); false when a living page — and
     *  whatever it is reading — simply comes home. */
    fun attach(a: MainActivity, root: FrameLayout): Boolean {
        app = a.applicationContext
        activity = a
        home = root
        front = true
        val fresh = web == null
        if (fresh) born() else wrap?.baseContext = a
        seat()
        return fresh
    }

    /** The activity comes to the front: the page is home before it draws. */
    fun enter(a: MainActivity) {
        if (activity !== a) return
        front = true
        if (web == null) { coolUntil = 0; raise() } else seat()
    }

    /** The activity left the screen: with the bubble on, the page goes on
     *  working backstage. */
    fun leave(a: MainActivity, changing: Boolean) {
        if (activity !== a) return
        front = false
        if (!changing) seat()
    }

    /** The activity dies. With the bubble on, the page never notices. */
    fun detach(a: MainActivity, changing: Boolean) {
        if (activity !== a) return
        activity = null; home = null; front = false
        val w = web ?: return
        wrap?.baseContext = app
        when {
            changing -> if (!Backstage.active) (w.parent as? ViewGroup)?.removeView(w)
            BubbleService.running -> seat()
            else -> destroyPage()
        }
    }

    // ── The page's life ──────────────────────────────────────────────

    /** The engine is wanted: whatever is missing is put right, in place and
     *  out of sight. No page: one is born. A page there: it is moved to a
     *  window where it can work, asked to collect whatever waits for it (a
     *  copy, a stored press), and replaced only if it proves dead. */
    fun wake(c: Context) {
        val a = c.applicationContext
        onMain {
            app = a
            armPulse()
            if (web == null) raise() else { seat(); whisper(kick = true) }
        }
    }

    /** Speak an event to the page (the poke's road). */
    fun say(cmd: String) = onMain { web?.evaluateJavascript("dispatchEvent(new Event('logosandroid-$cmd'))", null) }

    fun load(url: String) {
        loadStartedAt = now()
        web?.loadUrl(url)
    }

    /** The page answered a whisper a moment ago: it is alive and working,
     *  however long its render takes. */
    fun answeredLately() = heardAt > 0 && now() - heardAt < 25_000

    /** The bubble left: a page living backstage dies with it (1.4.128) — a
     *  page with no window and no bubble is a voice no switch could stop. */
    fun retire() { if (Backstage.active) destroyPage() }

    /** The media card left. The same law, for a page that a media key raised
     *  while neither the bubble nor the activity existed. */
    fun retireOrphan() { if (!BubbleService.running && activity == null) destroyPage() }

    private val raiseLater = Runnable { if (web == null) raise() }

    private fun raise() {
        val wait = coolUntil - now()
        if (wait > 0) {
            main.removeCallbacks(raiseLater)
            main.postDelayed(raiseLater, wait)
            return
        }
        if (runCatching { born() }.isFailure) {
            // Android is replacing its WebView under us: try again shortly.
            forget()
            coolUntil = now() + 15_000
            main.postDelayed(raiseLater, 15_000)
            return
        }
        seat()
        load(HOME)
    }

    private fun born() {
        WebView.setWebContentsDebuggingEnabled(true)
        val c = MutableContextWrapper(activity ?: app)
        val w = make(c)
        wrap = c; web = w
        bornSeq++
        asking = false; heardAt = 0; loadStartedAt = now(); loadFinishedAt = 0
        BubbleService.poke = { cmd -> say(cmd) }
        // A media key also asks after the page's health: a hung page never
        // leaves the card holding dead buttons for long.
        PlaybackService.onAction = { a -> onMain { say(a); whisper(kick = false) } }
        armPulse()
    }

    private fun forget() {
        web = null; wrap = null
        bornSeq++
        asking = false
        BubbleService.poke = null
        PlaybackService.onAction = null
        // The file picker's answer has nobody to go to any more.
        fileCb = null
    }

    private fun destroyPage() {
        val w = web
        Backstage.release()
        (w?.parent as? ViewGroup)?.removeView(w)
        forget()
        runCatching { w?.destroy() }
    }

    /** Put the page in the window where it belongs right now. */
    private fun seat() {
        val w = web ?: return
        val h = home
        if (h != null && (front || !BubbleService.running)) {
            if (w.parent === h) return
            Backstage.release()
            (w.parent as? ViewGroup)?.removeView(w)
            h.addView(w, 0, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
            return
        }
        if (Backstage.active) return
        if (w.width > 0 && w.height > 0) { lastW = w.width; lastH = w.height }
        val dm = app.resources.displayMetrics
        Backstage.adopt(app, w, if (lastW > 0) lastW else dm.widthPixels, if (lastH > 0) lastH else dm.heightPixels)
    }

    // ── Health: a page is asked before it is judged ──────────────────

    private fun loading() = loadStartedAt > loadFinishedAt && now() - loadStartedAt < LOAD_GRACE

    /** Ask the page whether it lives. The old watches took SILENCE for
     *  death — but the page only pushes when its state changes, and while a
     *  voice model loads nothing changes: at eight silent seconds the shell
     *  opened its black visit, and at fourteen it reloaded the page, killing
     *  the load it was waiting for, every time, on every phone slower than
     *  that. Now a page that answers is left to work (its own timeouts
     *  govern its engine), and only one that cannot answer is replaced. */
    private fun whisper(kick: Boolean) {
        val w = web ?: return
        if (loading()) return // it collects whatever waits as it starts
        val word = if (kick) "dispatchEvent(new Event('focus'));1" else "1"
        if (asking) { if (kick) w.evaluateJavascript(word, null); return }
        asking = true
        val mine = bornSeq
        val inc = BubbleService.pageIncarnation
        var answered = false
        w.evaluateJavascript(word) {
            if (mine != bornSeq) return@evaluateJavascript
            answered = true; asking = false
            heardAt = now()
            judgeAnswer()
        }
        main.postDelayed({
            if (mine != bornSeq || answered) return@postDelayed
            asking = false
            // A load that began meanwhile took the question with it.
            if (inc != BubbleService.pageIncarnation || loading()) return@postDelayed
            BubbleService.noteTry(app, BubbleService.s("a hung page was replaced", "se reemplazó una página colgada"))
            bury(w)
        }, if (front) PATIENCE_FRONT else PATIENCE_BACK)
    }

    /** The renderer answers, but is Logos itself in it? A page long loaded
     *  that never pushed any state is an error page or a broken start. */
    private fun judgeAnswer() {
        if (BubbleService.pushedUnder(BubbleService.pageIncarnation, 0)) return
        if (now() - maxOf(loadStartedAt, loadFinishedAt) < 15_000 || now() - repairedAt < 30_000) return
        repairedAt = now()
        load(HOME)
    }

    /** A hung renderer outlives the WebView that shows it (every WebView of
     *  the app shares one), so it is ended first; its funeral
     *  (onRenderProcessGone) seats the new page. */
    private fun bury(w: WebView) {
        val ended = runCatching { w.webViewRenderProcess?.terminate() }.getOrNull() == true
        if (!ended) { replace(w); return }
        main.postDelayed({ if (web === w) replace(w) }, 3_000)
    }

    /** The page is dead: a new one takes its seat at once, and what was
     *  sounding goes on. */
    private fun replace(dead: WebView) {
        BubbleService.sessionLost(app)
        if (dead.width > 0 && dead.height > 0) { lastW = dead.width; lastH = dead.height }
        (dead.parent as? ViewGroup)?.removeView(dead)
        Backstage.release()
        forget()
        runCatching { dead.destroy() }
        val t = now()
        crashes.add(t); crashes.removeAll { t - it > 60_000 }
        if (crashes.size < 3) {
            raise()
            if (front) Toast.makeText(app, BubbleService.s("Logos reopened after its page stopped.", "Logos se reabrió tras detenerse su página."), Toast.LENGTH_SHORT).show()
        } else if (front) {
            // In front of him it waits for his hand, as before.
            born(); seat()
            loadStartedAt = 0
            web?.loadDataWithBaseURL(HOME, "<html><body style=\"background:#0A0A0F;color:#eee;font:18px sans-serif;padding:32px\">" +
                "<p>Logos had to reopen several times in a minute, so it is waiting here.</p>" +
                "<p><a style=\"color:#e9bd72\" href=\"$HOME\">${BubbleService.s("Open Logos", "Abrir Logos")}</a></p></body></html>", "text/html", "utf-8", null)
        } else {
            // Out of sight there is no hand to wait for: it takes a breath
            // and tries again by itself.
            coolUntil = t + 30_000
            raise()
        }
    }

    // ── The pulse: the engine is kept, not only rescued on request ───

    private val pulse = object : Runnable {
        override fun run() {
            if (web == null && !BubbleService.running) return // nothing to keep; the next birth re-arms
            main.postDelayed(this, PULSE)
            if (web == null) { raise(); return }
            seat()
            if (claimsWork() && System.currentTimeMillis() - BubbleService.nowAt > PULSE) whisper(kick = false)
        }
    }

    private fun armPulse() {
        main.removeCallbacks(pulse)
        main.postDelayed(pulse, PULSE)
    }

    private fun claimsWork(): Boolean {
        if (NativeSpeaker.active) return false
        val j = runCatching { JSONObject(BubbleService.nowJson) }.getOrNull() ?: return false
        return j.optBoolean("playing") || j.optBoolean("busy")
    }

    // ── The WebView itself ───────────────────────────────────────────

    /** Open something of the phone's at the page's request. */
    fun launch(i: Intent) {
        val a = activity
        runCatching { if (a != null) a.startActivity(i) else app.startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun make(c: Context): WebView {
        val w = WebView(c)
        w.setBackgroundColor(BG)
        // Keep the page working at full speed while it reads with the screen off.
        w.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false)
        w.settings.apply {
            javaScriptEnabled = true; domStorageEnabled = true; databaseEnabled = true
            cacheMode = WebSettings.LOAD_DEFAULT
            mediaPlaybackRequiresUserGesture = false; allowFileAccess = false; allowContentAccess = true
            textZoom = 100
            userAgentString = "$userAgentString LogosAndroid/${BuildConfig.VERSION_NAME}"
        }
        ServiceWorkerController.getInstance().serviceWorkerWebSettings.apply {
            cacheMode = WebSettings.LOAD_DEFAULT; allowContentAccess = true; allowFileAccess = false
        }
        w.addJavascriptInterface(PageBridge(app), "LogosAndroid")
        w.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest): Boolean {
                val u = r.url
                if (u.host == "oscarvelz.github.io" && (u.path ?: "").startsWith("/Logos")) return false
                launch(Intent(Intent.ACTION_VIEW, u)); return true
            }
            override fun onReceivedError(v: WebView, r: WebResourceRequest, e: WebResourceError) {
                if (!r.isForMainFrame) return
                v.loadDataWithBaseURL(HOME, "<html><body style=\"background:#0A0A0F;color:#eee;font:18px sans-serif;padding:32px\">" +
                    "<p>Logos needs the internet the first time it opens. After that it works offline.</p>" +
                    "<p><a style=\"color:#e9bd72\" href=\"$HOME\">Try again</a></p></body></html>", "text/html", "utf-8", null)
            }
            override fun onPageStarted(v: WebView, url: String?, favicon: Bitmap?) {
                if (v !== web) return
                loadStartedAt = now()
                // R4-T2-2: a load START moves the shell's page
                // incarnation, so every push the new page sends —
                // from its first breath, before onPageFinished —
                // is recorded as the new page's, never as the page
                // it replaced.
                BubbleService.notePageLoading()
            }
            override fun onPageFinished(v: WebView, url: String?) {
                if (v !== web) return
                loadFinishedAt = now()
                // R2-T2-1: a finished load moves the shell's page epoch,
                // so a backstage drain can never be earned by a reload's
                // own init push inside the watch window.
                BubbleService.notePageLoaded()
                // A bubble visit that arrived while the page was still
                // loading: land it on the listening area now that the
                // page can hear the word.
                if (pendingListen) { pendingListen = false; v.evaluateJavascript("location.hash='#/listen'", null) }
                // A fresh page owns no session (1.4.155): any media
                // card still standing belongs to the page this one
                // replaced — its last published state, frozen over
                // silence, and a foreground card cannot be swiped
                // away. Put it away now; if this page starts a
                // reading, its own publishes raise the card again.
                if (PlaybackService.cardUp) PlaybackService.instance?.forceStop()
            }
            override fun onRenderProcessGone(v: WebView, detail: RenderProcessGoneDetail): Boolean {
                if (v === web) replace(v)
                else runCatching { (v.parent as? ViewGroup)?.removeView(v); v.destroy() }
                return true
            }
        }
        w.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(v: WebView, cb: ValueCallback<Array<Uri>>, p: FileChooserParams): Boolean {
                val a = activity ?: return false
                fileCb?.onReceiveValue(null); fileCb = cb
                val accept = p.acceptTypes.flatMap { it.split(',') }.map { it.trim() }.filter { it.isNotEmpty() }
                val mimes = accept.filter { it.contains('/') }
                val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                // Book lists name extensions (.epub, .fb2…) that phones label differently, so show every file then.
                if (accept.isNotEmpty() && mimes.size == accept.size) {
                    intent.type = if (mimes.size == 1) mimes[0] else "*/*"
                    if (mimes.size > 1) intent.putExtra(Intent.EXTRA_MIME_TYPES, mimes.toTypedArray())
                } else intent.type = "*/*"
                if (p.mode == FileChooserParams.MODE_OPEN_MULTIPLE) intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                return try { a.startActivityForResult(intent, MainActivity.PICK_FILES); true } catch (e: Exception) { fileCb = null; false }
            }
        }
        return w
    }
}
