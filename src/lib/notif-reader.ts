/**
 * The notification ear's reader (1.4.294): the register made voice.
 *
 * A poll (2.5 s, the probe's own cadence) reads the shell's
 * register; what is new in a CHOSEN app and an UNMUTED stream is
 * spoken, oldest first, each message announced by its origin. The
 * Copy queue is never touched — the register is its own list, by
 * Oscar's law (2026-12-20 09:38).
 *
 * The line (his switch): ON, arrivals wait in the register and are
 * read in arrival order, the whole backlog included; OFF, only a
 * fresh arrival is read as it comes — an old backlog discovered
 * when the app wakes is entered in the ledger silently, never
 * kept waiting.
 *
 * A reading in course is paused for the message and resumed after
 * it: the page's neural session and the clip player through their
 * own doors. A DEVICE-voice session cannot be paused from the
 * page (its pause door here is a full stop, 1.4.124), so that
 * interlude is spoken by the shell's own speaker (NotifSpeaker),
 * which pauses and resumes the session in the shell.
 *
 * The bound, plainly: the reader lives while Logos is open or its
 * bubble is up. The register keeps everything either way; nothing
 * leaves the phone.
 */
import { createStore } from './store.ts'
import { settings } from './settings.ts'
import { detectLang, speakable } from './text.ts'
import { ensureModel, synthesize } from '../engine/engine.ts'
import { encodeWav } from './audio.ts'
import { listen, pause, resume, voiceFor } from '../player/listen.ts'
import { clipPlayer, onClipEnded, pauseClip, playClip, resumeClip } from '../player/clip.ts'
import { announceText, inNotifApp, newSpeech, notifDroid, streamKey, streamKeysFor, streamName, TRUNCATED_LINE, type NotifDump, type SpokenMark } from './notif.ts'
import type { Lang } from './voices.ts'

export const notifReader = createStore<{ waiting: number; speaking: boolean }>({ waiting: 0, speaking: false })

const LEDGER_KEY = 'logos.notifSpoken.v1'
const FRESH_MS = 90_000
const MAX_ATTEMPTS = 3

type LedgerEntry = SpokenMark & { attempts: number; forSig: string; forMsgs: number }
type Ledger = Record<string, LedgerEntry>

function loadLedger(): Ledger {
  try {
    const raw = JSON.parse(localStorage.getItem(LEDGER_KEY) ?? '{}') as Ledger
    return raw && typeof raw === 'object' ? raw : {}
  } catch { return {} }
}

let ledger: Ledger = loadLedger()

function persistLedger() {
  // The ledger is a memory, not an archive: the newest 200
  // notifications are plenty for a tail to be judged against.
  const keys = Object.keys(ledger)
  if (keys.length > 200) for (const k of keys.slice(0, keys.length - 200)) delete ledger[k]
  try { localStorage.setItem(LEDGER_KEY, JSON.stringify(ledger)) } catch { /* ignore */ }
}

type Item = { d: NotifDump; lines: string[]; truncated: boolean; name: string | null; mark: SpokenMark }

let started = false
let draining = false

export function startNotifReader() {
  if (started) return
  started = true
  const tick = () => { void runTick() }
  setInterval(tick, 2500)
  tick()
}

async function runTick() {
  if (draining) return
  const st = settings.get()
  if (!inNotifApp() || !st.notifListen || st.notifApps.length === 0) return
  const droid = notifDroid()
  if (!droid?.bubbleNotifDumps) return
  let dumps: NotifDump[] = []
  try { dumps = JSON.parse(droid.bubbleNotifDumps()) as NotifDump[] } catch { return }
  const items: Item[] = []
  let ledgerDirty = false
  const streamKeys = streamKeysFor(dumps)
  for (const d of [...dumps].reverse()) {
    const dkey = d.dkey || `${d.pkg ?? ''}|${d.at ?? 0}`
    if (!d.pkg || !st.notifApps.includes(d.pkg)) continue
    const skey = streamKeys.get(dkey) ?? streamKey(d)
    const prev = ledger[dkey]
    const name = streamName(d, st.notifStreamNames, skey)
    const sp = newSpeech(d, prev, name)
    // Attempts belong to the dump's current state: a state the
    // reader has never tried starts its count over.
    const entry: LedgerEntry = prev && prev.forSig === sp.mark.sig && prev.forMsgs === sp.mark.msgs
      ? prev
      : { sig: prev?.sig ?? '', msgs: prev?.msgs ?? 0, attempts: 0, forSig: sp.mark.sig, forMsgs: sp.mark.msgs }
    ledger[dkey] = entry
    ledgerDirty = true
    // A standing ticker is never read (Oscar's verdict): its count
    // counts refreshes, not messages, and its text is a status,
    // not content. The ledger walks past it in silence.
    if (d.ongoing) { entry.sig = sp.mark.sig; entry.msgs = sp.mark.msgs; continue }
    if (!sp.lines.length) { entry.sig = sp.mark.sig; entry.msgs = sp.mark.msgs; continue }
    if (st.notifMutedStreams.includes(skey)) { entry.sig = sp.mark.sig; entry.msgs = sp.mark.msgs; continue }
    const fresh = st.notifLine || (typeof d.seen === 'number' && Date.now() - d.seen < FRESH_MS)
    if (!fresh) { entry.sig = sp.mark.sig; entry.msgs = sp.mark.msgs; continue }
    items.push({ d, lines: sp.lines, truncated: sp.truncated, name, mark: sp.mark })
  }
  if (ledgerDirty) persistLedger()
  if (!items.length) return
  draining = true
  notifReader.set({ waiting: items.length, speaking: true })
  try { await drain(items) } finally {
    draining = false
    notifReader.set({ waiting: 0, speaking: false })
  }
}

