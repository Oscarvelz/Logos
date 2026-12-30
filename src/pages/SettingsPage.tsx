import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { exportBackup, importBackup, BackupImportError } from '../lib/backup.ts'
import { Bell, CalendarClock, Check, ChevronDown, ChevronLeft, ChevronRight, Cpu, Download, GraduationCap, HardDrive, History, Languages, ListOrdered, Loader2, Mic, Palette, PictureInPicture2, Plus, Search, SlidersHorizontal, Trash2, X } from 'lucide-react'
import { formatDuration } from '../lib/text.ts'
import { statsDays, summarizeStats, historyByMonth } from '../lib/listen-stats.ts'
import { useBackPage } from '../lib/backpage.ts'
import { t } from '../lib/i18n.ts'
import { useStore } from '../lib/store.ts'
import { settings, applyTheme, READER_SCALES, stepReaderScale, type Theme, type LegacyTheme } from '../lib/settings.ts'
import { bubbleSupported, bubbleNativeState, setBubble, openBubblePermission, type BubbleNativeState } from '../lib/bubble.ts'
import { keep } from '../engine/keep.ts'
import { engine, ensureModel, deleteModel, storageEstimate, POCKET_SIZE_MB, PHONON_SIZE_MB, modelCacheBytes } from '../engine/engine.ts'
import { formatBytes } from '../lib/audio.ts'
import { Range, Seg, Switch, toast, confirmAsk, confirmDelete, useMediaQuery } from '../components/ui.tsx'
import { endSession } from '../player/listen.ts'
import { PresentationsCard } from '../lib/presentation/presentation-index.tsx'
import { PresentationSearch } from '../lib/presentation-search.tsx'
import { launchPresentation } from '../lib/presentation-host.tsx'
import { pronEntries, savePronEntries, type PronEntry } from '../lib/pronounce.ts'

const VERSION = '1.4.317'

/** Running inside the Logos Android app (its WebView has no browser voices, and its storage is the app's own). */
const IN_APP = /LogosAndroid/.test(navigator.userAgent)

/** The notification ear's bridge (1.4.291; the filter's doors added
 *  1.4.294): the probe's dumps, the census and the system's grant
 *  live in the shell; the Settings card reads them through these
 *  doors. The types and the name ladder live in lib/notif.ts, where
 *  the reader shares them. */
import { appIcon, filterCensus, notifDroid, streamKey, streamKeysFor, streamName, type NotifCensus, type NotifDump } from '../lib/notif.ts'

/**
 * 1.4.62: one card per topic, each with its icon — Settings used to scatter
 * (a label floating over a card here, a bare list there). Now everything a
 * topic owns lives inside its card, under a header that says what it holds,
 * so the eye finds things by their icons.
 */
/** The library's safety net: export one file with the books, marks, dictionary
 * and settings; import it on a new phone and everything is home again. */
function BackupCard() {
  const [busy, setBusy] = useState('')
  const file = useRef<HTMLInputElement>(null)
  const run = async () => {
    setBusy('out')
    try { const r = await exportBackup(); const base = r.books === 1 ? t('Backup saved · 1 book inside') : t('Backup saved · {n} books inside', { n: r.books }); const leftOut = [r.skipped ? t('· {s} left out — their text is missing on this phone', { s: r.skipped }) : '', r.clipsSkipped ? t('· {s} Library items left out — their records are missing on this phone', { s: r.clipsSkipped }) : '', r.clipsNoAudio ? t('· {s} Library items left out — their audio is missing on this phone', { s: r.clipsNoAudio }) : '', r.clipsUnencoded ? t('· {s} Library items left out — their audio could not be written into the file', { s: r.clipsUnencoded }) : ''].filter(Boolean).join(' '); toast(leftOut ? `${base} ${leftOut}` : base) }
    catch { toast(t('The backup could not be made')) }
    setBusy('')
  }
  const onFile = async (f: File | undefined) => {
    if (!f) return
    setBusy('in')
    try {
      const r = await importBackup(f)
      const msg = r.books === 1 ? t('Restored · 1 book back on the shelf') : t('Restored · {n} books back on the shelf', { n: r.books })
      // The merge rule, reported where it fired (F7): a book, a
      // pronunciation or a draft this phone kept over the backup's
      // older state is named in the toast, never silently kept.
      const notes: string[] = []
      if (r.keptNewer === 1) notes.push(t('1 book was already further along on this phone — its place was kept'))
      else if (r.keptNewer > 1) notes.push(t('{k} books were already further along on this phone — their places were kept', { k: r.keptNewer }))
      if (r.pronKept === 1) notes.push(t('1 pronunciation kept this phone’s newer reading'))
      else if (r.pronKept > 1) notes.push(t('{k} pronunciations kept this phone’s newer readings', { k: r.pronKept }))
      if (r.draft === 'kept') notes.push(t('The Listen text on this phone was kept — the backup’s draft did not replace it'))
      // Every stage speaks (R2-T5-3): the clips and marks that landed
      // were computed but never told, and a book the deletion record
      // suppressed was skipped with no count anywhere — a reader
      // re-importing an old file to fetch a deleted book back heard
      // only the restored count and none of the reason.
      if (r.skippedDeleted === 1) notes.push(t('1 book in the file was not restored — it stands deleted'))
      else if (r.skippedDeleted > 1) notes.push(t('{k} books in the file were not restored — they stand deleted', { k: r.skippedDeleted }))
      if (r.clips === 1) notes.push(t('1 Library item came with it'))
      else if (r.clips > 1) notes.push(t('{n} Library items came with it', { n: r.clips }))
      if (r.marks === 1) notes.push(t('1 mark landed'))
      else if (r.marks > 1) notes.push(t('{n} marks landed', { n: r.marks }))
      // Room at the cap is made by pushing the phone's own oldest
      // marks out — a loss this import caused, told like every other
      // (cure R3-T5-5).
      if (r.marksEvicted === 1) notes.push(t('1 of this phone’s marks was pushed out to make room — the list keeps the newest 120'))
      else if (r.marksEvicted > 1) notes.push(t('{n} of this phone’s marks were pushed out to make room — the list keeps the newest 120', { n: r.marksEvicted }))
      // The withheld reason is the case that actually happened: a
      // list of ghosts, or a list that was simply empty — the empty
      // case is stated as the safety rule it is, never as ghosts
      // (cure R3-T5-7).
      if (r.favoritesKept) notes.push(r.favoritesKeptReason === 'empty' ? t('Your favorites were kept — the backup’s list was empty, and an empty list never clears this phone’s stars') : t('Your favorites were kept — the backup’s list named voices this phone no longer has'))
      toast(notes.length ? `${msg} · ${notes.join(' · ')}` : msg)
    }
    // A BackupImportError carries its true reason (a damaged book, a
    // newer-version file, a restore that stopped and rolled back) —
    // it is shown as written; only an unexpected failure falls back
    // to the generic line (F6).
    catch (e) { toast(e instanceof BackupImportError ? e.message : t('That file is not a Logos backup')) }
    setBusy('')
    if (file.current) file.current.value = ''
  }
  return (
    <SetCard present="set-backup" icon={<HardDrive size={19} />} title={t('Backup')} sub={t('Your books, marks, dictionary and settings in one file')}>
      <div className="set-actions">
        <button className="btn" data-present="set-backup-export" onClick={() => void run()} disabled={!!busy}>{busy === 'out' ? <Loader2 size={15} className="spin" /> : <Download size={15} />} {t('Export backup')}</button>
        <button className="btn ghost" data-present="set-backup-import" onClick={() => file.current?.click()} disabled={!!busy}>{busy === 'in' ? <Loader2 size={15} className="spin" /> : <Plus size={15} />} {t('Import backup')}</button>
        <input ref={file} type="file" accept=".json,application/json" hidden onChange={(e) => void onFile(e.target.files?.[0])} />
      </div>
      <p className="muted small" style={{ margin: '8px 0 0' }}>{t('Your Library clips are inside too — the saved texts and the audio alike. Importing fills in what this phone is missing — it never rewinds a book you have read further here.')}</p>
    </SetCard>
  )
}

function SetCard({ icon, title, sub, children, defaultOpen, present }: { icon: ReactNode; title: string; sub: string; children: ReactNode; defaultOpen?: boolean; present?: string }) {
  // The cards fold (Oscar, 2026-11-10): a Settings page that opens as
  // a tidy index of headers, each unfolding at a tap. The voice
  // engine's card arrives open only while it still has something to
  // ask of him — a download to offer, a progress to watch, an error
  // to answer; once the model is downloaded it presents folded
  // like every other card (Oscar, 2026-11-14).
  const [open, setOpen] = useState(!!defaultOpen)
  return (
    <div className={"card set-card" + (open ? " open" : "")} data-present={present}>
      <button className="set-card-h" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <span className="set-ic">{icon}</span>
        <div className="grow">
          <div className="set-card-t">{title}</div>
          <div className="set-card-s">{sub}</div>
        </div>
        <ChevronDown size={18} className="set-chev" />
      </button>
      <div className={"set-fold" + (open ? " open" : "")}>
        <div className="set-fold-in">{children}</div>
      </div>
    </div>
  )
}

