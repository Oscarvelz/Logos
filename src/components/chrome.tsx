import { AudioLines, Library, Mic2, Pause, Play, Settings2, Sparkles, Star, Check, Download, Loader2, ChevronDown } from 'lucide-react'
import { navigate, useRoute, type Route } from '../lib/router.ts'
import { useStore } from '../lib/store.ts'
import { engine, ensureModel, synthesize, POCKET_SIZE_MB, PHONON_SIZE_MB } from '../engine/engine.ts'
import { listen, toggle, jumpBack, jumpFwd } from '../player/listen.ts'
import { settings, toggleFavorite } from '../lib/settings.ts'
import { useEffect, useRef, useState } from 'react'
import { VOICES, PREVIEW_TEXT, favoriteVoices, pickerActiveVoice, VoiceSearchGate, type Lang, type Voice } from '../lib/voices.ts'
import { Avatar, FavStar, ProgressRing, Sheet, toast, voiceHue } from './ui.tsx'
import { bubbleNativeState, bubbleSupported, openBubblePermission, setBubble, type BubbleNativeState } from '../lib/bubble.ts'
import { formatBytes, encodeWav, trimSilence, applyGain, levelGain } from '../lib/audio.ts'
import { speakable } from '../lib/text.ts'
import { t } from '../lib/i18n.ts'
import { clipPlayer, playClip, stopClipPlayer } from '../player/clip.ts'
import { pause as pauseListen } from '../player/listen.ts'

const pickerPreviews = new Map<string, Blob>()

/** Small play button beside a voice's name in the picker: hear it before choosing.
 *  T7-04: like the Voices page, this renders through the real engine
 *  path (speakable + this voice + the user's listening speed,
 *  levelled) — never the prerecorded MP3, which played even for a
 *  voice whose model could not render a single sentence. A voice
 *  with no preview asset used to get no button at all; now every
 *  voice is previewable, and a failed render says so. */
export function PreviewBtn({ v, tab, anchor = true }: { v: Voice; tab: number; anchor?: boolean }) {
  const cp = useStore(clipPlayer)
  const [loading, setLoading] = useState(false)
  const key = `preview:${v.id}`
  const on = cp.key === key && cp.playing
  return (
    <button className={`pick-play ${on ? 'on' : ''}`} {...(anchor ? { 'data-present': 'voice-picker-row:preview', 'data-voice-id': v.id } : {})} tabIndex={tab} aria-label={on ? t('Stop {name} sample', { name: v.name }) : t('Hear {name}', { name: v.name })}
      onClick={async (e) => {
        e.stopPropagation()
        if (on) { stopClipPlayer(); return }
        if (listen.get().playing) pauseListen()
        const speed = settings.get().listenSpeed
        const spoken = speakable(PREVIEW_TEXT[v.lang], v.lang)
        const cacheKey = `${v.id}|${speed}|${spoken}`
        let blob = pickerPreviews.get(cacheKey)
        if (!blob) {
          setLoading(true)
          try {
            const res = await synthesize(spoken, v.id, speed, { priority: 3000 })
            const trimmed = trimSilence(res.samples, res.sampleRate)
            blob = encodeWav(applyGain(trimmed, levelGain(trimmed)), res.sampleRate)
            pickerPreviews.set(cacheKey, blob)
          } catch (err) {
            toast(t('Preview failed: {msg}', { msg: (err as Error).message }))
            return
          } finally { setLoading(false) }
        }
        void playClip(key, blob, { title: t('{name} — preview', { name: v.name }) })
      }}>
      {loading ? <Loader2 size={11} className="spin" /> : on ? <Pause size={11} fill="currentColor" /> : <Play size={11} fill="currentColor" style={{ marginLeft: 1 }} />}
    </button>
  )
}

const ITEMS: { route: Route; label: string; Icon: typeof Play }[] = [
  { route: 'listen', label: 'Listen', Icon: AudioLines },
  { route: 'voices', label: 'Voices', Icon: Mic2 },
  { route: 'create', label: 'Create', Icon: Sparkles },
  { route: 'library', label: 'Library', Icon: Library },
  { route: 'settings', label: 'Settings', Icon: Settings2 },
]

export function BrandMark({ size = 30 }: { size?: number }) {
  return <img className="brand-mark" src={`${import.meta.env.BASE_URL}icon-192.png`} width={size} height={size} alt="" />
}