async function drain(items: Item[]) {
  const ls = listen.get()
  const deviceRoad = ls.active && ls.mode === 'device' && ls.playing
  let pausedListen = false
  let pausedClip = false
  if (!deviceRoad) {
    if (ls.playing) { pause(); pausedListen = true }
    if (clipPlayer.get().playing) { pauseClip(); pausedClip = true }
  }
  for (const item of items) {
    notifReader.set({ waiting: Math.max(0, notifReader.get().waiting - 1), speaking: true })
    const ok = deviceRoad ? await sayViaShell(item) : await sayViaClip(item)
    const dkey = item.d.dkey || `${item.d.pkg ?? ''}|${item.d.at ?? 0}`
    const entry = ledger[dkey]
    if (entry) {
      if (ok || entry.attempts + 1 >= MAX_ATTEMPTS) { entry.sig = item.mark.sig; entry.msgs = item.mark.msgs; entry.attempts = 0 }
      else entry.attempts += 1
      persistLedger()
    }
  }
  if (pausedClip) resumeClip()
  if (pausedListen) {
    const now = listen.get()
    if (now.active && !now.finished && !now.playing) resume()
  }
}

type Part = { text: string; lang: Lang }

function partsFor(item: Item): Part[] {
  const uiLang = settings.get().uiLang
  const parts: Part[] = [{ text: announceText(item.d, item.name, uiLang), lang: uiLang }]
  for (const line of item.lines) {
    const lang = detectLang(line).lang
    parts.push({ text: speakable(line, lang), lang })
  }
  if (item.truncated) parts.push({ text: TRUNCATED_LINE[uiLang], lang: uiLang })
  return parts
}

/** The shell road: a device-voice session is sounding, and only
 *  the shell can pause it gently. The interlude is spoken there;
 *  this waits on its state door until it ends. */
async function sayViaShell(item: Item): Promise<boolean> {
  const droid = notifDroid()
  if (!droid?.bubbleNotifSay || !droid?.bubbleNotifSayState) return false
  const parts = partsFor(item)
  const chars = parts.reduce((n, p) => n + p.text.length, 0)
  try { droid.bubbleNotifSay(JSON.stringify(parts)) } catch { return false }
  const deadline = Date.now() + Math.min(240_000, chars * 110 + 30_000)
  await new Promise((r) => setTimeout(r, 350))
  while (Date.now() < deadline) {
    let state = 'idle'
    try { state = droid.bubbleNotifSayState() } catch { return true }
    if (state !== 'speaking') return true
    await new Promise((r) => setTimeout(r, 400))
  }
  return true
}

/** The page road: synthesize the interlude with his own voices and
 *  play it through the clip player, one part per clip, in order. */
async function sayViaClip(item: Item): Promise<boolean> {
  const parts = partsFor(item)
  const speed = settings.get().listenSpeed
  try { await ensureModel() } catch { return false }
  for (const part of parts) {
    let blob: Blob
    try {
      const r = await synthesize(part.text, voiceFor(part.lang), speed)
      blob = encodeWav(r.samples, r.sampleRate)
    } catch { return false }
    const key = `notif:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`
    const ended = waitClipEnd(key, Math.min(180_000, part.text.length * 110 + 25_000))
    await playClip(key, blob, { title: parts[0].text })
    await ended
  }
  return true
}

// One standing end-hook for the whole reader, dispatching to the
// wait of the clip that just ended.
const clipWaiters = new Map<string, () => void>()
onClipEnded((k) => {
  if (!k) return
  const r = clipWaiters.get(k)
  if (r) { clipWaiters.delete(k); r() }
})

function waitClipEnd(key: string, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => { clipWaiters.delete(key); resolve(false) }, timeoutMs)
    clipWaiters.set(key, () => { clearTimeout(timer); resolve(true) })
  })
}