/** A Settings cluster (the house pattern, born in Vela, consecrated
 *  by Oscar 2026-11-15): a sunken tray grouping the cards by
 *  territory — the user's mind, not the machinery. The cards inside
 *  keep their content, anchors and order within the tray; the tray
 *  itself is painted from the active theme's tokens under the
 *  Calibration Law (one tone under the page, the 1px edge stack). */
function SetCluster({ name, line, tray, children }: { name: string; line: string; tray?: string; children: ReactNode }) {
  return (
    <div className="set-cluster" data-tray={tray}>
      <div className="set-cluster-h">
        <div className="set-cluster-name">{name}</div>
        <div className="set-cluster-line">{line}</div>
      </div>
      {children}
    </div>
  )
}

/** Open a Settings card where it lives and scroll it into view —
 *  the search's landing, shared by both layouts. */
function landOnCard(anchor: string) {
  const root = document.querySelector(`[data-present="${anchor}"]`)
  if (!root) return
  const head = root.querySelector<HTMLElement>('.set-card-h[aria-expanded="false"]')
  if (head) head.click()
  window.setTimeout(() => root.scrollIntoView({ block: 'start', behavior: 'smooth' }), 60)
  window.setTimeout(() => root.scrollIntoView({ block: 'start', behavior: 'smooth' }), 480)
}

// ── The Settings search (1.4.177, Oscar) ────────────────────────
// A general search at the very top of the page, in the same field
// grammar as the lesson search — which in this same wave moved
// inside Presentations, at his word: a search lives with what it
// searches. A result here names its card; tapping it opens that
// card where it lives and scrolls it into view. The search opens
// the result's home; it never paints a copy of the setting here.
// Honesty rule for this index (M-30 cure, 2026-11-15): every entry's
// title and sub are the target card's OWN title and sub, copied
// verbatim, and every anchor is a data-present id that exists on
// this page — an entry that names a section differently than the
// section names itself, or lands nowhere, is a lie the search tells
// at the top of the page. `keys` names the ROWS inside the card, so
// a search for a control ("transparency", "storage", "reader") finds
// the card that holds it; those three words provably found nothing
// before this cure, against controls sitting one fold away.
const SETTING_INDEX: { anchor: string; title: string; sub: string; keys: string }[] = [
  { anchor: 'set-neural', title: 'Neural voice', sub: 'The reading voice — it lives on this device, downloads once, then works offline.', keys: 'voice engine download model storage protect protected cleanup delete offline voz neuronal descargar motor almacenamiento proteger' },
  { anchor: 'set-pron', title: 'Pronunciation', sub: 'Words said your way — names, places, terms of art.', keys: 'pronounce names words say dictionary say it your way pronunciación nombres palabras diccionario' },
  { anchor: 'set-playback', title: 'Playback', sub: 'How listening feels, sentence by sentence.', keys: 'speed pause highlight jump seconds reader text size word timing reproducción velocidad pausa saltos lector texto' },
  { anchor: 'set-bubble', title: 'Floating player', sub: 'A small λ that floats over your other apps.', keys: 'bubble floating overlay size transparency opacity alpha panel clipboard dim idle burbuja flotante reproductor tamaño transparencia opacidad portapapeles' },
  { anchor: 'set-card-appearance', title: 'Appearance', sub: 'The light of the room.', keys: 'theme dark light system legacy mode tron cyberpunk apariencia tema oscuro claro' },
  { anchor: 'set-card-language', title: 'Language', sub: 'The app’s own words — everything on screen.', keys: 'english español spanish idioma lenguaje inglés' },
  { anchor: 'set-presentations', title: 'Presentations', sub: 'Learn the whole app, guided, at your pace', keys: 'lessons tour guided learn presentaciones lecciones aprender guía' },
  { anchor: 'set-backup', title: 'Backup', sub: 'Your books, marks, dictionary and settings in one file', keys: 'export import file copy clips library copia respaldo exportar importar archivo biblioteca' },
  { anchor: 'set-about', title: 'About Logos', sub: 'Version {v} · private, on-device text-to-speech', keys: 'version about acerca versión' },
]

function SettingsSearch({ onLand }: { onLand?: (anchor: string) => void }) {
  const [query, setQuery] = useState('')
  const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  const hits = useMemo(() => {
    const terms = norm(query).split(/\s+/).filter((x) => x.length >= 2)
    if (!terms.length) return []
    return SETTING_INDEX.filter((e) => {
      const hay = norm(`${e.title} ${e.sub} ${e.keys} ${t(e.title)} ${t(e.sub, { v: VERSION })}`)
      return terms.every((term) => hay.includes(term))
    })
  }, [query])
  const land = (anchor: string) => {
    setQuery('')
    // In the list-detail layout the page first selects the tray that
    // owns the card (an unselected tray is not displayed), then the
    // shared landing opens and scrolls to it.
    if (onLand) { onLand(anchor); return }
    landOnCard(anchor)
  }
  return (
    <div className="set-search">
      <div className="field-label"><span>{t('Search settings')}</span></div>
      <input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={t('Try “voice”, “bubble”, “backup”…')}
        aria-label={t('Search settings')}
        style={{ width: '100%', height: 48, borderRadius: 14, border: '1px solid var(--line)', background: 'var(--surface)', padding: '0 14px', outline: 'none' }}
      />
      {query.trim().length >= 2 && hits.length === 0 && (
        <p className="muted small" style={{ margin: '10px 4px 0' }}>{t('Nothing in Settings matches that yet.')}</p>
      )}
      {hits.map((e) => (
        <button key={e.anchor} className="set-search-hit" onClick={() => land(e.anchor)}>
          <span className="grow" style={{ minWidth: 0 }}>
            <span style={{ fontWeight: 650, display: 'block' }}>{t(e.title)}</span>
            <span className="muted small" style={{ display: 'block' }}>{t(e.sub, { v: VERSION })}</span>
          </span>
          <ChevronRight size={17} className="set-chev" />
        </button>
      ))}
    </div>
  )
}

