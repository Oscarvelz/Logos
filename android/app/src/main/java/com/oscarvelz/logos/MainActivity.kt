package com.oscarvelz.logos

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.app.PendingIntent
import android.content.ClipboardManager
import android.content.ContentValues
import android.content.Intent
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.Bundle
import android.os.SystemClock
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.provider.Settings
import android.util.Base64
import android.view.ViewGroup
import android.view.WindowManager
import android.view.WindowInsets
import android.webkit.*
import android.widget.FrameLayout
import android.widget.Toast
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

/**
 * Logos for Android: a thin shell around the Logos web app, loaded live from GitHub Pages so every web update
 * arrives by itself. Everything Logos keeps (the voice models, books, saved audio, settings) lives in this
 * app's own private WebView storage, so clearing Chrome's site data no longer touches it, and clearing this
 * app's data touches only Logos.
 */
class MainActivity : Activity() {
    private lateinit var web: WebView
    private lateinit var root: FrameLayout
    private val home = "https://oscarvelz.github.io/Logos/"
    private val bg = Color.parseColor("#0A0A0F")
    private var fileCb: ValueCallback<Array<Uri>>? = null
    // The ghost visit (1.4.88, Oscar): the watches used to bring Logos
    // forward to unfreeze its page — which dragged him INTO the app when
    // all he wanted was the bubble to do its work. Now a wake arrives as
    // a ghost: this activity resumes transparent and touch-through, the
    // page breathes and finishes its render, and the visit leaves on its
    // own the moment the state says sound is flowing. He never lands here.
    private var ghost = false
    private var ghostLeaving = false
    private var ghostSeq = 0

