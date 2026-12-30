package com.oscarvelz.logos

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.app.PendingIntent
import android.content.Intent
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.view.ViewGroup
import android.view.WindowInsets
import android.webkit.CookieManager
import android.widget.FrameLayout
import android.widget.Toast
import org.json.JSONArray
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
    /** The page belongs to the process (PageHost); this activity only
     *  borrows it while it stands in front. Nothing in the house opens this
     *  activity to rescue the engine any more: whoever sees this window came
     *  here himself, so it never has to pretend to be invisible — and there
     *  is no invisible-but-black window left to catch. */
    private val web get() = PageHost.web
    private lateinit var root: FrameLayout
    // The bubble visit (1.4.150, Oscar): the panel's headphones key sends
    // him to the listening area itself, and the visit stays a visit —
    // Back from there returns him to the place he was listening from.
    private var bubbleVisit = false

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        window.setDecorFitsSystemWindows(false)
        window.statusBarColor = Color.TRANSPARENT
        window.navigationBarColor = Color.TRANSPARENT
        window.isNavigationBarContrastEnforced = false
        window.isStatusBarContrastEnforced = false
        root = FrameLayout(this)
        root.setBackgroundColor(PageHost.BG)
        // One page, ever (1.4.128) — and it outlives its windows: a page
        // already reading backstage comes home still reading. The activity
        // that used to be born here destroyed it and began from nothing.
        val fresh = PageHost.attach(this, root)
        root.setOnApplyWindowInsetsListener { v, insets ->
            val bars = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
            val ime = insets.getInsets(WindowInsets.Type.ime())
            v.setPadding(bars.left, bars.top, bars.right, maxOf(bars.bottom, ime.bottom))
            WindowInsets.CONSUMED
        }
        setContentView(root)
        window.decorView.setBackgroundColor(PageHost.BG)
        // If Oscar left the bubble on, it comes back with the app (e.g. after an update).
        if (BubbleService.prefs(this).getBoolean("on", false) && !BubbleService.running && Settings.canDrawOverlays(this))
            runCatching { startForegroundService(Intent(this, BubbleService::class.java)) }
        // An activity reborn from Recents carries the intent of its first
        // birth. With the page still alive that errand is long done: running
        // it again would throw away what is being read.
        val replayed = !fresh && (state != null || ((intent?.flags ?: 0) and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0)
        val target = if (replayed) null else shareUrl(intent)
        if (!replayed && intent?.getBooleanExtra("logos.listen", false) == true) bubbleVisit = true
        when {
            target != null -> PageHost.load(target)
            !fresh -> if (bubbleVisit) goListen()
            bubbleVisit -> PageHost.load("${PageHost.HOME}#/listen")
            state != null && web?.restoreState(state) != null -> {}
            else -> PageHost.load(PageHost.HOME)
        }
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 5)
        checkUpdate()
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
            PageHost.shared = uris
            return "${PageHost.HOME}?sharedfiles=${uris.size}#/library"
        }
        val text = i.getStringExtra(Intent.EXTRA_TEXT) ?: return null
        val title = i.getStringExtra(Intent.EXTRA_SUBJECT) ?: ""
        fun enc(s: String) = URLEncoder.encode(s, "UTF-8")
        return "${PageHost.HOME}?title=${enc(title)}&text=${enc(text)}"
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        // The bubble's headphones key (1.4.150): land on the listening
        // area, as a visit. Any other plain arrival is a stay, and a
        // stay dissolves a visit that never got its Back.
        if (intent.getBooleanExtra("logos.listen", false)) goListen()
        else if (intent.action == Intent.ACTION_MAIN) bubbleVisit = false
        if (intent.action == "logos.INSTALL") { installResult(intent); return }
        shareUrl(intent)?.let { PageHost.load(it) }
    }

    override fun onResume() {
        super.onResume()
        // A real arrival must find a living page (1.4.116): a renderer can
        // hang without dying, and that is a dark window that never leaves.
        // The page is asked; only one that cannot answer is replaced.
        PageHost.wake(this)
    }

    /** The bubble visit's landing (1.4.150): steer the living page to
     *  the listening area. If the page is mid-load the word may land on
     *  a dying page — pendingListen stays up and onPageFinished says it
     *  again to the fresh one. */
    private fun goListen() {
        bubbleVisit = true
        PageHost.pendingListen = true
        web?.evaluateJavascript("location.hash='#/listen'") { v -> if (v?.contains("listen") == true) PageHost.pendingListen = false }
    }

    /** Is the page showing the listening area? A page still loading
     *  under a visit counts as yes — it is headed there. */
    private fun atListen(): Boolean {
        val u = web?.url ?: return true
        val frag = u.substringAfter('#', "")
        return frag.isEmpty() || frag.startsWith("/listen")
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
        if (rq != PICK_FILES) { super.onActivityResult(rq, rc, d); return }
        val cd = d?.clipData
        val res: Array<Uri>? = if (rc != RESULT_OK) null
            else if (cd != null) Array(cd.itemCount) { cd.getItemAt(it).uri }
            else d?.data?.let { arrayOf(it) }
        PageHost.fileCb?.onReceiveValue(res); PageHost.fileCb = null
    }

    override fun onPause() { super.onPause(); CookieManager.getInstance().flush() }

    /** Leaving Logos — often on the way to copy something: the bubble waves once,
     *  "I'm here when you're ready." (Android lets no app watch the clipboard
     *  from the background; this is the true moment nearest to the copy.) */
    override fun onStop() {
        super.onStop()
        runCatching { BubbleService.inviteHook?.invoke() }
        // The backstage (1.4.111): with the bubble on, the page keeps working
        // out of sight in an invisible overlay instead of sleeping here.
        PageHost.leave(this, isChangingConfigurations)
    }

    override fun onStart() {
        super.onStart()
        PageHost.enter(this)
    }

    override fun onSaveInstanceState(out: Bundle) { super.onSaveInstanceState(out); web?.saveState(out) }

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
        web?.let { if (it.canGoBack()) { it.goBack(); return } }
        val now = System.currentTimeMillis()
        if (now - lastBack < 2000) moveTaskToBack(true)
        else { lastBack = now; Toast.makeText(this, BubbleService.s("Press back again to leave Logos", "Pulsa atrás otra vez para salir de Logos"), Toast.LENGTH_SHORT).show() }
    }

    override fun onDestroy() {
        // While the bubble lives, the page lives on backstage: an activity the
        // system reclaims — or he swipes away — takes nothing with it.
        val changing = isChangingConfigurations
        PageHost.detach(this, changing)
        // The card's fate follows the page's (1.4.155): while the
        // bubble lives, the page may live on backstage and keep the
        // card honest — leave it standing. When it doesn't, this
        // activity was the page's last home, so put the card away
        // in-process: the startService("stop") this replaces could
        // die undelivered from a dying, backgrounded activity
        // (silently, inside its runCatching), leaving the card
        // standing over silence with no way to swipe it away.
        if (!changing && !BubbleService.running) PlaybackService.instance?.forceStop()
        super.onDestroy()
    }

    companion object { const val PICK_FILES = 7 }
}
