package com.oscarvelz.logos

import android.app.Notification
import android.app.Person
import android.content.ComponentName
import android.content.Context
import android.os.Bundle
import android.provider.Settings
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import org.json.JSONArray
import org.json.JSONObject

/**
 * The notification ear (1.4.291) — the diagnostic probe of Oscar's
 * notification-listening design (ESPEC, 2026-12-20).
 *
 * Oscar wants Logos to read messages that arrive in other apps, with
 * the origin announced first. Whether a chat can be NAMED depends on
 * what an app actually puts inside its notifications — in the shade,
 * Muse titles everything "Muse" and the chat's name is nowhere
 * visible. A listener receives more than the shade shows. This first
 * wave only LISTENS AND RECORDS: for every notification that arrives
 * while his switch is on, it writes down every field that could carry
 * a chat's identity (conversation title, MessagingStyle senders,
 * shortcutId, tag, groupKey, the extras), so the design's road —
 * real name, learned fingerprint, or app-only — is chosen from his
 * phone's real dumps, not from a guess. Nothing is read aloud yet,
 * and nothing leaves the phone: the dumps live in the app's private
 * preferences and are shown on the Settings card.
 *
 * 1.4.294 — the filter (Oscar's order, 2026-12-20): the probe heard
 * the whole world, and he asked to choose. A full dump now enters
 * the register only when its app is one he has picked (the pick is
 * opt-in and arrives through the look's `na`); every app, picked or
 * not, leaves its line in a light census — package, label, last
 * time, count, never a text — which is the filter's list on the
 * card. The reading itself is the page's work (notif-reader.ts);
 * the shell's part is the gate and the register.
 */
object NotifStore {
    private const val DUMP_PREFS = "notifprobe"
    private const val DUMP_KEY = "dumps"
    private const val MAX_DUMPS = 40

    fun enabled(c: Context): Boolean =
        c.getSharedPreferences("bubble", Context.MODE_PRIVATE).getBoolean("notif_listen", false)

    fun setEnabled(c: Context, on: Boolean) {
        c.getSharedPreferences("bubble", Context.MODE_PRIVATE).edit().putBoolean("notif_listen", on).apply()
    }

    /** The playback line (Oscar's amendment and corrections,
     *  2026-12-20): asked once when the listening is switched on,
     *  saved, and changeable in Settings. ON = arriving
     *  notifications are kept in their own register and play by
     *  themselves, in order. OFF = each is read as it arrives, one
     *  by one, with no line. The player's Copy queue never receives
     *  them. The reading wave reads this flag; the probe only
     *  records the choice. */
    fun line(c: Context): Boolean =
        c.getSharedPreferences("bubble", Context.MODE_PRIVATE).getBoolean("notif_line", false)

    fun setLine(c: Context, on: Boolean) {
        c.getSharedPreferences("bubble", Context.MODE_PRIVATE).edit().putBoolean("notif_line", on).apply()
    }

    /** Has Android granted this app notification access? The grant is
     *  the system's, given once in the system's own settings; its list
     *  of enabled listeners is a secure setting naming each granted
     *  component, ours among them when the grant stands. (The house
     *  builds on the framework alone — no AndroidX in this app.) */
    fun accessGranted(c: Context): Boolean {
        val flat = runCatching {
            Settings.Secure.getString(c.contentResolver, "enabled_notification_listeners") ?: ""
        }.getOrDefault("")
        if (flat.isEmpty()) return false
        val mine = ComponentName(c, NotifListener::class.java)
        return flat.split(':').any { part ->
            val cn = ComponentName.unflattenFromString(part)
            cn != null && cn.packageName == mine.packageName && cn.className == mine.className
        }
    }