/** The λ itself is the bubble's switch (Oscar: the Settings card buries it —
 *  one tap on the mark floats Logos and the listening continues through the
 *  bubble; a gold dot on the mark says the bubble is out). In a plain browser
 *  the mark stays a mark. */
export function BubbleMark({ size = 30 }: { size?: number }) {
  const st = useStore(settings)
  const [native, setNative] = useState<BubbleNativeState | null>(null)
  const supported = bubbleSupported()
  useEffect(() => {
    if (!supported) return
    const tick = () => {
      const n = bubbleNativeState()
      setNative((p) => (JSON.stringify(p) === JSON.stringify(n) ? p : n))
    }
    tick()
    const iv = setInterval(tick, 2500)
    return () => clearInterval(iv)
  }, [supported])
  if (!supported) return <BrandMark size={size} />
  const on = native ? native.running : st.bubbleOn
  return (
    <button
      type="button"
      data-present="bubble-lambda"
      className={`brand-mark-btn ${on ? 'on' : ''}`}
      aria-pressed={on}
      title={on ? t('The bubble is floating — tap to bring it in') : t('Float Logos — tap to let the bubble out')}
      onClick={() => {
        if (!on && native && !native.permission) { openBubblePermission(); toast(t('Allow Logos to display over other apps, then tap the λ again')); return }
        setBubble(!on)
        toast(on ? t('Bubble in') : t('Bubble out — keep listening anywhere'))
      }}
    >
      <BrandMark size={size} />
      {on && <span className="bm-dot" aria-hidden="true" />}
    </button>
  )
}

export function NavItems() {
  const route = useRoute()
  return (
    <>
      {ITEMS.map(({ route: r, label, Icon }) => (
        <a key={r} href={`#/${r}`} data-present="shell-nav" data-route={r} className={`nav-item ${route === r || (route === 'book' && r === 'library') ? 'active' : ''}`} aria-current={route === r ? 'page' : undefined}>
          <span className="nav-ico"><Icon size={22} strokeWidth={route === r ? 2.2 : 1.8} /></span>
          <span>{t(label)}</span>
        </a>
      ))}
    </>
  )
}

export function BottomNav() {
  return <nav className="nav" data-present="shell-bottomnav" aria-label={t('Main')}><NavItems /></nav>
}

export function SideRail() {
  return (
    <nav className="rail" data-present="shell-rail" aria-label={t('Main')}>
      <div className="brand"><BubbleMark size={42} /><a className="brand-name-link" data-present="shell-brand-home" href="#/listen" aria-label={t('Logos home')}><span className="brand-name">Logos</span></a></div>
      <div className="rail-status"><StatusPill compact /></div>
      <NavItems />
    </nav>
  )
}

export function StatusPill({ compact }: { compact?: boolean }) {
  const e = useStore(engine)
  if (e.status === 'ready') {
    return (
      <button className="status-pill ready" data-present="shell-status-pill" onClick={() => navigate('settings')} title={t('Neural voice active')}>
        <span className="led" />{compact ? t('Active') : t('Neural · Active')}
      </button>
    )
  }
  if (e.status === 'loading' && e.phase === 'warm') {
    // The voice is on this phone; it's only being loaded into memory, which
    // happens quietly each time the app opens. Play works right away (it waits
    // a moment for the first sentence), so don't make it look unready.
    return (
      <button className="status-pill ready warming" data-present="shell-status-pill" onClick={() => navigate('settings')} title={t('Voice on this device · loading into memory')}>
        <span className="led" />{compact ? t('Active') : t('Neural · Active')}
      </button>
    )
  }
  if (e.status === 'loading') {
    return (
      <button className="status-pill" data-present="shell-status-pill" onClick={() => navigate('settings')} title={t('Downloading neural voice')}>
        <ProgressRing value={e.progress} />
        <span className="mono">{e.total ? `${Math.round(e.progress * 100)}%` : t('Starting')}</span>
      </button>
    )
  }
  if (e.status === 'error') {
    return <button className="status-pill" data-present="shell-status-pill" style={{ color: 'var(--danger)' }} onClick={() => navigate('settings')}>{t('Engine error')}</button>
  }
  return (
    <button className="status-pill" data-present="shell-status-pill" onClick={() => { void ensureModel().catch(() => {}) }} title={t('Download the neural voice (~{n} MB)', { n: e.kind === 'phonon' ? PHONON_SIZE_MB : POCKET_SIZE_MB })}>
      <Download size={16} style={{ marginLeft: 4 }} />{compact ? t('Voice') : t('Neural voice')}
    </button>
  )
}

