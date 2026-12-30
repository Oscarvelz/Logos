/**
 * The notification ear's shared truths (1.4.294): the dump's shape,
 * the stream's identity, the name ladder and the dedupe — the pure
 * logic the Settings card and the reader both live by, kept apart
 * from both so a battery can judge it without a phone.
 *
 * The design's three roads (ESPEC, 2026-12-20) are decided HERE, at
 * runtime, from what each dump actually carries: a conversation
 * title that names the chat wins; a title that names the chat (the
 * way WhatsApp titles its chats) wins next; a lone sender names a
 * one-to-one; a name Oscar taught the stream covers the rest; and
 * where none of those stands, the announcement names the app alone
 * and says so by its shape. Nothing here invents a name.
 */

export type NotifDump = {
  dkey?: string
  app?: string; pkg?: string; at?: number; seen?: number; count?: number
  /** A standing ticker (1.4.294, Oscar's verdict): a foreground
   *  service's notice or a player refreshing itself. Registered,
   *  never read, never listed as a chat — its count counts
   *  refreshes, not messages. */
  ongoing?: boolean
  title?: string; convTitle?: string; text?: string; bigText?: string
  subText?: string; infoText?: string; tag?: string; groupKey?: string
  shortcut?: string; channel?: string; category?: string; intentPkg?: string
  groupConv?: boolean; messages?: { sender?: string; text?: string }[]
}

export type NotifCensus = { pkg: string; app?: string; at?: number; count?: number }

export type NotifDroid = {
  bubbleNotifAccess?: () => string
  bubbleOpenNotifAccess?: () => void
  bubbleA11yAccess?: () => string
  bubbleOpenA11yAccess?: () => void
  bubbleNotifDumps?: () => string
  bubbleNotifClear?: () => void
  bubbleNotifCensus?: () => string
  bubbleNotifSay?: (json: string) => void
  bubbleNotifSayState?: () => string
  bubbleAppIcon?: (pkg: string) => string
}

export const notifDroid = () => (window as unknown as { LogosAndroid?: NotifDroid }).LogosAndroid

export const inNotifApp = () => /LogosAndroid/.test(navigator.userAgent)

/** A stream's fingerprint: the app, then the steadiest identity the
 *  dump carries — its conversation shortcut first, then its group,
 *  then its tag, then the title it wears. Two chats that share all
 *  of those are one stream to the ear, and the card shows them so. */
export function streamKey(d: NotifDump): string {
  return `${d.pkg ?? ''}|${d.shortcut || d.groupKey || d.tag || d.title || ''}`
}

/**
 * The register's stream keys, judged together (Oscar's phone
 * evidence, 2026-12-20): a group key is a chat's identity only when
 * it is truly the chat's. Muse groups EVERY notification under one
 * aggregate section (`…:Aggregate_NormalNotificationSection`) — a
 * section, not a chat — and what actually separates its streams is
 * the channel: conversations on one, background runs («Muse is
 * working on your request») on another. So a group key that wears
 * the aggregate pattern, or that several distinct notifications of
 * the same app share, is no identity at all: the ladder falls
 * through it to the channel, then the tag, then the title. A key
 * can therefore change the day a second notification exposes a
 * group as an aggregate; a taught name under the old key is left
 * behind, and the card shows the stream under its new one.
 */
export function streamKeysFor(dumps: NotifDump[]): Map<string, string> {
  const sharers = new Map<string, Set<string>>()
  for (const d of dumps) {
    if (!d.groupKey) continue
    const gk = `${d.pkg ?? ''}|${d.groupKey}`
    if (!sharers.has(gk)) sharers.set(gk, new Set())
    sharers.get(gk)!.add(d.dkey ?? `${d.pkg ?? ''}|${d.at ?? 0}`)
  }
  const isAggregate = (d: NotifDump): boolean => {
    if (!d.groupKey) return false
    if (/aggregate/i.test(d.groupKey)) return true
    return (sharers.get(`${d.pkg ?? ''}|${d.groupKey}`)?.size ?? 0) > 1
  }
  const out = new Map<string, string>()
  for (const d of dumps) {
    const identity = d.shortcut
      || (d.groupKey && !isAggregate(d) ? d.groupKey : '')
      || d.channel
      || d.tag
      || d.title
      || ''
    out.set(d.dkey ?? `${d.pkg ?? ''}|${d.at ?? 0}`, `${d.pkg ?? ''}|${identity}`)
  }
  return out
}

/** The name the announcement speaks for this dump, or null when no
 *  field names the chat and Oscar has taught none — the app-only
 *  road, taken plainly. The taught name is looked up under the
 *  stream's register-judged key when the caller has one. */
