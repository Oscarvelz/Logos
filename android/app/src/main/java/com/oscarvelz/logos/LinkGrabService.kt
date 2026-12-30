package com.oscarvelz.logos

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.AccessibilityServiceInfo
import android.content.Context
import android.graphics.Rect
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityManager
import android.view.accessibility.AccessibilityNodeInfo

/** The double-tap's eyes (1.4.314, Oscar): an accessibility
 *  service that does NOTHING on its own — it reads no event and
 *  watches no window. It exists so that, at the one moment the
 *  bubble's double-tap asks, the shell may read the address bar
 *  of the app standing in front (his browser) and take the
 *  page's link, the way his own copy would. Android gives no
 *  other door to another app's address bar, and the service is
 *  enabled by his hand alone, in the system's Accessibility
 *  settings; Logos can only check and ask. What the bar shows
 *  is what is taken: a browser that displays only the host
 *  gives the host, and the converter opens the site's front. */
class LinkGrabService : AccessibilityService() {
    override fun onAccessibilityEvent(event: AccessibilityEvent?) { /* never reads events */ }
    override fun onInterrupt() {}
    override fun onServiceConnected() { instance = this }
    override fun onDestroy() { if (instance === this) instance = null; super.onDestroy() }

    companion object {
        @Volatile private var instance: LinkGrabService? = null

        /** Whether his hand has enabled this service in the
         *  system's settings — the only grant there is. */
        fun enabled(c: Context): Boolean {
            val am = c.getSystemService(ACCESSIBILITY_SERVICE) as? AccessibilityManager ?: return false
            return runCatching {
                am.getEnabledAccessibilityServiceList(AccessibilityServiceInfo.FEEDBACK_ALL_MASK)
                    .any { it.resolveInfo.serviceInfo.packageName == c.packageName }
            }.getOrDefault(false)
        }

        /** The link of the page standing in front, or null when
         *  there is none to take: the service off or unbound,
         *  our own app in front, or no address bar carrying a
         *  link-shaped text. */
        fun grabUrl(): String? {
            val svc = instance ?: return null
            return runCatching { findUrl(svc) }.getOrNull()
        }

        // Address-bar view ids, by the browser standing in front
        // (the package prefix is added at the search).
        private val BAR_IDS = listOf(
            "id/url_bar",                          // Chrome, Brave, Edge and the Chromium family
            "id/location_bar_edit_text",           // Samsung Internet
            "id/url_field",                        // Opera
            "id/mozac_browser_toolbar_url_view"    // Firefox
        )

        private fun findUrl(svc: LinkGrabService): String? {
            val root = svc.rootInActiveWindow ?: return null
            val pkg = root.packageName?.toString() ?: return null
            if (pkg == svc.packageName) return null
            // The known address bars first.
            for (suffix in BAR_IDS) {
                val nodes = runCatching { root.findAccessibilityNodeInfosByViewId("$pkg:$suffix") }.getOrNull() ?: continue
                for (n in nodes) {
                    val text = n.text?.toString()?.trim().orEmpty()
                    if (looksLikeLink(text)) return withScheme(text)
                }
            }
            // A browser whose bar we do not know by name: the
            // link-shaped text standing highest in the window,
            // an editable field preferred — the address bar's
            // own shape, wherever that browser keeps it.
            var best: String? = null
            var bestTop = Int.MAX_VALUE
            var bestEditable = false
            val queue = ArrayList<AccessibilityNodeInfo>()
            queue.add(root)
            var qi = 0
            while (qi < queue.size && qi < 600) {
                val n = queue[qi]; qi++
                val text = n.text?.toString()?.trim().orEmpty()
                if (text.length in 4..2048 && looksLikeLink(text)) {
                    val bounds = Rect()
                    n.getBoundsInScreen(bounds)
                    val better = if (n.isEditable != bestEditable) n.isEditable else bounds.top < bestTop
                    if (better) { best = text; bestTop = bounds.top; bestEditable = n.isEditable }
                }
                for (i in 0 until n.childCount) n.getChild(i)?.let { queue.add(it) }
            }
            return best?.let { withScheme(it) }
        }

        /** One word, no spaces, a dotted host with a real
         *  ending — the shape of a link as a bar displays it. */
        private fun looksLikeLink(text: String): Boolean {
            if (text.isEmpty() || text.any { it.isWhitespace() }) return false
            val host = text.substringAfter("://", text).substringBefore('/').substringBefore('?').substringBefore('#')
            if (!host.contains('.') || host.startsWith('.') || host.endsWith('.')) return false
            val tld = host.substringAfterLast('.')
            return tld.length >= 2 && tld.all { it.isLetter() }
        }

        private fun withScheme(text: String): String =
            if (text.startsWith("http://") || text.startsWith("https://")) text else "https://$text"
    }
}