/**
 * The time-jump key (1.4.163, Oscar): a circular arrow wearing its
 * seconds, the look he brought from a browser player — it replaces
 * the double-arrow sentence keys on every transport. The number is
 * the user's own setting, read live, so the key always tells the
 * truth about what it will do.
 */
export function JumpKey({ dir, size = 24, filled = true, disabled, present }: { dir: 'back' | 'fwd'; size?: number; filled?: boolean; disabled?: boolean; present?: string }) {
  const st = useStore(settings)
  const sec = dir === 'back' ? st.jumpBackSec : st.jumpFwdSec
  // The glyph is drawn here, not borrowed (1.4.172, Oscar): the
  // borrowed rotate icons carried an open chevron head — «no
  // parecen flechas». The geometry is his reference's own, read off
  // the image he sent (corrected in 1.4.173 at his verdict, «las
  // puntas están invertidas»): the arc runs nearly the whole
  // circle (310°) and ARRIVES at the head — the head is a closed,
  // filled triangle whose BASE IS CENTERED on the arc's END (the
  // ring's line passes through the middle of the base edge —
  // 1.4.174, Oscar: with the base trailing behind the end, the
  // head rode too high and the circle missed the base's center),
  // its tip pointing along the travel into the small gap at the
  // top, toward the arc's free tail. In 172 the head straddled the arc's start
  // with the shaft in front of the tip, and the arrows read
  // backward. The same recipe is drawn in the bubble panel and
  // the notification shade, so the key looks the same everywhere.
  // (1.4.178, Oscar: the ring sat too close to the number — the
  // arc's radius grows 7.9 → 9.4 and its center settles at
  // (12, 12.9), so the number breathes inside the ring; the head
  // is re-derived by the same recipe at the new radius. The
  // bubble panel's own drawing is untouched at his word.)
  return (
    <button className={`icon-btn jump-key ${filled ? 'filled' : ''}`} data-present={present} disabled={disabled} onClick={dir === 'back' ? jumpBack : jumpFwd}
      aria-label={t(dir === 'back' ? 'Jump back {n} seconds' : 'Jump forward {n} seconds', { n: sec })}>
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
        {dir === 'fwd' ? <>
          <path d="M 17.39 5.20 A 9.4 9.4 0 1 1 9.57 3.82" stroke="currentColor" strokeWidth={2.1} strokeLinecap="round" />
          <path d="M 13.04 2.89 L 10.42 7.01 L 8.71 0.63 Z" fill="currentColor" />
        </> : <>
          <path d="M 6.61 5.20 A 9.4 9.4 0 1 0 14.43 3.82" stroke="currentColor" strokeWidth={2.1} strokeLinecap="round" />
          <path d="M 10.96 2.89 L 15.29 0.63 L 13.58 7.01 Z" fill="currentColor" />
        </>}
      </svg>
      <span className="jump-n" style={{ fontSize: Math.max(8, size * 0.38) }} aria-hidden>{sec}</span>
    </button>
  )
}