export function streamName(d: NotifDump, taught: Record<string, string>, key?: string): string | null {
  const own = taught[key ?? streamKey(d)]
  if (own) return own
  const app = (d.app ?? '').trim()
  const conv = (d.convTitle ?? '').trim()
  if (conv && conv !== app) return conv
  const title = (d.title ?? '').trim()
  if (title && title !== app) return title
  const senders = new Set((d.messages ?? []).map((m) => (m.sender ?? '').trim()).filter(Boolean))
  if (senders.size === 1) return [...senders][0]
  return null
}

/** «Mensaje del chat <nombre>, en <app>.» — or, on the app-only
 *  road, «Mensaje de <app>.» The announcement is a house phrase: it
 *  is spoken in the UI's language, whatever the message's own. */
export function announceText(d: NotifDump, name: string | null, uiLang: 'en' | 'es'): string {
  const app = (d.app ?? '').trim() || (d.pkg ?? '')
  if (uiLang === 'es') return name ? `Mensaje del chat ${name}, en ${app}.` : `Mensaje de ${app}.`
  return name ? `Message from the chat ${name}, in ${app}.` : `Message from ${app}.`
}

export const TRUNCATED_LINE: Record<'en' | 'es', string> = {
  en: 'Message cut short by the notification.',
  es: 'Mensaje recortado por la notificación.',
}

/** The capture caps in the shell: a field that arrives AT its cap
 *  was likely cut there — the reader reads it and then says so. */
// The capture caps, paired with the shell's (1.4.296, Oscar: «no
// lee todo el mensaje»): the shell keeps 4,000 characters of a
// notification's text and 2,000 of each message — the 400/200 of
// the probe era cut his messages mid-word in the register itself.
// What an app previews short inside its own notification is that
// app's ceiling, not ours.
export const TEXT_CAP = 4000
export const MSG_CAP = 2000

/**
 * A body that is ONLY a count («3 new messages», «2 mensajes
 * nuevos», «5 messages from 2 chats») is a status, not a
 * message (Oscar's ruling, 2026-12-20, on the live ear: he
 * heard each of a friend's three messages, and after each one
 * the ear told him how many had accumulated — «estoy
 * interesado solo en los mensajes y quien lo envía. No en que
 * me digan cuántos se han acumulado»). WhatsApp posts that
 * count as its own summary notification beside the real one,
 * and every arrival rewrote it, so the plain road spoke it
 * again each time. A count-only body speaks nothing, on the
 * same doctrine as the standing ticker: registered, never
 * read. A real message that happens to read like a count
 * still arrives by the messages road above, untouched.
 */
const COUNT_ONLY: RegExp[] = [
  /^\d+\s+(new\s+)?(messages?|emails?|e-?mails?|notifications?)$/i,
  /^\d+\s+(messages?|emails?|notifications?)\s+from\s+\d+\s+chats?$/i,
  /^\d+\s+(mensajes?|correos?|notificaciones?)\s+(nuevos?|nuevas?)$/i,
  /^\d+\s+mensajes?\s+de\s+\d+\s+chats?$/i,
  /^you have\s+\d+\s+(new\s+)?(messages?|emails?|notifications?)$/i,
  /^tienes\s+\d+\s+(mensajes?|correos?|notificaciones?)\s+(nuevos?|nuevas?)$/i,
]

export function isCountOnly(text: string): boolean {
  const t = text.trim().replace(/\s+/g, ' ')
  return COUNT_ONLY.some((re) => re.test(t))
}

function sigOf(d: NotifDump): string {
  const raw = `${d.title ?? ''}\n${d.text ?? ''}\n${d.bigText ?? ''}`
  let h = 0
  for (let i = 0; i < raw.length; i++) h = ((h * 31) + raw.charCodeAt(i)) | 0
  return `${raw.length}:${h}`
}

/** The ledger's mark for one notification: the signature and the
 *  message count already spoken. Attempts toward a newer state are
 *  the reader's own bookkeeping, kept beside the mark, not in it. */
export type SpokenMark = { sig: string; msgs: number }

export type Speech = { lines: string[]; mark: SpokenMark; truncated: boolean }

/**
 * What of this dump has not been spoken yet, against the ledger's
 * mark for its notification. A MessagingStyle dump speaks only its
 * new tail — an update that merely re-counts the same conversation
 * speaks nothing — and each message keeps its sender's name when
 * the sender is not the chat itself. A plain dump speaks its title
 * and text when their signature has changed. The returned mark is
 * the dump's current state, spoken or not. Over both roads stands
 * the longest-text rule (1.4.308): the ear reads the longest text
 * the notification carries — the plain fields measured against
 * each other, and a lone chat-form message measured against
 * them, so a message the poster cut in one field is read whole
 * from the field that kept it.
 */