    /** When the latest ghost intent arrived (1.4.153): an intent that
     *  lands mid-transition can pass through onNewIntent without its
     *  dressing; onResume re-dresses from this stamp while it is fresh.
     *  Cleared wherever a visit ends or becomes a stay. The stamp is
     *  set ONLY where a visit is actually entered, and every human
     *  arrival clears it whether or not a visit is on (T2-6): an
     *  unconditional stamp used to outlive a ghost intent that never
     *  dressed anything, and his own arrival within two seconds was
     *  re-dressed as a ghost and sent to the back. */
    private var ghostIntentAt = 0L
    // The bubble visit (1.4.150, Oscar): the panel's headphones key sends
    // him to the listening area itself, and the visit stays a visit —
    // Back from there returns him to the place he was listening from.
    private var bubbleVisit = false
    private var pendingListen = false
    private var intentDriven = false
    private var resumed = false
    private var ghostBegan = 0L
    private val ghostHandler = Handler(Looper.getMainLooper())
    private val ghostLeave = Runnable { leaveGhost() }
    private val crashes = ArrayList<Long>()
    /** Files shared into Logos, waiting for the page to read them. */
    private var shared: List<Uri> = emptyList()
    /** Files the page is saving to Download/Logos, by name. */
    private val saving = HashMap<String, Uri>()

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        intentDriven = true
        if (intent?.getBooleanExtra("logos.ghost", false) == true) enterGhost()
        window.setDecorFitsSystemWindows(false)
        window.statusBarColor = Color.TRANSPARENT
        window.navigationBarColor = Color.TRANSPARENT
        window.isNavigationBarContrastEnforced = false
        window.isStatusBarContrastEnforced = false
        WebView.setWebContentsDebuggingEnabled(true)
        // One page, ever (1.4.128): if the backstage still holds the
        // previous activity's page, it dies here — silenced and
        // destroyed — before this activity makes its own. Until now
        // the two could coexist: the backstage page kept playing (and
        // pushing the state the panel believes) while every control
        // in the house addressed the new page — a voice no switch
        // could stop, exactly as Oscar reported. The common return
        // (this activity still alive) keeps bringWebHome's reparent;
        // this gate is only for an activity born after the system
        // reclaimed the old one.
        if (Backstage.active) Backstage.evictAndDestroy()
        root = FrameLayout(this)
        root.setBackgroundColor(bg)
        web = makeWeb()
        webEvictions = Backstage.evictions
        root.addView(web, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        root.setOnApplyWindowInsetsListener { v, insets ->
            val bars = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
            val ime = insets.getInsets(WindowInsets.Type.ime())
            v.setPadding(bars.left, bars.top, bars.right, maxOf(bars.bottom, ime.bottom))
            WindowInsets.CONSUMED
        }
        setContentView(root)
        window.decorView.setBackgroundColor(bg)
        if (ghost) { web.alpha = 0f; root.setBackgroundColor(Color.TRANSPARENT); window.decorView.setBackgroundColor(Color.TRANSPARENT) }
        PlaybackService.onAction = { a -> runOnUiThread { web.evaluateJavascript("dispatchEvent(new Event('logosandroid-$a'))", null) } }
        // The floating bubble speaks to the page through the same event door.
        BubbleService.poke = { cmd ->
            runOnUiThread {
                // 'reload' is the shell's last rung, not a page event: the
                // page is the corpse, so the activity revives it natively.
                if (cmd == "reload") web.reload()
                else web.evaluateJavascript("dispatchEvent(new Event('logosandroid-$cmd'))", null)
            }
        }
        // If Oscar left the bubble on, it comes back with the app (e.g. after an update).
        if (BubbleService.prefs(this).getBoolean("on", false) && !BubbleService.running && Settings.canDrawOverlays(this))
            runCatching { startForegroundService(Intent(this, BubbleService::class.java)) }
        val target = shareUrl(intent)
        if (intent?.getBooleanExtra("logos.listen", false) == true) bubbleVisit = true
        when {
            target != null -> web.loadUrl(target)
            bubbleVisit -> web.loadUrl("$home#/listen")
            state != null -> web.restoreState(state)
            else -> web.loadUrl(home)
        }
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 5)
        checkUpdate()
    }

    private fun makeWeb(): WebView {
        val w = WebView(this)
        w.setBackgroundColor(bg)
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
        w.addJavascriptInterface(Bridge(), "LogosAndroid")
        w.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest): Boolean {
                val u = r.url
                if (u.host == "oscarvelz.github.io" && (u.path ?: "").startsWith("/Logos")) return false
                runCatching { startActivity(Intent(Intent.ACTION_VIEW, u)) }; return true
            }
            override fun onReceivedError(v: WebView, r: WebResourceRequest, e: WebResourceError) {
                if (!r.isForMainFrame) return
                v.loadDataWithBaseURL(home, "<html><body style=\"background:#0A0A0F;color:#eee;font:18px sans-serif;padding:32px\">" +
                    "<p>Logos needs the internet the first time it opens. After that it works offline.</p>" +
                    "<p><a style=\"color:#e9bd72\" href=\"$home\">Try again</a></p></body></html>", "text/html", "utf-8", null)
            }
            override fun onPageStarted(v: WebView, url: String?, favicon: Bitmap?) {
                // R4-T2-2: a load START moves the shell's page
                // incarnation, so every push the new page sends —
                // from its first breath, before onPageFinished —
                // is recorded as the new page's, never as the page
                // it replaced.
                BubbleService.notePageLoading()
            }
            override fun onPageFinished(v: WebView, url: String?) {
                // R2-T2-1: a finished load moves the shell's page epoch,
                // so a backstage drain can never be earned by a reload's
                // own init push inside the watch window.
                BubbleService.notePageLoaded()
                // A bubble visit that arrived while the page was still
                // loading: land it on the listening area now that the
                // page can hear the word.
                if (pendingListen) { pendingListen = false; runCatching { v.evaluateJavascript("location.hash='#/listen'", null) } }
                // A fresh page owns no session (1.4.155): any media
                // card still standing belongs to the page this one
                // replaced — its last published state, frozen over
                // silence, and a foreground card cannot be swiped
                // away. Put it away now; if this page starts a
                // reading, its own publishes raise the card again.
                if (PlaybackService.cardUp) PlaybackService.instance?.forceStop()
            }
            override fun onRenderProcessGone(v: WebView, detail: RenderProcessGoneDetail): Boolean { recoverWeb(v); return true }
        }
        w.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(v: WebView, cb: ValueCallback<Array<Uri>>, p: FileChooserParams): Boolean {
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
                return try { startActivityForResult(intent, 7); true } catch (e: Exception) { fileCb = null; false }
            }
        }
        return w
    }

    private fun recoverWeb(dead: WebView) {
        if (dead !== web) { runCatching { (dead.parent as? ViewGroup)?.removeView(dead); dead.destroy() }; return }
        // The page may be living BACKSTAGE when its renderer dies (1.4.116):
        // the old recovery removed it from `root` (not its parent), destroyed
        // a still-attached view, and installed the replacement into a stopped
        // activity — the backstage window kept the corpse, bringWebHome then
        // early-returned on the new view's parent, and Oscar was delivered
        // to a black screen that never left. Now: out of its REAL parent,
        // and the replacement takes the dead page's actual seat.
        val wasBackstage = Backstage.active
        val dw = dead.width; val dh = dead.height
        (dead.parent as? ViewGroup)?.removeView(dead); runCatching { dead.destroy() }
        val now = SystemClock.elapsedRealtime()
        crashes.add(now); crashes.removeAll { now - it > 60_000 }
        web = makeWeb()
        webEvictions = Backstage.evictions
        if (ghost) web.alpha = 0f
        if (wasBackstage) {
            Backstage.release()
            if (!Backstage.adopt(this, web, dw, dh))
                root.addView(web, 0, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        } else {
            root.addView(web, 0, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        }
        if (crashes.size >= 3) {
            web.loadDataWithBaseURL(home, "<html><body style=\"background:#0A0A0F;color:#eee;font:18px sans-serif;padding:32px\">" +
                "<p>Logos had to reopen several times in a minute, so it is waiting here.</p>" +
                "<p><a style=\"color:#e9bd72\" href=\"$home\">${BubbleService.s("Open Logos", "Abrir Logos")}</a></p></body></html>", "text/html", "utf-8", null)
        } else {
            web.loadUrl(home)
            Toast.makeText(this, BubbleService.s("Logos reopened after its page stopped.", "Logos se reabrió tras detenerse su página."), Toast.LENGTH_SHORT).show()
        }
    }

    /** The page to open for a share or an "Open with": shared text plays on Listen, files go to Books. */
    private fun shareUrl(i: Intent?): String? {
        if (i == null) return null
        val uris = ArrayList<Uri>()
        when (i.action) {
            Intent.ACTION_VIEW -> i.data?.let { uris.add(it) }
            Intent.ACTION_SEND -> @Suppress("DEPRECATION") (i.getParcelableExtra<Uri>(Intent.EXTRA_STREAM))?.let { uris.add(it) }
            Intent.ACTION_SEND_MULTIPLE -> @Suppress("DEPRECATION") i.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM)?.let { uris.addAll(it) }
            else -> return null
        }
        if (uris.isNotEmpty()) {
            shared = uris
            return "$home?sharedfiles=${uris.size}#/library"
        }
        val text = i.getStringExtra(Intent.EXTRA_TEXT) ?: return null
        val title = i.getStringExtra(Intent.EXTRA_SUBJECT) ?: ""
        fun enc(s: String) = URLEncoder.encode(s, "UTF-8")
        return "$home?title=${enc(title)}&text=${enc(text)}"
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        intentDriven = true
        if (intent.getBooleanExtra("logos.ghost", false)) {
            // Stamp ONLY where a visit is actually entered (T2-6): a
            // ghost intent that finds the activity already resumed —
            // Oscar himself looking at Logos — needs no dressing (the
            // page is already in front of him, breathing), and a stamp
            // left behind by it could dress his NEXT arrival. Already
            // a visit: dressed, no new stamp needed.
            if (!resumed && !ghost) { ghostIntentAt = System.currentTimeMillis(); enterGhost() }
        }
        // Only a HUMAN arrival converts a visit into a stay (1.4.120):
        // his icon, his share, his notification and gate all carry a
        // real action; a bare system redelivery does not get to strip
        // the ghost clothes and park Logos in his face uninvited.
        // A human arrival ALSO clears any ghost stamp, visit or no
        // visit (T2-6): the stamp must never survive the man himself —
        // clearing used to hide inside exitGhost(), which only ran
        // when a visit was already on.
        else if (intent.action == Intent.ACTION_MAIN || intent.action == Intent.ACTION_VIEW ||
            intent.action == Intent.ACTION_SEND || intent.action == Intent.ACTION_SEND_MULTIPLE ||
            intent.action == "logos.INSTALL") {
            ghostIntentAt = 0
            if (ghost) exitGhost()
        }
        // The bubble's headphones key (1.4.150): land on the listening
        // area, as a visit. Any other plain arrival is a stay, and a
        // stay dissolves a visit that never got its Back.
        if (intent.getBooleanExtra("logos.listen", false)) goListen()
        else if (intent.action == Intent.ACTION_MAIN) bubbleVisit = false
        if (consumeWantReload()) web.reload()
        if (intent.action == "logos.INSTALL") { installResult(intent); return }
        shareUrl(intent)?.let { web.loadUrl(it) }
    }

    override fun onResume() {
        super.onResume()
        bringWebHome()
        resumed = true
        // The stay-conversion runs FIRST (T2-6): back without any
        // intent behind it — he opened the task himself (Recents, a
        // notification) — a visit still wearing its ghost clothes
        // simply becomes his stay. It used to run after the re-dress
        // below, where it could never rescue a human arrival: his
        // onNewIntent had set intentDriven, and the dress had already
        // been put on.
        if (ghost && !intentDriven) exitGhost()
        // A ghost intent that arrived mid-transition can miss its
        // dressing in onNewIntent (the black pull-back, 1.4.153): if
        // one landed within the last two seconds and this resume is
        // that arrival completing, dress now. Two fences keep a human
        // arrival out of this door (T2-6): the resume must be one an
        // intent actually drove — a no-intent resume is his own hand
        // and is never dressed from a stamp — and a human arrival
        // clears the stamp in onNewIntent whether or not a visit is
        // on, so a stamp that reaches this line is a ghost's, never his.
        if (!ghost && intentDriven && ghostIntentAt > 0 && System.currentTimeMillis() - ghostIntentAt < 2000) enterGhost()
        intentDriven = false
        // Still a visit after that decision (1.4.117): re-nail the ghost
        // clothes, so a visit can never be caught visible halfway.
        if (ghost && ::web.isInitialized) {
            web.alpha = 0f; root.setBackgroundColor(Color.TRANSPARENT); window.decorView.setBackgroundColor(Color.TRANSPARENT)
            window.addFlags(WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE)
        }
        if (consumeWantReload()) web.reload()
        // The dress watchdog (1.4.262): a visit is invisible work
        // in the back — it must never survive his gaze. Every
        // black screen in this house's history was the ghost
        // clothes outliving their errand on an opaque window
        // (1.4.204, 1.4.153, 1.4.236): web alpha 0 and transparent
        // paint over a window whose own ground is near-black read
        // as a full-screen black, Back left the task, and no
        // splash ever showed because the page never died. The
        // entry roads are many and fenced one by one over the
        // waves; the SYMPTOM has one necessary condition — ghost
        // still true while he looks. So a resume that still finds
        // the dress on after a fair window (a healthy visit is
        // retired by its pulse or is a backstage errand that
        // never resumes at all) lifts it, and leaves its witness
        // on the Settings line.
        if (ghost) {
            val began = ghostBegan
            ghostHandler.postDelayed({
                if (ghost && resumed && ghostBegan == began && !isFinishing) {
                    runCatching { BubbleService.noteTry(this, BubbleService.s("a visit was lifted from the screen", "una visita fue levantada de la pantalla")) }
                    exitGhost()
                }
            }, 4000)
        }
        if (!ghost) arrivalCheck()
    }

    /** Take the standing reload request, if any (T2-13): the flag
     *  is consumed either way, but it is honoured only inside the
     *  twenty-second law every stored order lives under — a flag
     *  raised and never consumed used to wait indefinitely and
     *  reload a healthy page at some much later arrival. A stale
     *  flag dies here, with its receipt on the Settings line. */
    private fun consumeWantReload(): Boolean {
        if (!BubbleService.wantReload) return false
        val fresh = System.currentTimeMillis() - BubbleService.wantReloadAt <= 20_000
        BubbleService.wantReload = false
        if (!fresh) BubbleService.noteTry(this, BubbleService.s("a stored reload went stale", "una recarga guardada caducó"))
        return fresh
    }

    private var arrivalSeq = 0

    /** A real arrival must find a living page (1.4.116). A renderer can hang
     *  without dying — no onRenderProcessGone, no funeral, just a black
     *  window that never leaves, which is what Oscar was delivered to. So
     *  on arrival the page is whispered to: a living page answers at once
     *  and nothing at all happens; silence earns one reload, and continued
     *  silence the full rebuild a renderer death would have had. Skipped
     *  when the page has never pushed state in this process (a first load
     *  still in flight is not a corpse). */
    private fun arrivalCheck() {
        if (BubbleService.pageNeverPushed()) return
        val seq = ++arrivalSeq
        var answered = false
        runCatching { web.evaluateJavascript("1") { answered = true } }
        ghostHandler.postDelayed({
            if (seq != arrivalSeq || ghost || answered || isFinishing) return@postDelayed
            runCatching { web.reload() }
            runCatching { web.evaluateJavascript("1") { answered = true } }
            ghostHandler.postDelayed({
                if (seq == arrivalSeq && !ghost && !answered && !isFinishing) recoverWeb(web)
            }, 4000)
        }, 2500)
    }

    private fun enterGhost() {
        ghost = true
        ghostSeq++
        ghostLeaving = false
        ghostBegan = System.currentTimeMillis()
        window.addFlags(WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE)
        if (::web.isInitialized) { web.alpha = 0f; root.setBackgroundColor(Color.TRANSPARENT); window.decorView.setBackgroundColor(Color.TRANSPARENT) }
        overridePendingTransition(0, 0)
        ghostHandler.removeCallbacks(ghostLeave)
        ghostHandler.postDelayed(ghostLeave, 10_000)
        // The fair window, applied to the visit itself (1.4.281).
        // The 262 watchdog lifts the dress when a RESUME finds it
        // still on, but a visit that simply stands in front had
        // only the ten-second failsafe: while its errand stalls —
        // Oscar's catches are when the voice does not load, the
        // page busy rendering behind a model that is not coming —
        // the pulse cannot retire it (it retires on playing, or on
        // not-busy after three seconds), so the black stood for up
        // to ten seconds in his face. A healthy visit is retired
        // by its pulse well inside four seconds; one still dressed
        // at four is stalled, and its work does not need the front:
        // leaving sends the task to the back, the page is adopted
        // backstage and keeps loading there, and the fallback
        // chain still speaks the copy with the device voice. The
        // witness lands on the Settings line, as the watchdog's
        // does, so a later catch names its road.
        val beganAtBirth = ghostBegan
        ghostHandler.postDelayed({
            if (ghost && ghostBegan == beganAtBirth && !isFinishing) {
                runCatching { BubbleService.noteTry(this, BubbleService.s("a stalled visit was sent to the back", "una visita atascada fue enviada atrás")) }
                leaveGhost()
            }
        }, 4000)
        ghostCheck(ghostSeq)
    }

    /** The arrival whisper, visit edition (1.4.117): a page that cannot
     *  answer during a visit is a corpse the visit would otherwise park
     *  in the back — and a later real arrival would meet it as a black
     *  screen. Reload it here, invisibly, and let the visit's own pulse
     *  retire on the fresh page's pushes. A page that never pushed in
     *  this process may still be loading: not a corpse, left alone. */
    private fun ghostCheck(seq: Int) {
        if (BubbleService.pageNeverPushed()) return
        var answered = false
        runCatching { web.evaluateJavascript("1") { answered = true } }
        ghostHandler.postDelayed({
            if (seq != ghostSeq || !ghost || answered) return@postDelayed
            runCatching { web.reload() }
        }, 2500)
    }

    /** The bubble visit's landing (1.4.150): steer the living page to
     *  the listening area. If the page is mid-load the word may land on
     *  a dying page — pendingListen stays up and onPageFinished says it
     *  again to the fresh one. */
    private fun goListen() {
        bubbleVisit = true
        pendingListen = true
        runCatching { web.evaluateJavascript("location.hash='#/listen'") { v -> if (v?.contains("listen") == true) pendingListen = false } }
    }

    /** Is the page showing the listening area? A page still loading
     *  under a visit counts as yes — it is headed there. */
    private fun atListen(): Boolean {
        val u = web.url ?: return true
        val frag = u.substringAfter('#', "")
        return frag.isEmpty() || frag.startsWith("/listen")
    }

    /** A real arrival (his tap on the icon, a share) while a visit is on:
     *  the visit simply becomes his stay — screen back, flags off. */
    private fun exitGhost() {
        ghost = false
        ghostIntentAt = 0
        ghostHandler.removeCallbacks(ghostLeave)
        unGhost()
    }

    private fun unGhost() {
        window.clearFlags(WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE)
        if (::web.isInitialized) { web.alpha = 1f; root.setBackgroundColor(bg); window.decorView.setBackgroundColor(bg) }
    }

    private fun leaveGhost() {
        if (!ghost) return
        ghost = false
        ghostIntentAt = 0
        ghostHandler.removeCallbacks(ghostLeave)
        // To the BACK, never finish() (1.4.89): finishing destroys the
        // only activity there is — and the WebView with it — so the page
        // the visit just revived would die as the visit leaves, and the
        // playback with it. To the back, the activity merely stops:
        // page alive, session alive, his app in front again.
        moveTaskToBack(true)
        overridePendingTransition(0, 0)
        val seq = ghostSeq
        ghostHandler.postDelayed({ if (seq == ghostSeq && !ghost) unGhost() }, 350)
    }

    /** Every state push lands here during a visit: sound flowing — or
     *  nothing coming after a fair wait — means the errand is done. */
    private fun ghostPulse() {
        if (!ghost || ghostLeaving) return
        if (BubbleService.pageNeverPushed()) return
        val raw = BubbleService.nowJson
        val j = runCatching { JSONObject(raw) }.getOrNull() ?: return
        val playing = j.optBoolean("playing")
        val busy = j.optBoolean("busy")
        if (playing || (!busy && System.currentTimeMillis() - ghostBegan > 3_000)) {
            ghostLeaving = true
            ghostHandler.removeCallbacks(ghostLeave)
            ghostHandler.postDelayed(ghostLeave, 400)
        }
    }

    private fun nameOf(u: Uri): Pair<String, Long> {
        var name = u.lastPathSegment?.substringAfterLast('/') ?: "book"
        var size = -1L
        runCatching {
            contentResolver.query(u, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
                if (c.moveToFirst()) { c.getString(0)?.let { name = it }; if (!c.isNull(1)) size = c.getLong(1) }
            }
        }
        return name to size
    }

    inner class Bridge {
        @JavascriptInterface fun version(): String = BuildConfig.VERSION_NAME


        /** WebView can't grant clipboard-read, so Paste reads the system clipboard here. */
        @JavascriptInterface fun clipboard(): String = runCatching {
            val cm = getSystemService(CLIPBOARD_SERVICE) as ClipboardManager
            val clip = cm.primaryClip ?: return@runCatching ""
            buildString { for (i in 0 until clip.itemCount) { val t = clip.getItemAt(i).coerceToText(this@MainActivity)?.toString().orEmpty(); if (t.isNotEmpty()) { if (isNotEmpty()) append('\n'); append(t) } } }
        }.getOrDefault("")

        @JavascriptInterface fun sharedList(): String {
            val a = JSONArray()
            for (u in shared) {
                val (name, size) = nameOf(u)
                a.put(JSONObject().put("name", name).put("type", contentResolver.getType(u) ?: "").put("size", size))
            }
            return a.toString()
        }
        @JavascriptInterface fun sharedChunk(i: Int, offset: Double, length: Int): String {
            val u = shared.getOrNull(i) ?: return ""
            return runCatching {
                contentResolver.openInputStream(u)?.use { inp ->
                    var skip = offset.toLong()
                    while (skip > 0) { val n = inp.skip(skip); if (n <= 0) break; skip -= n }
                    val buf = ByteArray(length)
                    var got = 0
                    while (got < length) { val n = inp.read(buf, got, length - got); if (n < 0) break; got += n }
                    if (got == 0) "" else Base64.encodeToString(buf, 0, got, Base64.NO_WRAP)
                } ?: ""
            }.getOrDefault("")
        }
        @JavascriptInterface fun sharedDone() { shared = emptyList() }

        /** Audio and text files the page saves land in Download/Logos. */
        @JavascriptInterface fun saveChunk(name: String, b64: String, first: Boolean): String = runCatching {
            val bytes = Base64.decode(b64, Base64.DEFAULT)
            val safe = name.replace(Regex("[/\\\\:*?\"<>|]"), "-").ifBlank { "logos" }
            var u = saving[safe]
            if (first || u == null) {
                val v = ContentValues().apply {
                    put(MediaStore.MediaColumns.DISPLAY_NAME, safe)
                    put(MediaStore.MediaColumns.RELATIVE_PATH, "Download/Logos/")
                    put(MediaStore.MediaColumns.IS_PENDING, 1)
                }
                u = contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v) ?: throw IllegalStateException("no file")
                saving[safe] = u
                contentResolver.openOutputStream(u, "wt")!!.use { it.write(bytes) }
            } else contentResolver.openOutputStream(u, "wa")!!.use { it.write(bytes) }
            "ok"
        }.getOrElse { it.message ?: "error" }

        @JavascriptInterface fun saveDone(name: String, mime: String, share: Boolean) {
            val safe = name.replace(Regex("[/\\\\:*?\"<>|]"), "-").ifBlank { "logos" }
            val u = saving.remove(safe) ?: return
            runCatching { contentResolver.update(u, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null) }
            runOnUiThread {
                if (share) {
                    val send = Intent(Intent.ACTION_SEND).setType(mime).putExtra(Intent.EXTRA_STREAM, u).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    runCatching { startActivity(Intent.createChooser(send, safe)) }
                } else Toast.makeText(this@MainActivity, BubbleService.s("Saved to Download/Logos", "Guardado en Download/Logos"), Toast.LENGTH_SHORT).show()
            }
        }

        /** Playback state for the media notification and lock screen. */
        @JavascriptInterface fun playing(on: Boolean, title: String, text: String) {
            val i = Intent(this@MainActivity, PlaybackService::class.java).putExtra("playing", on).putExtra("title", title).putExtra("text", text)
            runOnUiThread {
                runCatching { startForegroundService(i) }
            }
        }

        /** Shell 17: the same state with the book's title and the artist line kept apart, so the
         *  media card can head with the book (and wear the bundled artwork) instead of scrolling
         *  the current sentence. Older pages keep using playing() above. */
        @JavascriptInterface fun media(on: Boolean, book: String, artist: String, text: String) {
            val i = Intent(this@MainActivity, PlaybackService::class.java).putExtra("playing", on).putExtra("book", book).putExtra("artist", artist).putExtra("text", text)
            runOnUiThread {
                runCatching { startForegroundService(i) }
            }
        }

        /** The finished reading's publish (1.4.160): same road as
         *  media(), plus the finished mark, so the service parks a
         *  standing replay card instead of retiring. Older pages never
         *  call this; newer pages fall back to media() without it. */
        @JavascriptInterface fun mediaF(on: Boolean, book: String, artist: String, text: String) {
            val i = Intent(this@MainActivity, PlaybackService::class.java).putExtra("playing", on).putExtra("book", book).putExtra("artist", artist).putExtra("text", text).putExtra("finished", true)
            runOnUiThread {
                runCatching { startForegroundService(i) }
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
            JSONObject().put("permission", Settings.canDrawOverlays(this@MainActivity)).put("running", BubbleService.running)
                .put("last", BubbleService.prefs(this@MainActivity).getString("lastTry", "") ?: "").toString()

        /** Paste & play asked by hand and the bubble could not read: the page reads it itself as Logos opens. */
        @JavascriptInterface fun bubbleWantClip(): Boolean {
            val w = BubbleService.wantClip
            BubbleService.wantClip = false
            return w
        }

        /** The stage lock, so the page's own automatic reads honour it too. */
        @JavascriptInterface fun bubbleLock(): Boolean = BubbleService.isLocked(this@MainActivity)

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
                BubbleService.noteTry(this@MainActivity, note)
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
            val ctx = BubbleService.lastTakenCtx
            BubbleService.lastTakenCtx = ""
            return ctx
        }

        /** The panel's seek bar: the chosen fraction, pulled once by the page. */
        /** The page hands its session to the shell's device voice
         *  (1.4.122): its own speech bridge can run silently inside a
         *  WebView, and a wedged or silent render must end in a voice
         *  that exists. */
        @JavascriptInterface fun bubbleNative(text: String, title: String, idx: Int) {
            BubbleService.handToNative(this@MainActivity, text, title, idx)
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
                BubbleService.noteTry(this@MainActivity, BubbleService.s("a stored seek went stale", "una búsqueda guardada caducó"))
                return ""
            }
            val ctx = BubbleService.seekCtx
            if (ctx.isNotEmpty()) {
                val cur = BubbleService.currentContext()
                if (cur.isNotEmpty() && cur != ctx) {
                    BubbleService.noteTry(this@MainActivity, BubbleService.s("a stored seek's session had moved on", "la sesión de una búsqueda guardada había cambiado"))
                    return ""
                }
            }
            BubbleService.lastTakenSeekCtx = ctx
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
            val ctx = BubbleService.lastTakenSeekCtx
            BubbleService.lastTakenSeekCtx = ""
            return ctx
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
                BubbleService.noteTry(this@MainActivity, BubbleService.s("a stored seek went stale", "una búsqueda guardada caducó"))
                return ""
            }
            val ctx = BubbleService.seekToCtx
            if (ctx.isNotEmpty()) {
                val cur = BubbleService.currentContext()
                if (cur.isNotEmpty() && cur != ctx) {
                    BubbleService.noteTry(this@MainActivity, BubbleService.s("a stored seek's session had moved on", "la sesión de una búsqueda guardada había cambiado"))
                    return ""
                }
            }
            BubbleService.lastTakenSeekToCtx = ctx
            BubbleService.seekToCtx = ""
            return ms.toString()
        }

        /** The context stamp of the seek target most recently
         *  collected (1.4.193): the seekTo twin of bubbleSeekCtx. */
        @JavascriptInterface fun bubbleSeekToCtx(): String {
            val ctx = BubbleService.lastTakenSeekToCtx
            BubbleService.lastTakenSeekToCtx = ""
            return ctx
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
                BubbleService.noteTry(this@MainActivity, BubbleService.s("a stored rate went stale", "una velocidad guardada caducó"))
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
                BubbleService.noteTry(this@MainActivity, BubbleService.s("a front paste went stale", "un pegado al frente caducó"))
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
                BubbleService.noteTry(this@MainActivity, BubbleService.s("a stored queue choice went stale", "una elección de la cola guardada caducó"))
                return ""
            }
            val ctx = BubbleService.queuePlayCtx
            if (ctx.isNotEmpty()) {
                val cur = BubbleService.currentContext()
                if (cur.isNotEmpty() && cur != ctx) {
                    BubbleService.noteTry(this@MainActivity, BubbleService.s("a stored queue choice's session had moved on", "la sesión de una elección de la cola había cambiado"))
                    return ""
                }
            }
            BubbleService.lastTakenQueuePlayCtx = ctx
            BubbleService.queuePlayCtx = ""
            return i.toString()
        }

        /** The context stamp of the queue-play most recently
         *  collected (1.4.198): the seek twin, for the queue. */
        @JavascriptInterface fun bubbleQueuePlayCtx(): String {
            val ctx = BubbleService.lastTakenQueuePlayCtx
            BubbleService.lastTakenQueuePlayCtx = ""
            return ctx
        }

        /** A copy-queue row the panel chose to drop (1.4.198):
         *  the play pull's twin, with its own seats and stamp. */
        @JavascriptInterface fun bubbleQueueDrop(): String {
            val i = BubbleService.queueDropIdx
            BubbleService.queueDropIdx = -1
            if (i < 0) return ""
            if (System.currentTimeMillis() - BubbleService.queueDropAt > 20_000) {
                BubbleService.noteTry(this@MainActivity, BubbleService.s("a stored queue choice went stale", "una elección de la cola guardada caducó"))
                return ""
            }
            val ctx = BubbleService.queueDropCtx
            if (ctx.isNotEmpty()) {
                val cur = BubbleService.currentContext()
                if (cur.isNotEmpty() && cur != ctx) {
                    BubbleService.noteTry(this@MainActivity, BubbleService.s("a stored queue choice's session had moved on", "la sesión de una elección de la cola había cambiado"))
                    return ""
                }
            }
            BubbleService.lastTakenQueueDropCtx = ctx
            BubbleService.queueDropCtx = ""
            return i.toString()
        }

        /** The context stamp of the queue-drop most recently
         *  collected (1.4.198). */
        @JavascriptInterface fun bubbleQueueDropCtx(): String {
            val ctx = BubbleService.lastTakenQueueDropCtx
            BubbleService.lastTakenQueueDropCtx = ""
            return ctx
        }

        /** One queue row the panel chose to save to Listen later
         *  (1.4.232): the drop pull's twin, with its own seats. */
        @JavascriptInterface fun bubbleQueueSave(): String {
            val i = BubbleService.queueSaveIdx
            BubbleService.queueSaveIdx = -1
            if (i < 0) return ""
            if (System.currentTimeMillis() - BubbleService.queueSaveAt > 20_000) {
                BubbleService.noteTry(this@MainActivity, BubbleService.s("a stored queue choice went stale", "una elección de la cola guardada caducó"))
                return ""
            }
            val ctx = BubbleService.queueSaveCtx
            if (ctx.isNotEmpty()) {
                val cur = BubbleService.currentContext()
                if (cur.isNotEmpty() && cur != ctx) {
                    BubbleService.noteTry(this@MainActivity, BubbleService.s("a stored queue choice's session had moved on", "la sesión de una elección de la cola había cambiado"))
                    return ""
                }
            }
            BubbleService.lastTakenQueueSaveCtx = ctx
            BubbleService.queueSaveCtx = ""
            return i.toString()
        }

        /** The context stamp of the queue-save most recently
         *  collected (1.4.232). */
        @JavascriptInterface fun bubbleQueueSaveCtx(): String {
            val ctx = BubbleService.lastTakenQueueSaveCtx
            BubbleService.lastTakenQueueSaveCtx = ""
            return ctx
        }

        /** A copy-queue row the panel chose to move (1.4.274):
         *  the play pull's twin, with its own seats and stamp —
         *  the direction rides its own little door below. */
        @JavascriptInterface fun bubbleQueueMove(): String {
            val i = BubbleService.queueMoveIdx
            BubbleService.queueMoveIdx = -1
            if (i < 0) return ""
            if (System.currentTimeMillis() - BubbleService.queueMoveAt > 20_000) {
                BubbleService.noteTry(this@MainActivity, BubbleService.s("a stored queue choice went stale", "una elección de la cola guardada caducó"))
                return ""
            }
            val ctx = BubbleService.queueMoveCtx
            if (ctx.isNotEmpty()) {
                val cur = BubbleService.currentContext()
                if (cur.isNotEmpty() && cur != ctx) {
                    BubbleService.noteTry(this@MainActivity, BubbleService.s("a stored queue choice's session had moved on", "la sesión de una elección de la cola había cambiado"))
                    return ""
                }
            }
            BubbleService.lastTakenQueueMoveCtx = ctx
            BubbleService.queueMoveCtx = ""
            return i.toString()
        }

        /** The context stamp of the queue-move most recently
         *  collected (1.4.274). */
        @JavascriptInterface fun bubbleQueueMoveCtx(): String {
            val ctx = BubbleService.lastTakenQueueMoveCtx
            BubbleService.lastTakenQueueMoveCtx = ""
            return ctx
        }

        /** The direction of the queue-move most recently stored
         *  (1.4.274): -1 up the line, 1 down. Pulled once. */
        @JavascriptInterface fun bubbleQueueMoveDir(): String {
            val dir = BubbleService.queueMoveDir
            BubbleService.queueMoveDir = 0
            return if (dir == 0) "" else dir.toString()
        }

        @JavascriptInterface fun bubble(on: Boolean) {
            BubbleService.prefs(this@MainActivity).edit().putBoolean("on", on).apply()
            runOnUiThread {
                val i = Intent(this@MainActivity, BubbleService::class.java)
                if (on) runCatching { startForegroundService(i) }
                else startService(i.setAction("hide"))
            }
        }

        @JavascriptInterface fun bubblePermission() {
            runOnUiThread {
                runCatching { startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$packageName"))) }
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
            BubbleService.pageLeverPush(this@MainActivity, auto)
        }
        /** The page pulls the lever value: the pull acknowledges a
         *  standing panel flip (T2-17). */
        @JavascriptInterface fun bubbleAuto(): Boolean = BubbleService.pageLeverPull(this@MainActivity)

        /** The floating window's look (1.4.157): opacities, size — from Settings, via the page. */
        @JavascriptInterface fun bubbleLook(json: String) {
            runCatching {
                val j = JSONObject(json)
                BubbleService.setLook(this@MainActivity, j.optInt("ba", 100), j.optInt("pa", 100), j.optString("size", "m"))
                if (j.has("df") || j.has("da") || j.has("ds")) BubbleService.setDockLook(this@MainActivity, j.optInt("df", 0) == 1, j.optInt("da", 40), j.optInt("ds", 50))
                if (j.has("sp") || j.has("hp")) BubbleService.setBehavior(this@MainActivity, j.optInt("sp", 0) == 1, j.optInt("hp", 0) == 1)
                if (j.has("nl")) NotifStore.setEnabled(this@MainActivity, j.optInt("nl", 0) == 1)
                if (j.has("np")) NotifStore.setLine(this@MainActivity, j.optInt("np", 0) == 1)
                if (j.has("na")) NotifStore.setSelected(this@MainActivity, j.optString("na", "[]"))
                if (j.has("mx")) PlaybackService.setMix(this@MainActivity, j.optInt("mx", 0) == 1)
                if (j.has("dt")) BubbleService.setDoubleTapLink(this@MainActivity, j.optInt("dt", 1) == 1)
                if (j.has("jb") || j.has("jf")) BubbleService.setJump(this@MainActivity, j.optInt("jb", 15), j.optInt("jf", 30))
                if (j.has("th")) BubbleService.setTheme(this@MainActivity, j.optString("th", "dark"))
            }
        }

        /** The notification ear's truths for its Settings card
         *  (1.4.291): whether the system's grant stands, the door to
         *  the system's own grant screen (the grant is given once,
         *  there, never inside Logos), and the probe's recorded
         *  dumps, which live only on this phone. */
        @JavascriptInterface fun bubbleNotifAccess(): String =
            JSONObject().put("granted", NotifStore.accessGranted(this@MainActivity)).toString()

        @JavascriptInterface fun bubbleOpenNotifAccess() {
            runCatching {
                startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            }
        }

        /** The double-tap's eyes (1.4.314): whether his hand has
         *  enabled the link service in the system's settings,
         *  and the door to that screen — the grant is given once,
         *  there, never inside Logos. Mirrors the ear's pair. */
        @JavascriptInterface fun bubbleA11yAccess(): String =
            JSONObject().put("granted", LinkGrabService.enabled(this@MainActivity)).toString()

        @JavascriptInterface fun bubbleOpenA11yAccess() {
            runCatching {
                startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            }
        }

        @JavascriptInterface fun bubbleNotifDumps(): String = NotifStore.dumps(this@MainActivity)

        /** The ear's census (1.4.294): every app that has notified
         *  him, with its last time and count — the filter's list.
         *  No texts ride in it, by design. */
        @JavascriptInterface fun bubbleNotifCensus(): String = NotifStore.census(this@MainActivity)

        /** An app's icon for the picker page (1.4.295): the icon is
         *  drawn at 96px and handed over as base64 PNG; an empty
         *  string means no icon came, and the page stands a
         *  monogram in its place. */
        @JavascriptInterface fun bubbleAppIcon(pkg: String): String = runCatching {
            val d = packageManager.getApplicationIcon(pkg)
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
        @JavascriptInterface fun bubbleNotifSay(json: String) { NotifSpeaker.say(this@MainActivity, json) }

        @JavascriptInterface fun bubbleNotifSayState(): String = NotifSpeaker.state()

        @JavascriptInterface fun bubbleNotifClear() { NotifStore.clear(this@MainActivity) }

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
            BubbleService.syncWakeLock(this@MainActivity)
            BubbleService.onNow?.invoke()
            ghostPulse()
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
        @JavascriptInterface fun bubbleClip(): String = BubbleService.takeClip(this@MainActivity)

        /** The double-tap's catch (1.4.315): the link the eyes
         *  took, pulled once by the page, which converts it in
         *  the background and plays it; and the page's verdict
         *  door, so a failed conversion is spoken where he
         *  stands instead of dying in silence. */
        @JavascriptInterface fun bubbleGrab(): String = BubbleService.takeGrab()

        @JavascriptInterface fun bubbleGrabResult(ok: Boolean) {
            BubbleService.grabResult(this@MainActivity, ok)
        }
    }

    /** The app updates itself: if GitHub has a newer android-N build, offer it and install it in place. */
    private fun checkUpdate() = Thread {
        try {
            val c = URL("https://api.github.com/repos/Oscarvelz/Logos/releases?per_page=30").openConnection() as HttpURLConnection
            c.setRequestProperty("Accept", "application/vnd.github+json"); c.connectTimeout = 8000; c.readTimeout = 8000
            val list = JSONArray(c.inputStream.bufferedReader().readText())
            var best = BuildConfig.VERSION_CODE
            var url: String? = null
            for (i in 0 until list.length()) {
                val r = list.getJSONObject(i)
                val n = r.getString("tag_name").takeIf { it.startsWith("android-") }?.substringAfter("android-")?.toIntOrNull() ?: continue
                if (n <= best) continue
                val assets = r.getJSONArray("assets")
                val apk = (0 until assets.length()).map { assets.getJSONObject(it) }.firstOrNull { it.getString("name").endsWith(".apk") } ?: continue
                best = n; url = apk.getString("browser_download_url")
            }
            val found = url ?: return@Thread
            runOnUiThread {
                AlertDialog.Builder(this).setTitle("Logos update ready")
                    .setMessage("A newer Logos app is ready. Install it now? Your voices, books and saved audio stay as they are.")
                    .setPositiveButton("Install") { _, _ -> install(found) }.setNegativeButton("Later", null).show()
            }
        } catch (_: Exception) {}
    }.start()

    private fun install(url: String) {
        Toast.makeText(this, BubbleService.s("Downloading the update…", "Descargando la actualización…"), Toast.LENGTH_SHORT).show()
        Thread {
            try {
                val pi = packageManager.packageInstaller
                val id = pi.createSession(PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL))
                pi.openSession(id).use { s ->
                    val c = URL(url).openConnection() as HttpURLConnection; c.instanceFollowRedirects = true
                    c.inputStream.use { inp -> s.openWrite("logos.apk", 0, -1).use { out -> inp.copyTo(out); s.fsync(out) } }
                    val back = Intent(this, MainActivity::class.java).setAction("logos.INSTALL")
                    val pend = PendingIntent.getActivity(this, 1, back, PendingIntent.FLAG_MUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
                    s.commit(pend.intentSender)
                }
            } catch (e: Exception) { runOnUiThread { Toast.makeText(this, BubbleService.s("Update failed: ", "La actualización falló: ") + e.message, Toast.LENGTH_LONG).show() } }
        }.start()
    }

    private fun installResult(intent: Intent) {
        when (intent.getIntExtra(PackageInstaller.EXTRA_STATUS, -999)) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                @Suppress("DEPRECATION") val confirm = intent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT)
                if (confirm != null) startActivity(confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            }
            PackageInstaller.STATUS_SUCCESS -> {}
            else -> Toast.makeText(this, BubbleService.s("Update didn’t install: ", "La actualización no se instaló: ") + (intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE) ?: ""), Toast.LENGTH_LONG).show()
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(rq: Int, rc: Int, d: Intent?) {
        if (rq != 7) { super.onActivityResult(rq, rc, d); return }
        val cd = d?.clipData
        val res: Array<Uri>? = if (rc != RESULT_OK) null
            else if (cd != null) Array(cd.itemCount) { cd.getItemAt(it).uri }
            else d?.data?.let { arrayOf(it) }
        fileCb?.onReceiveValue(res); fileCb = null
    }

    override fun onPause() { super.onPause(); resumed = false; CookieManager.getInstance().flush() }

    /** Leaving Logos — often on the way to copy something: the bubble waves once,
     *  "I'm here when you're ready." (Android lets no app watch the clipboard
     *  from the background; this is the true moment nearest to the copy.) */
    override fun onStop() {
        super.onStop()
        runCatching { BubbleService.inviteHook?.invoke() }
        // The backstage (1.4.111): with the bubble on, the page keeps working
        // out of sight in an invisible overlay instead of sleeping here.
        if (!isChangingConfigurations && !isFinishing && BubbleService.running && web.width > 0)
            Backstage.adopt(this, web, web.width, web.height)
    }

    override fun onStart() {
        super.onStart()
        bringWebHome()
    }

    /** Take the WebView back from the backstage before the activity draws. */
    private fun bringWebHome() {
        if (Backstage.evictions != webEvictions) {
            // The page this activity holds died behind its back
            // (1.4.236): removing the bubble stops its service, whose
            // onDestroy evicts and destroys the backstage page
            // (1.4.128) — but this activity may still be alive, and
            // taking the corpse home delivered Oscar to a black
            // screen that only a force-close could leave. A corpse
            // is never taken home: a fresh page is born in its seat.
            webEvictions = Backstage.evictions
            (web.parent as? ViewGroup)?.removeView(web)
            web = makeWeb()
            root.addView(web, 0, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
            web.loadUrl(home)
            return
        }
        if (web.parent === root) return
        Backstage.release()
        (web.parent as? ViewGroup)?.removeView(web)
        root.addView(web, 0, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
    }

    override fun onSaveInstanceState(out: Bundle) { super.onSaveInstanceState(out); web.saveState(out) }

    // The backstage eviction count this activity's page was born
    // under (1.4.236): a moved count means the page was destroyed
    // behind the activity's back and must be reborn, not reparented.
    private var webEvictions = 0

    private var lastBack = 0L
    @Deprecated("Deprecated in Java")
    @Suppress("DEPRECATION")
    override fun onBackPressed() {
        // The bubble's own house folds first (1.4.274, Oscar): with
        // the panel standing over Logos, Back closes its queue list,
        // then the panel — the key was landing on the page under
        // them and the list never reacted.
        if (BubbleService.backStep()) return
        // A bubble visit ends where it began (1.4.150, Oscar): Back on
        // the listening area sends Logos to the back — the app he was
        // listening from resurfaces — instead of rewinding Logos' own
        // pages under him. Anywhere else, Back keeps its manners.
        if (bubbleVisit && atListen()) { bubbleVisit = false; moveTaskToBack(true); return }
        if (web.canGoBack()) { web.goBack(); return }
        val now = System.currentTimeMillis()
        if (now - lastBack < 2000) moveTaskToBack(true)
        else { lastBack = now; Toast.makeText(this, BubbleService.s("Press back again to leave Logos", "Pulsa atrás otra vez para salir de Logos"), Toast.LENGTH_SHORT).show() }
    }

    override fun onDestroy() {
        // While the bubble lives, the backstage and the poke are the
        // service's to keep (1.4.112): an activity the system reclaims
        // while Logos sits in the background must not tear down the page
        // it merely hosted — that quiet teardown was one way the
        // backstage vanished between one copy and the next. The next
        // activity instance replaces both when it is created; the
        // service's own onDestroy releases the backstage for good.
        if (!BubbleService.running) {
            Backstage.release()
            BubbleService.poke = null
        }
        PlaybackService.onAction = null
        // The card's fate follows the page's (1.4.155): while the
        // bubble lives, the page may live on backstage and keep the
        // card honest — leave it standing. When it doesn't, this
        // activity was the page's last home, so put the card away
        // in-process: the startService("stop") this replaces could
        // die undelivered from a dying, backgrounded activity
        // (silently, inside its runCatching), leaving the card
        // standing over silence with no way to swipe it away.
        if (!BubbleService.running) PlaybackService.instance?.forceStop()
        super.onDestroy()
    }
}