export function MiniPlayer() {
  const s = useStore(listen)
  const route = useRoute()
  if (!s.active || route === 'listen' || route === 'book' || (!s.playing && s.current === 0 && !s.mode)) return null
  // The player, only (Oscar, 2026-11-10): no sentence text in the mini
  // bar — the words live in Listen; while he moves through the other
  // sections the bar is a finished strip of transport: prev, the gold
  // toggle, next, and its progress hairline. Tapping the bar's own
  // body (not a key) still opens Listen.
  return (
    <div className="mini" role="region" aria-label={t('Now playing')} onClick={(e) => { if (e.target === e.currentTarget) navigate('listen') }}>
      <JumpKey dir="back" size={21} filled={false} present="shell-mini-prev" />
      <button className="mini-play" data-present="shell-mini-toggle" onClick={toggle} aria-label={s.playing ? t('Pause') : t('Play')}>
        {s.buffering ? <Loader2 size={20} className="spin" /> : s.playing ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" style={{ marginLeft: 2 }} />}
      </button>
      <JumpKey dir="fwd" size={21} filled={false} present="shell-mini-next" />
      <span className="mini-prog" style={{ width: `${((s.current + (s.playing ? 0.5 : 0)) / Math.max(1, s.segments.length)) * 100}%` }} />
    </div>
  )
}

export type PickGroup = { key: string; title: string; sub: string; list: Voice[] }

/** Picker sections: Favorites, Pocket, then one per accent. */
export function pickerGroups(favorites: string[], lang?: Lang | 'auto', activeId?: string | null): PickGroup[] {
  const want = (v: Voice) => !lang || lang === 'auto' || v.lang === lang
  const ph = (l: Lang, a: string) => VOICES.filter((v) => v.engine === 'phonon' && v.lang === l && v.accent === a && want(v))
    .sort((x, y) => (x.gender === y.gender ? x.name.localeCompare(y.name) : x.gender === 'Female' ? -1 : 1))
  const groups: PickGroup[] = [
    { key: 'fav', title: 'Favorites', sub: 'Your starred voices', list: favoriteVoices(favorites).filter(want) },
    { key: 'pocket', title: 'Pocket', sub: 'Classic engine', list: VOICES.filter((v) => v.engine === 'pocket' && want(v)) },
    { key: 'es-ES', title: 'Spanish', sub: 'Spain', list: ph('es', 'ES') },
    { key: 'es-MX', title: 'Spanish', sub: 'Mexico', list: ph('es', 'MX') },
    { key: 'en-US', title: 'English', sub: 'American', list: ph('en', 'US') },
    { key: 'en-UK', title: 'English', sub: 'British', list: ph('en', 'UK') },
  ]
  const shown = groups.filter((g) => g.list.length > 0)
  // T7-12: the active voice can fall out of every group when the
  // language filter excludes its language (an override kept under a
  // manual mode) — the picker then showed "nothing chosen" while
  // that voice was live. It is seated first, in its own group, so
  // its row and its check always exist.
  const orphan = pickerActiveVoice(activeId, new Set(shown.flatMap((g) => g.list.map((v) => v.id))))
  if (orphan) shown.unshift({ key: 'current', title: 'Current voice', sub: 'Now reading', list: [orphan] })
  return shown
}

/** Voice picker sheet: collapsible sections, one open at a time. */
export function VoicePicker({ open, onClose, value, onPick, lang }: { open: boolean; onClose: () => void; value: string | null; onPick: (id: string | null) => void; lang?: Lang | 'auto' }) {
  const st = useStore(settings)
  const groups = pickerGroups(st.favorites, lang, value)
  const [query, setQuery] = useState('')
  const [found, setFound] = useState<Voice[] | null>(null)
  const gate = useRef(new VoiceSearchGate())
  useEffect(() => {
    if (!open) { gate.current.cancel(); setFound(null); setQuery(''); return }
    if (!query.trim()) { setFound(null); return }
    const g = gate.current
    g.schedule(query, 150, (r) => setFound(r))
    return () => g.cancel()
  }, [open, query])
  const shownGroups = found ? [{ key: 'search', title: 'Search', sub: '', list: found }] : groups
  // Oscar wants every section folded when the picker opens; "Selected · name" shows where the voice is.
  const initial = (): string | null => null
  const [openKey, setOpenKey] = useState<string | null>(initial)
  useEffect(() => { if (open) setOpenKey(initial()); else stopClipPlayer() }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  // Search results arrive folded like every section; open theirs, so
  // what the search found — the active voice included (T7-12: search
  // runs over the whole catalogue, no language filter) — is visible
  // without a second tap hunt.
  useEffect(() => { if (found) setOpenKey('search') }, [found])
  const toggleGroup = (key: string, el: HTMLElement) => {
    const next = openKey === key ? null : key
    setOpenKey(next)
    if (next) setTimeout(() => el.scrollIntoView({ block: 'start', behavior: 'smooth' }), 420)
  }
  return (
    <Sheet open={open} onClose={onClose} title={t('Choose a voice')} present="voice-picker">
      <input data-present="voice-picker-search" value={query} onChange={(ev) => setQuery(ev.target.value)} placeholder={t('Search voices')} aria-label={t('Search voices')}
        style={{ width: '100%', height: 40, borderRadius: 999, border: '1px solid var(--line)', background: 'var(--surface)', padding: '0 14px', outline: 'none', marginBottom: 10 }} />
      <button className={`pick ${value === null ? 'on' : ''}`} data-present="voice-picker-auto" onClick={() => { onPick(null); onClose() }}>
        <div className="avatar" style={{ background: 'linear-gradient(135deg, var(--accent), var(--violet))', width: 42, height: 42, borderRadius: 13, fontSize: 20 }}>A</div>
        <div className="grow">
          <div className="voice-name">{t('Automatic')}</div>
          <div className="voice-tag">{t('Your default voice for each language — {en} for English, {es} for Spanish', { en: voiceName(st.defaultVoice.en), es: voiceName(st.defaultVoice.es) })}</div>
        </div>
        {value === null && <Check size={20} color="var(--accent)" />}
      </button>
      <div className="vgroups">
        {shownGroups.map((g) => {
          const isOpen = openKey === g.key
          const chosen = value ? g.list.find((v) => v.id === value) : undefined
          return (
            <section key={g.key} className={`vgroup ${isOpen ? 'open' : ''}`} data-group={g.key}>
              <button className="vgroup-head" data-present="voice-picker-group:head" data-group={g.key} aria-expanded={isOpen} onClick={(e) => toggleGroup(g.key, e.currentTarget.parentElement as HTMLElement)}>
                <span className="vgroup-stack" aria-hidden>
                  {g.list.slice(0, 3).map((v) => { const [a, b] = voiceHue(v.id); return <i key={v.id} style={{ background: `linear-gradient(135deg, hsl(${a} 62% 56%), hsl(${b} 58% 32%))` }} /> })}
                </span>
                <span className="vgroup-text">
                  <span className="vgroup-title">{g.key === 'fav' && <Star size={14} fill="var(--accent)" color="var(--accent)" />}{t(g.title)}{g.key !== 'fav' && g.key !== 'pocket' && <span className="vgroup-sub">{t(g.sub)}</span>}</span>
                  <span className="vgroup-meta">{chosen && !isOpen ? <>{t('Selected · ')}<b>{chosen.name}</b></> : `${g.list.length === 1 ? t('{n} voice', { n: 1 }) : t('{n} voices', { n: g.list.length })}${g.key === 'pocket' ? t(' · Classic engine') : ''}`}</span>
                </span>
                <ChevronDown size={20} className="vgroup-chev" />
              </button>
              <div className="vgroup-body"><div>
                {g.list.map((v) => {
                  const fav = st.favorites.includes(v.id)
                  const pick = () => { onPick(v.id); onClose() }
                  return (
                    <div key={v.id} className={`pick ${value === v.id ? 'on' : ''}`} data-present="voice-picker-row" data-voice-id={v.id} role="button" tabIndex={isOpen ? 0 : -1} onClick={pick} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick() } }}>
                      <Avatar voice={v} />
                      <div className="grow">
                        <div className="voice-name"><span className="vn">{v.name}</span><PreviewBtn v={v} tab={isOpen ? 0 : -1} />{(g.key === 'fav' || g.key === 'pocket' || g.key === 'search' || g.key === 'current') && <span className="badge">{v.accent}</span>}{(g.key === 'fav' || g.key === 'search' || g.key === 'current') && v.engine === 'pocket' && <span className="badge">Pocket</span>}</div>
                        <div className="voice-tag">{t(v.tagline)}</div>
                      </div>
                      {value === v.id && <Check size={20} color="var(--accent)" />}
                      <button className={`pick-star ${fav ? 'on' : ''}`} data-present="voice-picker-row:star" data-voice-id={v.id} tabIndex={isOpen ? 0 : -1} aria-pressed={fav} aria-label={fav ? t('Remove {name} from favorites', { name: v.name }) : t('Add {name} to favorites', { name: v.name })}
                        onClick={(e) => { e.stopPropagation(); toggleFavorite(v.id) }}>
                        <FavStar id={v.id} on={fav} size={19} />
                      </button>
                    </div>
                  )
                })}
              </div></div>
            </section>
          )
        })}
      </div>
    </Sheet>
  )
}

function voiceName(id: string) {
  return VOICES.find((v) => v.id === id)?.name ?? id
}

export function EngineNote({ present }: { present?: string }) {
  const e = useStore(engine)
  if (e.status !== 'loading' || e.phase === 'warm') return null
  return (
    <div className="engine-note" data-present={present}>
      <Loader2 size={16} className="spin" color="var(--accent)" />
      {e.phase === 'download'
        ? <><span>{t('Downloading neural voice')}{e.total ? t(' · {a} of {b}', { a: formatBytes(e.loaded), b: formatBytes(e.total) }) : '…'}</span>
            <span className="bar"><i style={{ width: `${Math.round(e.progress * 100)}%` }} /></span></>
        : <span>{t('Getting the neural voice ready…')}</span>}
    </div>
  )
}