export function SettingsPage() {
  const st = useStore(settings)
  const stats = summarizeStats(statsDays(), new Date())
  const e = useStore(engine)
  const [usage, setUsage] = useState<{ quota: number; usage: number } | null>(null)
  const [persisted, setPersisted] = useState<boolean | null>(null)
  const kn = useStore(keep)
  const [modelBytes, setModelBytes] = useState(0)
  const refresh = () => { void storageEstimate().then(setUsage); void modelCacheBytes().then(setModelBytes) }
  useEffect(() => {
    refresh()
    void navigator.storage?.persisted?.().then(setPersisted)
    // The model is written to the cache just after it reports ready.
    const t = e.status === 'ready' ? setTimeout(refresh, 6000) : 0
    return () => clearTimeout(t)
  }, [e.status])

  const warming = e.status === 'loading' && e.phase === 'warm'

  // The floating bubble's native truth (permission + service), refreshed while
  // this page is open so returning from the system's permission screen lands.
  // 1.4.64: the switch answers the finger instantly (optimistic) instead of
  // waiting for the next poll to agree, and the poll only re-renders on change.
  const [bState, setBState] = useState<BubbleNativeState | null>(null)
  const [bubbleUi, setBubbleUi] = useState<boolean | null>(null)
  useEffect(() => {
    if (!bubbleSupported()) return
    const tick = () => {
      const n = bubbleNativeState()
      setBState((p) => (JSON.stringify(p) === JSON.stringify(n) ? p : n))
    }
    tick()
    const iv = setInterval(tick, 1200)
    document.addEventListener('visibilitychange', tick)
    return () => { clearInterval(iv); document.removeEventListener('visibilitychange', tick) }
  }, [])
  useEffect(() => {
    if (bubbleUi !== null && bState && bState.running === bubbleUi) setBubbleUi(null)
  }, [bState, bubbleUi])
  // The notification ear's card (1.4.291): the probe's truths live in
  // the shell — whether Android's grant stands, and the dumps the
  // listener recorded — so the card polls them while it stands open.
  const [notifGranted, setNotifGranted] = useState<boolean | null>(null)
  const [a11yGranted, setA11yGranted] = useState<boolean | null>(null)
  const [notifDumps, setNotifDumps] = useState<NotifDump[]>([])
  const [notifCensus, setNotifCensus] = useState<NotifCensus[]>([])
  // Each dump folds (Oscar, 2026-12-20): the list shows one header
  // per notification, and its fields deploy only on its tap — no
  // endless rows of data standing open.
  const [notifOpen, setNotifOpen] = useState<Record<string, boolean>>({})
  // The stream being named (the learning mode): its key, and the
  // name as typed, saved on its Save.
  const [streamEdit, setStreamEdit] = useState<string | null>(null)
  const [streamDraft, setStreamDraft] = useState('')
  // The app picker's own page (1.4.295, Oscar): the card's endless
  // list became a row that opens it; its search narrows the census.
  const [appPickerOpen, setAppPickerOpen] = useState(false)
  const [registerOpen, setRegisterOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  // Each separate page owns its back key (1.4.304, Oscar's
  // general law): back folds the page and lands exactly where
  // it was opened from, never walks off to another surface.
  const closeAppPicker = useBackPage(appPickerOpen, () => setAppPickerOpen(false))
  const closeRegister = useBackPage(registerOpen, () => setRegisterOpen(false))
  const closeHistory = useBackPage(historyOpen, () => setHistoryOpen(false))
  const [yearFold, setYearFold] = useState<Record<number, boolean>>({})
  const [appQuery, setAppQuery] = useState('')
  useEffect(() => {
    if (!IN_APP) return
    const pull = () => {
      const d = notifDroid()
      try { if (d?.bubbleNotifAccess) setNotifGranted(JSON.parse(d.bubbleNotifAccess()).granted === true) } catch { /* ignore */ }
      try { if (d?.bubbleA11yAccess) setA11yGranted(JSON.parse(d.bubbleA11yAccess()).granted === true) } catch { /* ignore */ }
      try { if (d?.bubbleNotifDumps) setNotifDumps(JSON.parse(d.bubbleNotifDumps()) as NotifDump[]) } catch { /* ignore */ }
      try { if (d?.bubbleNotifCensus) setNotifCensus(JSON.parse(d.bubbleNotifCensus()) as NotifCensus[]) } catch { /* ignore */ }
    }
    pull()
    const iv = setInterval(pull, 2500)
    return () => clearInterval(iv)
  }, [])
  // The register's streams (1.4.294): one per fingerprint, newest
  // first (the dumps arrive newest first, so the first sighting of
  // a key is its latest shape).
  const notifStreams = useMemo(() => {
    const keys = streamKeysFor(notifDumps)
    const byKey = new Map<string, NotifDump>()
    for (const d of notifDumps) { if (d.ongoing) continue; const k = keys.get(d.dkey ?? `${d.pkg ?? ''}|${d.at ?? 0}`) ?? streamKey(d); if (!byKey.has(k)) byKey.set(k, d) }
    return [...byKey.entries()].map(([key, d]) => ({ key, d, name: streamName(d, st.notifStreamNames, key) }))
  }, [notifDumps, st.notifStreamNames])
  const [pron, setPron] = useState<PronEntry[]>(() => pronEntries())
  const [pFrom, setPFrom] = useState('')
  const [pTo, setPTo] = useState('')
  const [pLang, setPLang] = useState<'en' | 'es'>(() => settings.get().uiLang)
  // 1.4.290 (Oscar's orders): the entries list folds away, and tapping
  // an entry loads it into the form to be edited in place — no more
  // delete-and-retype. pEdit is the index being edited; pLangTouched
  // records whether the language Seg was touched during the edit, so
  // an unscoped entry (both languages) keeps its scope unless Oscar
  // himself changes it.
  const [pronOpen, setPronOpen] = useState(false)
  const [pEdit, setPEdit] = useState<number | null>(null)
  const [pLangTouched, setPLangTouched] = useState(false)
  const savePron = (list: PronEntry[]) => { setPron(list); savePronEntries(list) }
  const clearPronForm = () => { setPEdit(null); setPFrom(''); setPTo(''); setPLangTouched(false) }
  const startPronEdit = (e: PronEntry, i: number) => {
    setPEdit(i); setPFrom(e.from); setPTo(e.to)
    setPLang(e.lang ?? settings.get().uiLang); setPLangTouched(false)
  }
  const savePronForm = () => {
    const from = pFrom.trim()
    const to = pTo.trim()
    if (!from || !to) return
    if (pEdit !== null && pron[pEdit]) {
      // Editing replaces the entry where it stands; any OTHER entry
      // for the same word in the same language gives way, exactly as
      // when adding (R3-T7-1's replace rule).
      const lang = pLangTouched ? pLang : pron[pEdit].lang
      savePron(pron.map((x, idx) => (idx === pEdit ? { from, to, lang } : x))
        .filter((x, idx) => idx === pEdit || !(x.from.toLowerCase() === from.toLowerCase() && x.lang === lang)))
      clearPronForm()
      toast(t('“{from}” will be read as “{to}”', { from, to }))
      return
    }
    // An entry is born WITH its language (R3-T7-1), and adding one
    // replaces only the entry for the same word in the SAME language.
    // The old filter keyed on the word alone: adding an English
    // reading silently deleted the word's Spanish twin and left a
    // single unscoped entry behind — which then fired in both
    // languages (R3-T7-3), so "pan" fixed for English rewrote the
    // Spanish for bread. The language is chosen in the form below,
    // starting from the app's own language.
    savePron([...pron.filter((x) => !(x.from.toLowerCase() === from.toLowerCase() && x.lang === pLang)), { from, to, lang: pLang }])
    setPFrom(''); setPTo('')
    toast(t('“{from}” will be read as “{to}”', { from, to }))
  }

  // 1.4.246 — Settings as list-detail at the two-pane tier (the pane
  // system's last restructure, Oscar's direction A): the five trays
  // become the list, the chosen tray's cards the detail. Below the
  // tier the page keeps its tray masonry exactly as it was. The
  // trays never unmount — the unselected ones are simply not
  // displayed — so every card keeps its state and its anchor.
  const wideLd = useMediaQuery('(min-width: 1200px)')
  const [tray, setTray] = useState('voice')
  const TRAYS: { id: string; name: string; line: string; icon: ReactNode }[] = [
    { id: 'voice', name: t('The voice'), line: t('The voice that reads to you, and how it says your words.'), icon: <Mic size={19} /> },
    { id: 'listening', name: t('Listening'), line: t('How listening feels — here, and floating over your other apps.'), icon: <SlidersHorizontal size={19} /> },
    { id: 'screen', name: t('The screen'), line: t('How Logos looks, and the language it speaks.'), icon: <Palette size={19} /> },
    { id: 'learn', name: t('Learn'), line: t('Guided lessons that walk the whole app with you.'), icon: <GraduationCap size={19} /> },
    { id: 'data', name: t('Your data'), line: t('Your whole library in one file — out, and back in.'), icon: <HardDrive size={19} /> },
  ]
  const TRAY_OF: Record<string, string> = {
    'set-neural': 'voice', 'set-pron': 'voice',
    'set-playback': 'listening', 'set-bubble': 'listening',
    'set-card-appearance': 'screen', 'set-card-language': 'screen',
    'set-presentations': 'learn',
    'set-backup': 'data', 'set-about': 'data',
  }
  const searchLand = (anchor: string) => {
    const owner = TRAY_OF[anchor]
    if (owner) setTray(owner)
    window.setTimeout(() => landOnCard(anchor), 90)
  }

  return (
    <div className="page settings-page" data-ld={wideLd ? tray : undefined}>
      <div className="page-head" data-present="set-page-head">
        <div>
          <h1 className="page-title">{t('Settings')}</h1>
          <p className="page-sub">{t('Everything runs on this device. No account, no cloud.')}</p>
        </div>
      </div>

      <SettingsSearch onLand={wideLd ? searchLand : undefined} />

      {wideLd && (
        <nav className="set-ld-nav" aria-label={t('Settings')}>
          {TRAYS.map((tr) => (
            <button key={tr.id} className={`set-ld-row ${tray === tr.id ? 'on' : ''}`} onClick={() => setTray(tr.id)} aria-pressed={tray === tr.id}>
              <span className="set-ic">{tr.icon}</span>
              <span className="grow" style={{ minWidth: 0 }}>
                <span className="set-ld-name">{tr.name}</span>
                <span className="set-ld-line">{tr.line}</span>
              </span>
            </button>
          ))}
        </nav>
      )}

      <div className="set-cols">
      <SetCluster name={t('The voice')} line={t('The voice that reads to you, and how it says your words.')} tray="voice">
      <section className="set-group">
      <SetCard present="set-neural" defaultOpen={e.status === 'loading' || e.status === 'error' || (e.status !== 'ready' && !e.cached)} icon={<Cpu size={19} />} title={t('Neural voice')} sub={t('The reading voice — it lives on this device, downloads once, then works offline.')}>
      <div className="engine-card stack">
        <div className="row between" data-present="set-neural-status">
          <div>
            <div className="big">{e.status === 'ready' || warming ? t('Ready') : e.status === 'loading' ? t('Downloading') : e.status === 'error' ? t('Needs attention') : e.cached ? t('Downloaded') : t('Not downloaded')}</div>
            <div className="muted small" style={{ marginTop: 4 }}>
              {warming
                ? t('On this device · loading into memory in the background')
                : e.status === 'ready'
                  ? `${e.kind === 'phonon' ? 'Phonon by Gradium' : 'PocketTTS by Kyutai'} · ${t(e.lang === 'es' ? 'Spanish' : 'English')}${e.lastRtf ? t(' · {x}× real-time', { x: (1 / e.lastRtf).toFixed(1) }) : ''}`
                  : e.kind === 'phonon'
                    ? t('Phonon by Gradium · ~{n} MB for English and Spanish, then offline', { n: PHONON_SIZE_MB })
                    : t('PocketTTS by Kyutai · ~{n} MB per language, then offline', { n: POCKET_SIZE_MB })}
            </div>
          </div>
        </div>
        {e.status === 'loading' && !warming && (
          <div data-present="set-neural-meter">
            <div className="meter"><i style={{ width: `${Math.round(e.progress * 100)}%` }} /></div>
            <div className="row between small muted mono" style={{ marginTop: 6 }}><span>{t('{a} of {b}', { a: formatBytes(e.loaded), b: e.total ? formatBytes(e.total) : '…' })}</span><span>{Math.round(e.progress * 100)}%</span></div>
          </div>
        )}
        {e.status === 'error' && <div className="error-note" data-present="set-neural-error">{e.error}</div>}
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          {e.status !== 'ready' && !warming && (
            <button className="btn primary" data-present="set-neural-download" onClick={() => ensureModel().then(() => toast(t('Neural voice ready — works offline now'))).catch((err) => toast((err as Error).message))} disabled={e.status === 'loading'}>
              {e.status === 'loading' ? <Loader2 size={18} className="spin" /> : <Download size={18} />} {e.cached ? t('Load now') : t('Download now')}
            </button>
          )}
          <button className="btn danger" data-present="set-neural-delete" onClick={async () => { if (!await confirmDelete(t('Delete the model?'), t('The downloaded neural voice will be removed from this device. You can download it again whenever you want.'))) return; endSession(); await deleteModel(); refresh(); toast(t('Voice model removed from this device')) }} disabled={e.status === 'loading' || (!modelBytes && !e.cached)}>
            <Trash2 size={18} /> {t('Delete model')}
          </button>
        </div>
      </div>
      <div className="set-div" />
      <div className="list">
        <div className="list-row" data-present="set-storage-row">
          <HardDrive size={20} className="muted" />
          <div className="grow">
            <div className="t">{t('Storage')}</div>
            <div className="d" data-present="set-storage-note">{t('Voice models {x}', { x: formatBytes(modelBytes) })}{usage?.quota ? t(' · {u} of {q} used', { u: formatBytes(usage.usage), q: formatBytes(usage.quota) }) : ''}</div>
            {IN_APP ? <div className="d" data-present="set-storage-protect">{t('Kept inside the Logos app. Only clearing Logos’s own data removes it.')}</div>
              : persisted !== null && <div className="d" data-present="set-storage-protect">{persisted ? t('Protected from automatic cleanup') : t('Not protected: the phone may clear the voice')}</div>}
            {kn.notes.map((n) => <div key={`${n.engine}.${n.lang}`} className="d" style={{ color: 'var(--accent)' }}>{n.kind === 'cleared'
              ? t('The phone cleared the saved {eng} voice (noticed {when}).', { eng: n.engine === 'pocket' ? 'Pocket' : 'Phonon', when: new Date(n.at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) })
              : t('The {eng} voice loaded but couldn’t be saved on this phone.', { eng: n.engine === 'pocket' ? 'Pocket' : 'Phonon' })}</div>)}
          </div>
          {!IN_APP && persisted === false && <button className="btn sm" onClick={async () => { const ok = await navigator.storage?.persist?.(); setPersisted(Boolean(ok)); toast(ok ? t('Storage protected from automatic cleanup') : t('The browser declined — install the app to keep storage')) }}>{t('Protect')}</button>}
        </div>
        <div className="list-row" data-present="set-auto-download">
          <div className="grow"><div className="t">{t('Download on first play')}</div><div className="d">{t('Fetch the neural voice automatically the first time you press play.')}</div></div>
          <Switch label={t('Download on first play')} on={st.autoDownload} onChange={(v) => settings.set({ autoDownload: v })} />
        </div>
        {!IN_APP && (
        <div className="list-row" data-present="set-device-bridge">
          <div className="grow"><div className="t">{t('Device voice bridge')}</div><div className="d">{t('Speak instantly with your phone’s built-in voice while the neural model downloads.')}</div></div>
          <Switch label={t('Device voice bridge')} on={st.deviceFallback} onChange={(v) => settings.set({ deviceFallback: v })} />
        </div>
        )}
      </div>
      </SetCard>
      </section>
      <section className="set-group">
      <SetCard present="set-pron" icon={<Mic size={19} />} title={t('Pronunciation')} sub={t('Words said your way — names, places, terms of art.')}>
      <div className="list">
        <div className="list-row col">
          <div className="grow"><div className="t">{t('Say it your way')}</div><div className="d" data-present="set-pron-scope">{t('Applies to listening and to exported audio, in every book — each entry in the language you give it. Codes, links and emojis are named, not spelled out; your entry for an emoji wins over its built-in name.')}</div></div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 10 }}>
            <input className="text-input" data-present="set-pron-from" style={{ height: 44, width: '100%' }} placeholder={t('Word in the book')} value={pFrom} onChange={(e) => setPFrom(e.target.value)} />
            <div className="row" style={{ gap: 8, alignItems: 'center' }}>
              <span className="d">{t('Language')}</span>
              <Seg present="set-pron-lang" presentLang={st.uiLang} value={pLang} label={t('Language')} onChange={(v: 'en' | 'es') => { setPLang(v); setPLangTouched(true) }} options={[{ value: 'en', label: 'English' }, { value: 'es', label: 'Español' }]} />
            </div>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <input className="text-input" data-present="set-pron-to" style={{ height: 44, flex: '1 1 160px', width: 'auto' }} placeholder={t('Say it as')} value={pTo} onChange={(e) => setPTo(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') savePronForm() }} />
              <button className="btn primary" data-present="set-pron-add" onClick={savePronForm} disabled={!pFrom.trim() || !pTo.trim()}>{pEdit !== null ? <Check size={17} /> : <Plus size={17} />} {pEdit !== null ? t('Save changes') : t('Add')}</button>
              {pEdit !== null && <button className="btn ghost" onClick={clearPronForm}>{t('Cancel')}</button>}
            </div>
          </div>
        </div>
        {pron.length > 0 && (
          <div className="list-row" onClick={() => setPronOpen(!pronOpen)} style={{ cursor: 'pointer' }}>
            <div className="grow"><div className="t">{t('Dictionary')}</div><div className="d">{t('{n} entries — tap one to edit it', { n: pron.length })}</div></div>
            {pronOpen ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
          </div>
        )}
        {pronOpen && pron.map((e, i) => (
          <div className="list-row" data-present="set-pron-entry" key={`${e.from.toLowerCase()}|${e.lang ?? 'all'}|${i}`} onClick={() => startPronEdit(e, i)} style={{ cursor: 'pointer' }}>
            <div className="grow"><div className="t" style={pEdit === i ? { color: 'var(--accent)' } : undefined}>{e.from}</div><div className="d">{t('read as “{to}”', { to: e.to })} · {e.lang ? t(e.lang === 'es' ? 'Spanish' : 'English') : t('Both languages')}</div></div>
            <button className="btn sm ghost" data-present="set-pron-remove" aria-label={t('Remove {from}', { from: e.from })} onClick={(ev) => { ev.stopPropagation(); if (pEdit === i) clearPronForm(); else if (pEdit !== null && i < pEdit) setPEdit(pEdit - 1); savePron(pron.filter((x) => x !== e)) }}><X size={16} /></button>
          </div>
        ))}
      </div>
      </SetCard>
      </section>
      </SetCluster>
      <SetCluster name={t('Listening')} line={t('How listening feels — here, and floating over your other apps.')} tray="listening">
      <section className="set-group">
      <SetCard present="set-playback" icon={<SlidersHorizontal size={19} />} title={t('Playback')} sub={t('How listening feels, sentence by sentence.')}>
      <div className="list">
        <div className="list-row col" data-present="set-speed">
          <div className="row between"><div className="t">{t('Listening speed')}</div><span className="mono muted">{st.listenSpeed.toFixed(2)}×</span></div>
          <Range guarded label={t('Listening speed')} min={0.5} max={2.5} step={0.05} value={st.listenSpeed} onChange={(v) => settings.set({ listenSpeed: v })} />
        </div>
        <div className="list-row" data-present="set-mix-audio">
          <div className="grow"><div className="t">{t('Mix with other audio')}</div><div className="d">{t('On: your music and other apps keep sounding while Logos reads; nothing pauses for the other.')}</div></div>
          <Switch label={t('Mix with other audio')} on={st.mixAudio} onChange={(v) => settings.set({ mixAudio: v })} />
        </div>
        <div className="list-row" data-present="set-auto-speed">
          <div className="grow"><div className="t">{t('Raise the speed on its own')}</div><div className="d">{t('On: the rate climbs one step every so many words you hear, up to your cap.')}</div></div>
          <Switch label={t('Raise the speed on its own')} on={st.autoSpeed} onChange={(v) => settings.set({ autoSpeed: v })} />
        </div>
        {st.autoSpeed && <>
          <div className="list-row" data-present="set-auto-speed-every">
            <div className="grow"><div className="t">{t('Climb every')}</div></div>
            <div className="row" style={{ gap: 6 }}>
              <button className="btn sm ghost" aria-label={t('Fewer words')} disabled={st.autoSpeedEvery <= 200} onClick={() => settings.set({ autoSpeedEvery: st.autoSpeedEvery > 500 ? 500 : 200 })}>−</button>
              <span className="mono muted" style={{ minWidth: 86, textAlign: 'center' }}>{t('{n} words', { n: st.autoSpeedEvery })}</span>
              <button className="btn sm ghost" aria-label={t('More words')} disabled={st.autoSpeedEvery >= 1000} onClick={() => settings.set({ autoSpeedEvery: st.autoSpeedEvery < 500 ? 500 : 1000 })}>+</button>
            </div>
          </div>
          <div className="list-row" data-present="set-auto-speed-max">
            <div className="grow"><div className="t">{t('Climb up to')}</div></div>
            <div className="row" style={{ gap: 6 }}>
              <button className="btn sm ghost" aria-label={t('Lower cap')} disabled={st.autoSpeedMax <= 1.25} onClick={() => settings.set({ autoSpeedMax: [1.25, 1.5, 1.75, 2, 2.5].filter((v) => v < st.autoSpeedMax - 0.001).pop() ?? 1.25 })}>−</button>
              <span className="mono muted" style={{ minWidth: 86, textAlign: 'center' }}>{st.autoSpeedMax.toFixed(2)}×</span>
              <button className="btn sm ghost" aria-label={t('Higher cap')} disabled={st.autoSpeedMax >= 2.5} onClick={() => settings.set({ autoSpeedMax: [1.25, 1.5, 1.75, 2, 2.5].find((v) => v > st.autoSpeedMax + 0.001) ?? 2.5 })}>+</button>
            </div>
          </div>
        </>}
        <div className="list-row" data-present="set-skip-head">
          <div className="grow"><div className="t">{t('Skip while reading')}</div><div className="d">{t('The voice steps over what you switch on; the text stays whole.')}</div></div>
        </div>
        <div className="list-row" data-present="set-skip-parens">
          <div className="grow"><div className="t">{t('Parentheses ( … )')}</div></div>
          <Switch label={t('Parentheses')} on={st.skipParens} onChange={(v) => settings.set({ skipParens: v })} />
        </div>
        <div className="list-row" data-present="set-skip-brackets">
          <div className="grow"><div className="t">{t('Brackets [ … ]')}</div></div>
          <Switch label={t('Brackets')} on={st.skipBrackets} onChange={(v) => settings.set({ skipBrackets: v })} />
        </div>
        <div className="list-row" data-present="set-skip-braces">
          <div className="grow"><div className="t">{t('Braces { … }')}</div></div>
          <Switch label={t('Braces')} on={st.skipBraces} onChange={(v) => settings.set({ skipBraces: v })} />
        </div>
        <div className="list-row" data-present="set-skip-links">
          <div className="grow"><div className="t">{t('Links')}</div><div className="d">{t('On: links are left out entirely, not even named.')}</div></div>
          <Switch label={t('Links')} on={st.skipLinks} onChange={(v) => settings.set({ skipLinks: v })} />
        </div>
        <div className="list-row col" data-present="set-sentence-pause">
          <div className="row between"><div className="t">{t('Pause between sentences')}</div><span className="mono muted">{st.sentencePauseMs} ms</span></div>
          <Range guarded label={t('Pause between sentences')} min={0} max={800} step={20} value={st.sentencePauseMs} onChange={(v) => settings.set({ sentencePauseMs: v })} />
        </div>
        <div className="list-row">
          <div className="grow"><div className="t">{t('Jump back')}</div><div className="d">{t('The rewind key leaps this far, in seconds — across sentences, not by line.')}</div></div>
          <input className="text-input mono" type="number" min={1} max={600} step={1} style={{ height: 40, width: 76, textAlign: 'center' }} aria-label={t('Jump back, seconds')} value={st.jumpBackSec}
            onChange={(e) => { const v = Math.round(Number(e.target.value)); if (Number.isFinite(v)) settings.set({ jumpBackSec: Math.min(600, Math.max(1, v)) }) }} />
        </div>
        <div className="list-row">
          <div className="grow"><div className="t">{t('Jump forward')}</div><div className="d">{t('The forward key leaps this far, in seconds.')}</div></div>
          <input className="text-input mono" type="number" min={1} max={600} step={1} style={{ height: 40, width: 76, textAlign: 'center' }} aria-label={t('Jump forward, seconds')} value={st.jumpFwdSec}
            onChange={(e) => { const v = Math.round(Number(e.target.value)); if (Number.isFinite(v)) settings.set({ jumpFwdSec: Math.min(600, Math.max(1, v)) }) }} />
        </div>
        <div className="list-row" data-present="set-highlight">
          <div className="grow"><div className="t">{t('Highlight current sentence')}</div></div>
          <Switch label={t('Highlight current sentence')} on={st.highlight} onChange={(v) => settings.set({ highlight: v })} />
        </div>
        <div className="list-row" data-present="set-reader-size">
          <div className="grow"><div className="t">{t('Reader text size')}</div><div className="d">{t('The Listen reading view — bigger or smaller, on phone and tablet alike.')}</div></div>
          <div className="row" style={{ gap: 6 }}>
            <button className="btn sm ghost" data-present="set-reader-size-minus" aria-label={t('Smaller text')} disabled={st.readerScale <= READER_SCALES[0]} onClick={() => settings.set({ readerScale: stepReaderScale(st.readerScale, -1) })}>−</button>
            <button className="btn sm ghost" data-present="set-reader-size-reset" aria-label={t('Reset text size')} onClick={() => settings.set({ readerScale: 1 })} style={{ minWidth: 0, padding: '0 8px', opacity: st.readerScale === 1 ? .4 : 1 }}>↺</button>
            <span className="mono muted" style={{ minWidth: 40, textAlign: 'center' }}>{Math.round(st.readerScale * 100)}%</span>
            <button className="btn sm ghost" data-present="set-reader-size-plus" aria-label={t('Bigger text')} disabled={st.readerScale >= READER_SCALES[READER_SCALES.length - 1]} onClick={() => settings.set({ readerScale: stepReaderScale(st.readerScale, 1) })}>+</button>
          </div>
        </div>
        <div className="list-row" data-present="set-word-timing">
          <div className="grow"><div className="t">{t('Word timing')}</div><div className="d">{st.wordLeadMs === 90 ? t('Tuned for the phone speaker') : st.wordLeadMs > 90 ? t('{n} ms earlier · for Bluetooth delay', { n: st.wordLeadMs - 90 }) : t('{n} ms later', { n: 90 - st.wordLeadMs })}</div></div>
          <div className="row" style={{ gap: 6 }}>
            <button className="btn sm ghost" data-present="set-word-timing-minus" aria-label={t('Highlight later')} onClick={() => settings.set({ wordLeadMs: Math.max(-150, st.wordLeadMs - 30) })}>−</button>
            <button className="btn sm ghost" data-present="set-word-timing-reset" aria-label={t('Reset word timing')} onClick={() => settings.set({ wordLeadMs: 90 })} style={{ minWidth: 0, padding: '0 8px', opacity: st.wordLeadMs === 90 ? .4 : 1 }}>↺</button>
            <button className="btn sm ghost" data-present="set-word-timing-plus" aria-label={t('Highlight earlier')} onClick={() => settings.set({ wordLeadMs: Math.min(450, st.wordLeadMs + 30) })}>+</button>
          </div>
        </div>
      </div>
      </SetCard>
      </section>
      <section className="set-group">
      <SetCard present="set-listen-record" icon={<History size={19} />} title={t('Logbook')} sub={t('Time listened and readings finished — on this phone only.')}>
      <div className="card-divider" aria-hidden="true" />
      {stats.any ? <>
        <div className="stat-bubbles">
          <div className="stat-bubble"><b>{formatDuration(stats.todaySecs)}</b><span>{t('Today')}</span></div>
          <div className="stat-bubble"><b>{formatDuration(stats.monthSecs)}</b><span>{t('This month')}</span></div>
          <div className="stat-bubble"><b>{stats.monthDone}</b><span>{t('Readings done')}</span></div>
        </div>
        {stats.vsLastMonth !== null && <div className="stat-note">{stats.vsLastMonth >= 0 ? t('You are listening {x}% more than last month ({base}).', { x: stats.vsLastMonth, base: formatDuration(stats.prevMonthSecs) }) : t('You are listening {x}% less than last month ({base}).', { x: -stats.vsLastMonth, base: formatDuration(stats.prevMonthSecs) })}</div>}
      </> : <div className="list"><div className="list-row"><div className="grow"><div className="d">{t('Nothing recorded yet. What you read from today starts the count.')}</div></div></div></div>}
      <div className="list" style={{ marginTop: 10 }}>
        <button type="button" className="list-row tappable" data-present="set-history-door" onClick={() => setHistoryOpen(true)}>
          <CalendarClock size={18} />
          <div className="grow">
            <div className="t">{t('Listening history')}</div>
            <div className="d">{t('By years and months')}</div>
          </div>
          <ChevronRight size={18} />
        </button>
      </div>
      </SetCard>
      </section>
      <section className="set-group">
      <SetCard present="set-bubble" icon={<PictureInPicture2 size={19} />} title={t('Floating player')} sub={t('A small λ that floats over your other apps.')}>
      <div className="list">
        <div className="list-row" data-present="set-bubble-switch">
          <div className="grow">
            <div className="t">{t('Floating bubble')}</div>
            <div className="d" data-present="set-bubble-desc">{!IN_APP
              ? t('Only in the Logos app.')
              : !bubbleSupported()
                ? t('Comes with the newest Logos app — update the app and it appears here.')
                : bState && !bState.permission
                  ? t('Needs Android’s permission to display over other apps — switch it on to be taken there.')
                  : t('Drag it anywhere. Tap it for play, previous and next — and for what you copied.')}</div>
          </div>
          <Switch label={t('Floating bubble')} on={bubbleUi ?? (bState ? bState.running : st.bubbleOn)} onChange={(v) => {
            if (!bubbleSupported()) return
            if (v && bState && !bState.permission) { openBubblePermission(); toast(t('Allow Logos to display over other apps, then switch the bubble on again')); return }
            setBubbleUi(v)
            setBubble(v)
            setTimeout(() => setBState(bubbleNativeState()), 450)
          }} />
        </div>
        <div className="list-row" data-present="set-bubble-auto">
          <div className="grow">
            <div className="t">{t('Play the clipboard')}</div>
            <div className="d">{t('On: copy text in any app, tap the bubble, and it plays. Off: the bubble only controls playback. Logos reads the clipboard only at that tap — never in secret.')}</div>
          </div>
          <Switch label={t('Play the clipboard')} on={st.bubbleAuto} onChange={(v) => settings.set({ bubbleAuto: v })} />
        </div>
        <div className="list-row" data-present="set-copy-queue">
          <div className="grow">
            <div className="t">{t('Copy queue')}</div>
            <div className="d">{t('On: every copy lines up behind the one playing, and they play in order. Off: a copy takes the stage at once.')}</div>
          </div>
          <Switch label={t('Copy queue')} on={st.copyQueue} onChange={(v) => settings.set({ copyQueue: v })} />
        </div>
        <div className="list-row">
          <div className="grow">
            <div className="t">{t('Announce the next reading')}</div>
            <div className="d">{t('On: when a queued reading ends, the reader says the title of the next one before it starts. Off: the next one starts with no mention.')}</div>
          </div>
          <Switch label={t('Announce the next reading')} on={st.queueAnnounce} onChange={(v) => settings.set({ queueAnnounce: v })} />
        </div>
        {st.queueAnnounce && (
          <div className="list-row">
            <div className="grow">
              <div className="t">{t('Announcement words')}</div>
              <div className="d">{t('Words said before the next title. Empty keeps the standard ones.')}</div>
              <input className="text-input" style={{ height: 40, width: '100%', marginTop: 8 }} placeholder={t('Next in the queue:')} value={st.queueAnnounceLead} onChange={(e) => settings.set({ queueAnnounceLead: e.target.value })} aria-label={t('Announcement words')} />
            </div>
          </div>
        )}
        <div className="list-row">
          <div className="grow">
            <div className="t">{t('Newest copy first')}</div>
            <div className="d">{t('On: the last text you copy is presented first. Off: the first text you copied is presented first.')}</div>
          </div>
          <Switch label={t('Newest copy first')} on={st.queueNewestFirst} onChange={(v) => settings.set({ queueNewestFirst: v })} />
        </div>
        <div className="list-row" data-present="set-bubble-text">
          <div className="grow">
            <div className="t">{t('Words in the panel')}</div>
            <div className="d">{t('The panel shows the sentence being read. On the tablet it widens, with the sentences before and after dimmed beside it.')}</div>
          </div>
          <Switch label={t('Words in the panel')} on={st.bubbleText} onChange={(v) => settings.set({ bubbleText: v })} />
        </div>
        <div className="list-row col">
          <div className="row between"><div className="t">{t('Bubble transparency')}</div><span className="mono muted">{st.bubbleAlpha}%</span></div>
          <Range guarded label={t('Bubble transparency')} min={0} max={100} step={5} value={st.bubbleAlpha} onChange={(v) => settings.set({ bubbleAlpha: v })} />
        </div>
        <div className="list-row col">
          <div className="row between"><div className="t">{t('Panel transparency')}</div><span className="mono muted">{st.panelAlpha}%</span></div>
          <Range guarded label={t('Panel transparency')} min={0} max={100} step={5} value={st.panelAlpha} onChange={(v) => settings.set({ panelAlpha: v })} />
        </div>
        <div className="list-row">
          <div className="grow">
            <div className="t">{t('Translucent when hidden')}</div>
            <div className="d">{t('Its own opacity, only while the bubble is hidden at the edge — separate from the bubble and panel opacities above.')}</div>
          </div>
          <Switch label={t('Translucent when hidden')} on={st.dockFade} onChange={(v) => settings.set({ dockFade: v })} />
        </div>
        {st.dockFade ? (
          <div className="list-row col">
            <div className="row between"><div className="t">{t('Hidden opacity')}</div><span className="mono muted">{st.dockAlpha}%</span></div>
            <Range guarded label={t('Hidden opacity')} min={10} max={100} step={5} value={st.dockAlpha} onChange={(v) => settings.set({ dockAlpha: v })} />
          </div>
        ) : null}
        <div className="list-row col">
          <div className="row between"><div className="t">{t('How much shows when hidden')}</div><span className="mono muted">{st.dockShow}%</span></div>
          <Range guarded label={t('How much shows when hidden')} min={10} max={100} step={5} value={st.dockShow} onChange={(v) => settings.set({ dockShow: v })} />
        </div>
        <div className="list-row">
          <div className="grow">
            <div className="t">{t('Separate the taps')}</div>
            <div className="d">{t('On: the first tap on the hidden bubble only wakes it — it never starts the paused audio. Off: that tap can start it.')}</div>
          </div>
          <Switch label={t('Separate the taps')} on={st.bubbleSeparateTaps} onChange={(v) => settings.set({ bubbleSeparateTaps: v })} />
        </div>
        <div className="list-row">
          <div className="grow">
            <div className="t">{t("Double-tap: take the page's link")}</div>
            <div className="d">{t('On: two quick taps on the bubble take the link of the page in front of you, paste it and press play: its text starts playing without opening Logos. While it is on, a single tap answers a beat later. Off: the tap answers at once, as before.')}</div>
          </div>
          <Switch label={t("Double-tap: take the page's link")} on={st.bubbleDoubleTapLink} onChange={(v) => settings.set({ bubbleDoubleTapLink: v })} />
        </div>
        {IN_APP && st.bubbleDoubleTapLink && a11yGranted === false && (
          <div className="list-row">
            <div className="grow">
              <div className="t">{t('Link access')}</div>
              <div className="d">{t("Android has not granted it yet. Turn on Logos in the Accessibility settings: it reads only the address bar, only when you double-tap.")}</div>
            </div>
            <button className="btn primary" onClick={() => notifDroid()?.bubbleOpenA11yAccess?.()}>{t('Grant access')}</button>
          </div>
        )}
        {IN_APP && st.bubbleDoubleTapLink && a11yGranted === true && (
          <div className="list-row">
            <div className="grow"><div className="d">{t('Link access: granted.')}</div></div>
          </div>
        )}
        <div className="list-row">
          <div className="grow">
            <div className="t">{t('Hide while playing')}</div>
            <div className="d">{t('On: the bubble hides while the audio plays, and while it stands paused. Off: it stays out while playing or paused. When the audio ends, it hides either way.')}</div>
          </div>
          <Switch label={t('Hide while playing')} on={st.bubbleHideWhilePlaying} onChange={(v) => settings.set({ bubbleHideWhilePlaying: v })} />
        </div>
        <div className="list-row col">
          <div className="t">{t('Bubble size')}</div>
          <Seg value={st.bubbleSize} onChange={(v) => settings.set({ bubbleSize: v })} label={t('Bubble size')} options={[{ value: 's', label: t('Small') }, { value: 'm', label: t('Standard') }, { value: 'l', label: t('Large') }]} />
        </div>
      </div>
      {bState?.last ? <div className="muted small" data-present="set-bubble-last" style={{ marginTop: 10, padding: '0 4px' }}>{t('Last clipboard try: ')}{bState.last}</div> : null}
      {(() => { try { const j = JSON.parse(localStorage.getItem('logos.stage.journal') ?? '[]') as string[]; return j.length ? <div className="muted small" data-present="set-bubble-journal" style={{ marginTop: 6, padding: '0 4px' }}>{t('Stage moves: ')}{j.slice(-4).join(' · ')}</div> : null } catch { return null } })()}
      </SetCard>
      </section>
      <section className="set-group">
      <SetCard icon={<Bell size={19} />} title={t('Notifications')} sub={t('Logos hears the apps you choose, and reads them aloud.')}>
      <div className="list">
        <div className="list-row">
          <div className="grow">
            <div className="t">{t('Listen to notifications')}</div>
            <div className="d">{t('On: Logos records what each arriving notification carries. The apps you choose below are read aloud as they arrive, and nothing leaves the phone.')}</div>
          </div>
          <Switch label={t('Listen to notifications')} on={st.notifListen} onChange={async (v) => {
            // The activation window (291; Oscar, 2026-12-20 11:37):
            // switching the listening ON asks whether the playback
            // line goes on with it. His correction of the same
            // morning: the window is justified — but its negative is
            // never «Cancel», which reads as cancelling the listening
            // itself; it is «Pass» («Paso»), a no to the line alone.
            if (!v) { settings.set({ notifListen: false }); return }
            const play = await confirmAsk(t('Turn on the line?'), t("With the line on, each notification joins the player's queue as a track of its own: it is announced by its origin, read in order, and from the player you can step to the next one or back to the one before. Without it, each notification is read as it arrives."), t('Turn it on'), ListOrdered, 'Pass')
            // The line is the player's queue (Oscar's meaning,
            // 1.4.296): turning the line on turns that queue on
            // with it, the Library doors' own courtesy.
            settings.set({ notifListen: true, notifLine: play, ...(play ? { copyQueue: true } : {}) })
          }} />
        </div>
        {st.notifListen && (
          <div className="list-row">
            <div className="grow">
              <div className="t">{t('Playback line')}</div>
              <div className="d">{t("On: each notification joins the player's queue as a track, announced by its origin. Off: each one is read as it arrives.")}</div>
            </div>
            <Switch label={t('Playback line')} on={st.notifLine} onChange={(v) => settings.set({ notifLine: v, ...(v ? { copyQueue: true } : {}) })} />
          </div>
        )}
        {IN_APP && notifGranted === false && (
          <div className="list-row">
            <div className="grow">
              <div className="t">{t('Notification access')}</div>
              <div className="d">{t('Android has not granted it yet. It is given once, in the system settings.')}</div>
            </div>
            <button className="btn primary" onClick={() => notifDroid()?.bubbleOpenNotifAccess?.()}>{t('Grant access')}</button>
          </div>
        )}
        {IN_APP && notifGranted === true && (
          <div className="list-row">
            <div className="grow"><div className="d">{t('Notification access: granted.')}</div></div>
          </div>
        )}
        {IN_APP && st.notifListen && (
          <button type="button" className="list-row tappable" onClick={() => setAppPickerOpen(true)}>
            <div className="grow">
              <div className="t">{t('Choose apps')}</div>
              <div className="d">{st.notifApps.length ? t('{n} chosen', { n: st.notifApps.length }) : t('None chosen yet')}</div>
            </div>
            <ChevronRight size={18} />
          </button>
        )}
        {/* The register's own door (1.4.297, Oscar): the recorded
            notifications live in their own compartment now, not as
            an open list growing down this card. The card carries
            the door and its count, nothing more. */}
        {IN_APP && (
          <button type="button" className="list-row tappable" onClick={() => setRegisterOpen(true)}>
            <div className="grow">
              <div className="t">{t('Notification register')}</div>
              <div className="d">{notifDumps.length ? t('{n} recorded', { n: notifDumps.length }) : t('Nothing recorded yet')}</div>
            </div>
            <ChevronRight size={18} />
          </button>
        )}
      </div>
      </SetCard>
      </section>
      </SetCluster>
      <SetCluster name={t('The screen')} line={t('How Logos looks, and the language it speaks.')} tray="screen">
      <section className="set-group">
      <SetCard present="set-card-appearance" icon={<Palette size={19} />} title={t('Appearance')} sub={t('The light of the room.')}>
      <div className="list">
        {([
          { id: 'legacy', name: t('Legacy'), desc: t('Charcoal and gold — the original.'), sw: ['#17130c', '#e9bd72'] },
          { id: 'tron', name: 'Tron', desc: t('Light lines on the deep black of the Grid.'), sw: ['#02060c', '#00e5ff', '#ff1e14'] },
          { id: 'cyberpunk', name: 'Cyberpunk', desc: t('Signal yellow print on warm black.'), sw: ['#0b0a08', '#fcee0a', '#ff2a6d'] },
        ] as const).map((th) => {
          const fam = st.theme === 'tron' ? 'tron' : st.theme === 'cyberpunk' ? 'cyberpunk' : 'legacy'
          const on = fam === th.id
          return (
            <button key={th.id} type="button" className={`theme-row ${on ? 'on' : ''}`} aria-pressed={on}
              onClick={() => {
                if (th.id === 'legacy') { settings.set({ theme: st.lastLegacy }); applyTheme(st.lastLegacy) }
                else { const v = th.id as Theme; settings.set({ theme: v }); applyTheme(v) }
              }}>
              <span className="theme-sw" style={{ background: th.sw.length >= 3 ? `linear-gradient(135deg, ${th.sw[0]} 0 45%, ${th.sw[1]} 45% 78%, ${th.sw[2]} 78% 100%)` : `linear-gradient(135deg, ${th.sw[0]} 50%, ${th.sw[1]} 50%)` }} />
              <span className="grow">
                <span className="t">{th.name}</span>
                <span className="d">{th.desc}</span>
              </span>
              {on && <Check size={18} className="theme-check" />}
            </button>
          )
        })}
        {(st.theme !== 'tron' && st.theme !== 'cyberpunk') && (
          <div className="list-row col">
            <div className="t">{t('Legacy mode')}</div>
            <Seg present="set-theme" value={st.lastLegacy} label={t('Legacy mode')} onChange={(v: LegacyTheme) => { settings.set({ theme: v, lastLegacy: v }); applyTheme(v) }} options={[{ value: 'dark', label: t('Dark') }, { value: 'light', label: t('Light') }, { value: 'system', label: t('System') }]} />
          </div>
        )}
      </div>
      </SetCard>
      </section>
      <section className="set-group">
      <SetCard present="set-card-language" icon={<Languages size={19} />} title={t('Language')} sub={t('The app’s own words — everything on screen.')}>
      <div className="list">
        <div className="list-row col">
          <Seg present="set-ui-lang" presentLang={st.uiLang} value={st.uiLang} label={t('Language')} onChange={(v: 'en' | 'es') => settings.set({ uiLang: v })} options={[{ value: 'en', label: 'English' }, { value: 'es', label: 'Español' }]} />
        </div>
      </div>
      </SetCard>
      </section>
      </SetCluster>
      <SetCluster name={t('Learn')} line={t('Guided lessons that walk the whole app with you.')} tray="learn">
      <section className="set-group" data-present="set-presentations">
      <PresentationsCard onLaunch={launchPresentation} searchSlot={<PresentationSearch />} />
      </section>
      </SetCluster>
      <SetCluster name={t('Your data')} line={t('Your whole library in one file — out, and back in.')} tray="data">
      <section className="set-group">
      <BackupCard />
      </section>
      </SetCluster>
      <section className="set-group" data-tray="data">
      <SetCard present="set-about" icon={<span className="lambda-mark">λ</span>} title={t('About Logos')} sub={t('Version {v} · private, on-device text-to-speech', { v: VERSION })}>
      <div className="credits">
        <p><strong>Based on <a href="https://github.com/SysAdminDoc/BetterTTS" target="_blank" rel="noreferrer">BetterTTS</a> by SysAdminDoc</strong> (MIT License). Logos is a simplified, phone-first rebuild; its listening player, export and service-worker isolation grew out of it.</p>
        <p>Voices: <a href="https://huggingface.co/gradium/phonon-40m-multilingual" target="_blank" rel="noreferrer">Phonon 40m multilingual</a> by Gradium, CC BY-NC 4.0 (non-commercial), with voices from <a href="https://huggingface.co/gradium/phonon-voices" target="_blank" rel="noreferrer">gradium/phonon-voices</a> (Apache 2.0), run with phonon-tts (MIT/Apache 2.0).</p>
        <p>Also <a href="https://github.com/kyutai-labs/pocket-tts" target="_blank" rel="noreferrer">Pocket TTS</a> by Kyutai (Manu Orsini, Simon Rouard, Gabriel De Marmiesse, Václav Volhejn, Neil Zeghidour, Alexandre Défossez), CC BY 4.0, run in the browser with <a href="https://github.com/thewh1teagle/pocket-tts-onnx" target="_blank" rel="noreferrer">pocket-tts-onnx</a> by thewh1teagle (CC BY 4.0) and ONNX Runtime Web.</p>
        <p>MP3 encoding: lamejs (LGPL-3.0). Fonts: Manrope & Instrument Serif (OFL).</p>
        <p className="muted small" style={{ marginBottom: 0 }}>© 2026 SysAdminDoc · © 2026 Oscar Arnoldo Velasquez (Logos modifications). Released under the MIT License.</p>
      </div>
      </SetCard>
      </section>
      </div>
      {IN_APP && appPickerOpen && createPortal((
        <div className="picker-page" role="dialog" aria-label={t('Applications')}>
          <div className="picker-h">
            <button type="button" className="icon-btn" aria-label={t('Back')} onClick={closeAppPicker}><ChevronLeft size={22} /></button>
            <div className="grow">
              <div className="picker-title">{t('Applications')}</div>
              <div className="d">{st.notifApps.length ? t('{n} chosen', { n: st.notifApps.length }) : t('None chosen yet')}</div>
            </div>
          </div>
          <p className="picker-line">{t('Only the apps you turn on are recorded and read. The rest leave only their name in this list.')}</p>
          <div className="picker-search">
            <Search size={17} />
            <input value={appQuery} onChange={(e) => setAppQuery(e.target.value)} placeholder={t('Search apps')} aria-label={t('Search apps')} />
          </div>
          <div className="picker-list">
            {filterCensus(notifCensus, appQuery).map((c) => {
              const icon = appIcon(c.pkg)
              const label = c.app || c.pkg
              return (
                <div className="list-row" key={c.pkg}>
                  {icon ? <img className="app-ic" src={icon} alt="" /> : <span className="app-ic app-ic-mono">{(label || '?').slice(0, 1).toUpperCase()}</span>}
                  <div className="grow">
                    <div className="t">{label}</div>
                    <div className="d">{c.app && c.app !== c.pkg ? `${c.pkg} · ` : ''}{c.at ? new Date(c.at).toLocaleTimeString() : ''}</div>
                  </div>
                  <Switch label={label} on={st.notifApps.includes(c.pkg)} onChange={(v) => settings.set({ notifApps: v ? [...st.notifApps, c.pkg] : st.notifApps.filter((p) => p !== c.pkg) })} />
                </div>
              )
            })}
            {notifCensus.length === 0 && (
              <div className="list-row"><div className="grow"><div className="d">{t('No app has notified you yet.')}</div></div></div>
            )}
            {notifCensus.length > 0 && filterCensus(notifCensus, appQuery).length === 0 && (
              <div className="list-row"><div className="grow"><div className="d">{t('No app matches your search.')}</div></div></div>
            )}
            {/* The chats live behind this door too (1.4.297,
                Oscar): the card showed them outside, redundant
                with this page — «No tengo por qué verlas afuera».
                Renaming and the read switch keep their whole
                behaviour here. */}
            {notifStreams.length > 0 && (
              <div className="list-row">
                <div className="grow">
                  <div className="t">{t('Chats')}</div>
                  <div className="d">{t('Tap a name to change it. A chat with its switch off is recorded but not read.')}</div>
                </div>
              </div>
            )}
            {notifStreams.map(({ key, d, name }) => {
              const sample = (d.messages && d.messages.length ? d.messages[d.messages.length - 1].text : '') || d.text || d.title || ''
              const taught = st.notifStreamNames[key]
              return (
                <div className="list-row" key={key}>
                  <div className="grow">
                    {streamEdit === key ? (
                      <>
                        <input className="text-input" style={{ height: 44, width: '100%' }} value={streamDraft} placeholder={t('Name this chat')} onChange={(e) => setStreamDraft(e.target.value)} autoFocus />
                        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                          <button className="btn ghost sm" onClick={() => setStreamEdit(null)}>{t('Cancel')}</button>
                          <button className="btn primary sm" onClick={() => {
                            const next = { ...st.notifStreamNames }
                            const v = streamDraft.trim()
                            if (v) next[key] = v; else delete next[key]
                            settings.set({ notifStreamNames: next })
                            setStreamEdit(null)
                          }}>{t('Save')}</button>
                        </div>
                      </>
                    ) : (
                      <>
                        <button type="button" className="stream-name" onClick={() => { setStreamEdit(key); setStreamDraft(taught ?? '') }}>
                          <div className="t">{name ?? (d.app || d.pkg)}</div>
                        </button>
                        <div className="d">{(d.app || d.pkg)}{sample ? ` · ${sample.slice(0, 60)}` : ''}</div>
                      </>
                    )}
                  </div>
                  <Switch label={name ?? d.app ?? d.pkg ?? ''} on={!st.notifMutedStreams.includes(key)} onChange={(v) => settings.set({ notifMutedStreams: v ? st.notifMutedStreams.filter((k) => k !== key) : [...st.notifMutedStreams, key] })} />
                </div>
              )
            })}
          </div>
        </div>
      ), document.body)}
      {IN_APP && historyOpen && createPortal((
        <div className="picker-page" role="dialog" aria-label={t('Listening history')}>
          <div className="picker-h">
            <button type="button" className="icon-btn" aria-label={t('Back')} onClick={closeHistory}><ChevronLeft size={22} /></button>
            <div className="grow">
              <div className="picker-title">{t('Listening history')}</div>
              <div className="d">{t('By years and months')}</div>
            </div>
          </div>
          <div className="picker-list">
            {(() => {
              const months = historyByMonth(statsDays())
              if (months.length === 0) return <div className="list-row"><div className="grow"><div className="d">{t('No history yet. Your listening today starts it.')}</div></div></div>
              const years: { year: number; secs: number; done: number; months: typeof months }[] = []
              for (const m of months) {
                let y = years.find((g) => g.year === m.year)
                if (!y) { y = { year: m.year, secs: 0, done: 0, months: [] }; years.push(y) }
                y.secs += m.secs; y.done += m.done; y.months.push(m)
              }
              const doneText = (n: number) => n === 1 ? ` · ${t('1 finished')}` : ` · ${t('{n} finished', { n })}`
              const monthName = (year: number, month: number) => {
                const name = new Intl.DateTimeFormat(st.uiLang === 'es' ? 'es' : 'en', { month: 'long' }).format(new Date(year, month, 1))
                return name.charAt(0).toUpperCase() + name.slice(1)
              }
              const totalSecs = years.reduce((a, y) => a + y.secs, 0)
              const totalDone = years.reduce((a, y) => a + y.done, 0)
              return (<>
              {years.map((y, yi) => {
                const open = yearFold[y.year] ?? yi === 0
                return (
                  <div key={y.year}>
                    <button type="button" className="hist-year-row" aria-expanded={open} onClick={() => setYearFold((s) => ({ ...s, [y.year]: !open }))}>
                      <span className="y">{y.year}</span>
                      <span className="grow" />
                      <span className="mono">{formatDuration(y.secs)}<span className="muted">{doneText(y.done)}</span></span>
                      {open ? <ChevronDown size={17} /> : <ChevronRight size={17} />}
                    </button>
                    {open && (
                      <div className="hist-months">
                        {y.months.map((m) => (
                          <div className="list-row" key={`${m.year}-${m.month}`}>
                            <div className="grow"><div className="t">{monthName(m.year, m.month)}</div></div>
                            <span className="mono">{formatDuration(m.secs)}<span className="muted">{doneText(m.done)}</span></span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )
              })}
              <div className="hist-total">
                <span className="ht-ic">λ</span>
                <div className="grow">
                  <div className="ht-label">{t('All-time total')}</div>
                  <div className="d">{t('Since the first day')}</div>
                </div>
                <div className="ht-fig"><b>{formatDuration(totalSecs)}</b><span className="muted">{doneText(totalDone).replace(' · ', '')}</span></div>
              </div>
              </>)
            })()}
          </div>
        </div>
      ), document.body)}
      {IN_APP && registerOpen && createPortal((
        <div className="picker-page" role="dialog" aria-label={t('Notification register')}>
          <div className="picker-h">
            <button type="button" className="icon-btn" aria-label={t('Back')} onClick={closeRegister}><ChevronLeft size={22} /></button>
            <div className="grow">
              <div className="picker-title">{t('Notification register')}</div>
              <div className="d">{notifDumps.length ? t('{n} recorded', { n: notifDumps.length }) : t('Nothing recorded yet')}</div>
            </div>
          </div>
          <div className="picker-list">
            {notifDumps.length === 0 && (
              <div className="list-row"><div className="grow"><div className="d">{t('Nothing recorded yet')}</div></div></div>
            )}
            {notifDumps.map((dm) => {
              const dkey = dm.dkey || `${dm.pkg}|${dm.at}`
              const open = !!notifOpen[dkey]
              return (
                <div className="notif-dump" key={dkey}>
                  <button type="button" className="notif-dump-h" aria-expanded={open} onClick={() => setNotifOpen((s) => ({ ...s, [dkey]: !open }))}>
                    <span className="grow t">{dm.app || dm.pkg} · {dm.at ? new Date(dm.at).toLocaleTimeString() : ''}</span>
                    {open ? <ChevronDown size={17} /> : <ChevronRight size={17} />}
                  </button>
                  {open && (
                    <div className="notif-dump-b">
                      {([['title', dm.title], ['convTitle', dm.convTitle], ['text', dm.text], ['bigText', dm.bigText], ['subText', dm.subText], ['infoText', dm.infoText], ['tag', dm.tag], ['groupKey', dm.groupKey], ['shortcutId', dm.shortcut], ['channelId', dm.channel], ['category', dm.category], ['intentPkg', dm.intentPkg], ['ongoing', dm.ongoing ? 'yes' : undefined], ['updates', dm.count != null ? String(dm.count) : undefined]] as [string, string | undefined][]).filter(([, v]) => !!v).map(([k, v]) => (
                        <div className="d mono" key={k} style={{ wordBreak: 'break-word' }}>{k}: {v}</div>
                      ))}
                      {(dm.messages ?? []).map((m, j) => (
                        <div className="d mono" key={j} style={{ wordBreak: 'break-word' }}>sender: {m.sender || '—'} · {m.text}</div>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
            {notifDumps.length > 0 && (
              <div className="list-row">
                <button className="btn ghost" onClick={() => { notifDroid()?.bubbleNotifClear?.(); setNotifDumps([]) }}>{t('Clear list')}</button>
              </div>
            )}
          </div>
        </div>
      ), document.body)}
      <div className="set-version" data-present="set-version">{t('Version {v}', { v: VERSION })}</div>
    </div>
  )
}