export function newSpeech(d: NotifDump, prev: SpokenMark | undefined, chatName: string | null): Speech {
  const msgs = d.messages ?? []
  // The longest text the notification carries (Oscar's ruling,
  // 2026-12-20, over his Muse notice: the ear read him the
  // short version of an incoming message, «no todo el
  // mensaje, como me gustaría»). The plain fields are measured
  // against each other, not preferred blind: the longer of
  // bigText and text is the plain body.
  const bt = (d.bigText ?? '').trim()
  const tx = (d.text ?? '').trim()
  const plainBody = bt.length >= tx.length ? bt : tx
  if (msgs.length > 0) {
    const seen = prev && prev.msgs <= msgs.length ? prev.msgs : 0
    const fresh = msgs.slice(seen)
    const freshTexts = fresh.map((m) => (m.text ?? '').trim()).filter(Boolean)
    // A lone message cut in chat form while a plain field kept
    // it whole: the notification in his screenshot wore a Reply
    // button (chat form) and its message died at 199 characters
    // mid-word, while the message itself ran 481. When the
    // notification carries ONE message in all and the plain
    // body carries that message and more besides, the fuller
    // self of the notification is the plain field — speak it,
    // with the mark carrying the message count so nothing
    // repeats. A real chat keeps its own road untouched,
    // tail included: the notif308 battery caught an early form
    // of this rule stealing a chat update whose long field
    // merely contained the new message's words, so the rule
    // stands on the notification's whole message count, never
    // on the fresh tail's.
    if (msgs.length === 1 && freshTexts.length === 1 && plainBody.length > freshTexts[0].length && plainBody.includes(freshTexts[0])) {
      const mark: SpokenMark = { sig: sigOf(d), msgs: msgs.length }
      if (prev && prev.sig === mark.sig && prev.msgs >= msgs.length) return { lines: [], mark, truncated: false }
      if (isCountOnly(plainBody)) return { lines: [], mark, truncated: false }
      const app = (d.app ?? '').trim()
      const title = (d.title ?? '').trim()
      const head = title && title !== app ? title : ''
      const text = head && plainBody !== head ? `${head}. ${plainBody}` : plainBody || head
      return { lines: text ? [text] : [], mark, truncated: plainBody.length >= TEXT_CAP }
    }
    const lines = fresh
      .map((m) => {
        const text = (m.text ?? '').trim()
        if (!text) return ''
        const sender = (m.sender ?? '').trim()
        return sender && sender !== chatName ? `${sender}: ${text}` : text
      })
      .filter(Boolean)
    const truncated = fresh.some((m) => (m.text ?? '').length >= MSG_CAP)
    return { lines, mark: { sig: sigOf(d), msgs: msgs.length }, truncated }
  }
  const mark: SpokenMark = { sig: sigOf(d), msgs: 0 }
  if (prev && prev.sig === mark.sig) return { lines: [], mark, truncated: false }
  const app = (d.app ?? '').trim()
  const title = (d.title ?? '').trim()
  const body = plainBody
  // The count fence (Oscar, 2026-12-20): a notification whose
  // payload is only the accumulated count speaks nothing —
  // neither the count alone nor the name wearing it.
  if (isCountOnly(body) || (!body && isCountOnly(title))) return { lines: [], mark, truncated: false }
  const head = title && title !== app ? title : ''
  const text = head && body && body !== head ? `${head}. ${body}` : body || head
  const truncated = body.length >= TEXT_CAP
  return { lines: text ? [text] : [], mark, truncated }
}

/** The picker page's search (1.4.295): the census narrowed by what
 *  he types, matched against the app's name and its package alike,
 *  so an app he knows by either name can be found. An empty query
 *  leaves the census whole, newest first as the shell keeps it. */
export function filterCensus(census: NotifCensus[], query: string): NotifCensus[] {
  const q = query.trim().toLowerCase()
  if (!q) return census
  return census.filter((c) => (c.app || '').toLowerCase().includes(q) || (c.pkg || '').toLowerCase().includes(q))
}

const iconCache = new Map<string, string>()

/** An app's icon as a data URL, asked of the shell once and kept
 *  (1.4.295). An empty string means no icon came; the picker stands
 *  a monogram in its place. */
export function appIcon(pkg: string): string {
  const hit = iconCache.get(pkg)
  if (hit !== undefined) return hit
  let raw = ''
  try { raw = notifDroid()?.bubbleAppIcon?.(pkg) ?? '' } catch { raw = '' }
  const url = raw ? `data:image/png;base64,${raw}` : ''
  iconCache.set(pkg, url)
  return url
}