    /** Record one dump. Dumps are keyed by the notification's own
     *  identity (package|id|tag): an update of the same notification
     *  refreshes its entry in place and counts itself, so the list
     *  shows one row per living notification, newest activity first —
     *  the deduplication the reading queue will also live by. */
    fun record(c: Context, dump: JSONObject) {
        runCatching {
            val prefs = c.getSharedPreferences(DUMP_PREFS, Context.MODE_PRIVATE)
            val arr = JSONArray(prefs.getString(DUMP_KEY, "[]"))
            val key = dump.optString("dkey")
            var found: JSONObject? = null
            val kept = JSONArray()
            for (i in 0 until arr.length()) {
                val old = arr.getJSONObject(i)
                if (old.optString("dkey") == key) found = old else kept.put(old)
            }
            dump.put("count", (found?.optInt("count") ?: 0) + 1)
            val out = JSONArray()
            out.put(dump)
            for (i in 0 until kept.length()) {
                if (out.length() >= MAX_DUMPS) break
                out.put(kept.getJSONObject(i))
            }
            prefs.edit().putString(DUMP_KEY, out.toString()).apply()
        }
    }

    fun dumps(c: Context): String =
        c.getSharedPreferences(DUMP_PREFS, Context.MODE_PRIVATE).getString(DUMP_KEY, "[]") ?: "[]"

    fun clear(c: Context) {
        c.getSharedPreferences(DUMP_PREFS, Context.MODE_PRIVATE).edit().remove(DUMP_KEY).apply()
    }

    // ── The filter and the census (1.4.294, Oscar's order) ──────
    // «Está escuchando las notificaciones de todo el mundo»: the
    // probe recorded everything; the ear now records in full only
    // the apps Oscar has chosen. The choice is opt-in — an app he
    // has not picked is not heard — and it is pushed from the page
    // through the look, so the gate holds while the page is closed.
    // For the apps he has NOT chosen the shell keeps only a light
    // census (package, label, last time, count — never a text), so
    // the Settings list can show him every app that notifies him,
    // new ones included, each waiting for his switch.

    private const val CENSUS_KEY = "census"
    private const val MAX_CENSUS = 80
    private const val APPS_KEY = "notif_apps"

    fun setSelected(c: Context, json: String) {
        c.getSharedPreferences("bubble", Context.MODE_PRIVATE).edit().putString(APPS_KEY, json).apply()
    }

    fun selected(c: Context): Set<String> {
        val raw = c.getSharedPreferences("bubble", Context.MODE_PRIVATE).getString(APPS_KEY, "[]") ?: "[]"
        val out = mutableSetOf<String>()
        runCatching {
            val arr = JSONArray(raw)
            for (i in 0 until arr.length()) out.add(arr.optString(i))
        }
        return out
    }

    fun recordCensus(c: Context, pkg: String, app: String, at: Long) {
        runCatching {
            val prefs = c.getSharedPreferences(DUMP_PREFS, Context.MODE_PRIVATE)
            val arr = JSONArray(prefs.getString(CENSUS_KEY, "[]"))
            var count = 1
            var best = app
            val kept = JSONArray()
            for (i in 0 until arr.length()) {
                val old = arr.getJSONObject(i)
                if (old.optString("pkg") == pkg) {
                    count = old.optInt("count") + 1
                    // The best name ever known stands (1.4.295): a
                    // resolved label is never replaced by the raw
                    // package, and a raw entry heals the first time
                    // a resolved label arrives for it.
                    val oldApp = old.optString("app")
                    if (best == pkg && oldApp.isNotEmpty() && oldApp != pkg) best = oldApp
                } else kept.put(old)
            }
            val out = JSONArray()
            out.put(JSONObject().put("pkg", pkg).put("app", best).put("at", at).put("count", count))
            for (i in 0 until kept.length()) {
                if (out.length() >= MAX_CENSUS) break
                out.put(kept.getJSONObject(i))
            }
            prefs.edit().putString(CENSUS_KEY, out.toString()).apply()
        }
    }

    fun census(c: Context): String =
        c.getSharedPreferences(DUMP_PREFS, Context.MODE_PRIVATE).getString(CENSUS_KEY, "[]") ?: "[]"
}

class NotifListener : NotificationListenerService() {

