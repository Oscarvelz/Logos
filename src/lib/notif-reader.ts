/**
 * The notification ear's reader (1.4.294; rebuilt 1.4.296 by
 * Oscar's verdict on the live ear): the register made voice.
 *
 * A poll (2.5 s, the probe's own cadence) reads the shell's
 * register; what is new in a CHOSEN app and an UNMUTED stream is
 * delivered, oldest first, each message announced by its origin.
 * Nothing the ledger has never read passes in silence: the 294
 * freshness gate (a backlog older than 90 s entered silently when
 * the line stood off) let a friend's voice note go unheard, and
 * Oscar's word killed it — what the register holds is delivered
 * when the ear wakes, in both modes.
 *
 * The line (his switch, his meaning of 2026-12-20 14:05): ON,
 * each notification joins the PLAYER's queue as a track — the
 * copy queue adapted to notifications, as he ordered — titled
 * with its origin announcement, stepped through from the player
 * like any track. (The 294 design kept the register as its own
 * list and never touched that queue; he corrected it: the queue
 * he meant was always the player's.) OFF, each notification is
 * read as it arrives, as an interlude: a reading in course is
 * paused for the message and resumed after it — the page's
 * neural session and the clip player through their own doors,
 * and a DEVICE-voice session through the shell's own speaker
 * (NotifSpeaker), the page's pause door there being a full stop
 * (1.4.124).
 *
 * Completeness (1.4.296): the interlude synthesizes segment by
 * segment and joins the audio — the engines eat segments, and a
 * whole text handed over at once came back as its first five or
 * six seconds. A line whose words reduce to nothing still speaks
 * its announcement; a chosen app's real message is never silence.
 *
 * The bound, plainly: the reader lives while Logos is open or its
 * bubble is up. The register keeps everything either way; nothing
 * leaves the phone.
 */
import { createStore } from './store.ts'
import { settings } from './settings.ts'
import { detectLang, segmentText, speakable } from './text.ts'
import { ensureModel, synthesize } from '../engine/engine.ts'
import { concat, encodeWav } from './audio.ts'
import { listen, pause, resume, voiceFor } from '../player/listen.ts'
import { clipPlayer, onClipEnded, pauseClip, playClip, resumeClip } from '../player/clip.ts'
import { queueNotifArrival } from './bubble.ts'
import { announceText, inNotifApp, newSpeech, notifDroid, streamKey, streamKeysFor, streamName, TRUNCATED_LINE, type NotifDump, type SpokenMark } from './notif.ts'
import type { Lang } from './voices.ts'

export const notifReader = createStore<{ waiting: number; speaking: boolean; lastRoad: string }>({ waiting: 0, speaking: false, lastRoad: '' })

const LEDGER_KEY = 'logos.notifSpoken.v1'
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
    // The line's road (1.4.296; the governing switch corrected
    // in 1.4.298): the notification becomes a track in the
    // player's queue, and the ledger marks it delivered — the
    // queue owns it from here. The LINE alone governs: the first
    // design also asked for the panel's copy-queue switch, which
    // stood off on Oscar's phone, and no arrival ever joined.
    // queueNotifArrival turns the queue on itself, the Library
    // doors' courtesy. The track's text OPENS with its
    // announcement (1.4.298): the origin is heard before the
    // words, in every road and after every step.
    if (st.notifLine) {
      const announcement = announceText(d, name, st.uiLang)
      const text = [announcement, ...sp.lines, ...(sp.truncated ? [TRUNCATED_LINE[st.uiLang]] : [])].join('\n')
      queueNotifArrival(text, announcement)
      entry.sig = sp.mark.sig; entry.msgs = sp.mark.msgs; entry.attempts = 0
      notifReader.set({ waiting: 0, speaking: false, lastRoad: 'queue' })
      continue
    }
    items.push({ d, lines: sp.lines, truncated: sp.truncated, name, mark: sp.mark })
  }
  if (ledgerDirty) persistLedger()
  if (!items.length) return
  draining = true
  notifReader.set({ waiting: items.length, speaking: true, lastRoad: notifReader.get().lastRoad })
  try { await drain(items) } finally {
    draining = false
    notifReader.set({ waiting: 0, speaking: false, lastRoad: notifReader.get().lastRoad })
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
  const spoken = item.lines
    .map((line) => { const lang = detectLang(line).lang; return { text: speakable(line, lang), lang } })
    .filter((p) => p.text.trim())
  // A line whose words reduce to nothing (an emoji the table does
  // not name, pure punctuation) must not take the message silent
  // with it (1.4.296): when every line does, the announcement
  // alone still stands — a chosen app's message is never silence.
  parts.push(...spoken)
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
  notifReader.set({ waiting: notifReader.get().waiting, speaking: true, lastRoad: 'shell' })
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
 *  play it through the clip player, one part per clip, in order.
 *  Each part is synthesized SEGMENT BY SEGMENT and the audio
 *  joined (1.4.296): the engines eat segments, and a whole part
 *  handed over at once came back as its first seconds only — the
 *  cut Oscar heard. The Listen session has always read this way;
 *  the interlude now does too. */
async function sayViaClip(item: Item): Promise<boolean> {
  const parts = partsFor(item)
  const speed = settings.get().listenSpeed
  try { await ensureModel() } catch { return false }
  notifReader.set({ waiting: notifReader.get().waiting, speaking: true, lastRoad: 'clip' })
  for (const part of parts) {
    let blob: Blob
    try {
      const chunks: Float32Array[] = []
      let sampleRate = 0
      for (const seg of segmentText(part.text, part.lang)) {
        if (!seg.text.trim()) continue
        const r = await synthesize(seg.text, voiceFor(part.lang), speed)
        chunks.push(r.samples)
        sampleRate = r.sampleRate
      }
      if (!chunks.length || !sampleRate) return false
      blob = encodeWav(concat(chunks), sampleRate)
    } catch { return false }
    const key = `notif:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`
    const ended = waitClipEnd(key, Math.min(240_000, part.text.length * 110 + 25_000))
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