    override fun onListenerConnected() {
        super.onListenerConnected()
        // What is already standing in the shade when the ear connects
        // is evidence too: Oscar can summon the probe over the very
        // Muse notifications that raised the question.
        if (!NotifStore.enabled(this)) return
        runCatching { activeNotifications?.forEach { capture(it) } }
    }

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        if (sbn == null || !NotifStore.enabled(this)) return
        capture(sbn)
    }

    private fun capture(sbn: StatusBarNotification) {
        runCatching {
            val n: Notification = sbn.notification ?: return
            // The census hears every app (1.4.294); the register
            // keeps in full only the ones Oscar has chosen.
            NotifStore.recordCensus(this, sbn.packageName, appLabel(sbn.packageName), sbn.postTime)
            if (sbn.packageName !in NotifStore.selected(this)) return
            val ex: Bundle = n.extras ?: Bundle()
            fun cs(key: String): String =
                runCatching { ex.getCharSequence(key)?.toString()?.take(4000) ?: "" }.getOrDefault("")
            val dump = JSONObject()
            dump.put("dkey", sbn.packageName + "|" + sbn.id + "|" + (sbn.tag ?: ""))
            dump.put("pkg", sbn.packageName)
            dump.put("app", appLabel(sbn.packageName))
            dump.put("at", sbn.postTime)
            // When this capture (an arrival or an update) reached
            // the phone (1.4.294): postTime is the notification's
            // birth and stands still across updates, so the reader
            // judges an arrival's freshness by this stamp instead.
            dump.put("seen", System.currentTimeMillis())
            // A standing ticker — a foreground service's notice, a
            // player refreshing itself, an app "checking for
            // messages" — renews itself endlessly and its count
            // counts refreshes, not messages (Oscar's verdict on
            // the probe, 2026-12-20: the numbers were an
            // exaggeration and the register held no content he
            // wanted). The mark lets the ear skip the class whole:
            // tickers are registered, never read, never a chat.
            dump.put("ongoing", (n.flags and Notification.FLAG_ONGOING_EVENT) != 0)
            dump.put("nid", sbn.id)
            dump.put("tag", sbn.tag ?: "")
            dump.put("groupKey", sbn.groupKey ?: "")
            // The spec asked for sortKey too: it is not public API at
            // compileSdk 34 (CI runs 187/188, unresolved reference).
            // The notification's own key stands in its place — public
            // since API 20, stable per notification, and it encodes
            // package, id, tag and user in one string.
            dump.put("key", runCatching { sbn.key ?: "" }.getOrDefault(""))
            dump.put("channel", runCatching { n.channelId ?: "" }.getOrDefault(""))
            dump.put("shortcut", runCatching { n.shortcutId ?: "" }.getOrDefault(""))
            dump.put("category", n.category ?: "")
            dump.put("intentPkg", runCatching { n.contentIntent?.creatorPackage ?: "" }.getOrDefault(""))
            dump.put("title", cs(Notification.EXTRA_TITLE))
            dump.put("text", cs(Notification.EXTRA_TEXT))
            dump.put("bigText", cs(Notification.EXTRA_BIG_TEXT))
            dump.put("subText", cs(Notification.EXTRA_SUB_TEXT))
            dump.put("convTitle", cs(Notification.EXTRA_CONVERSATION_TITLE))
            dump.put("infoText", cs(Notification.EXTRA_INFO_TEXT))
            dump.put("groupConv", runCatching { ex.getBoolean(Notification.EXTRA_IS_GROUP_CONVERSATION, false) }.getOrDefault(false))
            // MessagingStyle: the sender of each message is the field
            // that names a person in chat apps — and the place a
            // conversation's own name would ride, if the app sends it.
            val senders = JSONArray()
            runCatching {
                @Suppress("DEPRECATION")
                val msgs = ex.getParcelableArray(Notification.EXTRA_MESSAGES)
                if (msgs != null) {
                    for (m in msgs) {
                        val b = m as? Bundle ?: continue
                        val sender = runCatching {
                            @Suppress("DEPRECATION")
                            (b.getParcelable("sender_person") as? Person)?.name?.toString()
                                ?: b.getCharSequence("sender")?.toString() ?: ""
                        }.getOrDefault("")
                        val text = runCatching { b.getCharSequence("text")?.toString()?.take(2000) ?: "" }.getOrDefault("")
                        if (sender.isNotEmpty() || text.isNotEmpty())
                            senders.put(JSONObject().put("sender", sender).put("text", text))
                    }
                }
            }
            dump.put("messages", senders)
            NotifStore.record(this, dump)
        }
    }

    private fun appLabel(pkg: String): String = runCatching {
        val pm = packageManager
        pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)).toString()
    }.getOrDefault(pkg)
}
