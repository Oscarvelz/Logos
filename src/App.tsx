import { useEffect } from 'react'
import { useRoute } from './lib/router.ts'
import { useStore } from './lib/store.ts'
import { settings, applyTheme } from './lib/settings.ts'
import { t, applyUiLang } from './lib/i18n.ts'
import { listen, installMediaSession } from './player/listen.ts'
import { initBubble } from './lib/bubble.ts'
import { startNotifReader } from './lib/notif-reader.ts'
import { startListenStats } from './lib/listen-stats.ts'
import { initResumeTracking } from './lib/resume.ts'
import { navPin, playerLow } from './lib/navpin.ts'
import { isModelCached, ensureModel, lastLoadCrashed, removeLegacyEngine, removeKokoroCaches } from './engine/engine.ts'
import { refreshLibrary } from './lib/library.ts'
import { BottomNav, SideRail, StatusPill, MiniPlayer, BubbleMark } from './components/chrome.tsx'
import { Toasts, ConfirmHost } from './components/ui.tsx'
import { sweepTempBooks } from './lib/books.ts'
import { KeepAskSheet } from './components/shelf.tsx'
import { ListenPage } from './pages/ListenPage.tsx'
import { CreatePage } from './pages/CreatePage.tsx'
import { LibraryPage } from './pages/LibraryPage.tsx'
import { VoicesPage } from './pages/VoicesPage.tsx'
import { SettingsPage } from './pages/SettingsPage.tsx'
import { BookPage } from './pages/BookPage.tsx'
import { PresentationHost, presentationLaunch } from './lib/presentation-host.tsx'
import { PresentationOffer } from './lib/presentation-search.tsx'

const PAGES = { listen: ListenPage, create: CreatePage, library: LibraryPage, voices: VoicesPage, settings: SettingsPage, book: BookPage }

export default function App() {
  const route = useRoute()
  const st = useStore(settings)
  const s = useStore(listen)
  const presLaunch = useStore(presentationLaunch)

  useEffect(() => { applyTheme(st.theme) }, [st.theme])
  // The notification ear's reader (1.4.294): lives at the root so
  // it hears while any page stands — its own gates (in the app,
  // the listening on, an app chosen) are judged on every poll.
  useEffect(() => { startNotifReader() }, [])
  useEffect(() => { startListenStats() }, [])
  useEffect(() => { applyUiLang() }, [st.uiLang])
  // The electric themes' ambient beams pause while the tab is
  // hidden (Weekly's discipline): html[data-hidden] stills every
  // animation in the sheet, the beams above all.
  useEffect(() => {
    const onVis = () => { if (document.hidden) document.documentElement.dataset.hidden = '1'; else delete document.documentElement.dataset.hidden }
    document.addEventListener('visibilitychange', onVis)
    onVis()
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [])
  useEffect(() => {
    if (st.theme !== 'system') return
    const mq = matchMedia('(prefers-color-scheme: dark)')
    const on = () => applyTheme('system')
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [st.theme])

  useEffect(() => {
    installMediaSession()
    initBubble()
    initResumeTracking()
    void refreshLibrary()
    void sweepTempBooks()
    // Model already on this device? Warm it up in the background (offline-ready).
    // Skipped when the last start never finished (the tab crashed), so a bad
    // load can never turn into a reload loop; play still loads it on demand.
    void removeLegacyEngine()
    void removeKokoroCaches()
    if (!lastLoadCrashed()) void isModelCached().then((cached) => { if (cached) ensureModel().catch(() => {}) })
  }, [])

  // Immersive listening (phone): while Listen plays, the bottom nav slides away and
  // the player glides into its space. Hiding waits a beat so a quick play/pause tap
  // never starts an animation; showing is immediate. Ended, errors (playing goes
  // false) and leaving Listen all bring the nav back.
  const pin = useStore(navPin)
  const low = useStore(playerLow)
  // 1.4.251 (Oscar): the lowered player borrows the same immersive
  // house — with the player lowered in the quiet hours, the bottom
  // bar slides away exactly as it does for a reading, and the
  // player settles into its place. The pin still vetoes both.
  const immersive = route === 'listen' && !pin.pinned && ((s.playing && !s.error) || low.lowered)
  // The pin (1.4.115) is a per-playing-session courtesy: when the audio
  // stops, it clears, so the next play starts immersive as designed.
  useEffect(() => { if (!s.playing && navPin.get().pinned) navPin.set({ pinned: false }) }, [s.playing])
  // The lowered player's rail (1.4.251): the rail stands outside the
  // page, so the lowered state is announced at the root, where the
  // stylesheet can slide it away and let the page widen over its
  // seat — the five seats (Listen, Voices, Create, Library,
  // Settings) hide on the tablet too, not only the phone's bar.
  useEffect(() => {
    const root = document.documentElement
    if (low.lowered && route === 'listen') root.dataset.playerLow = '1'
    else delete root.dataset.playerLow
  }, [low.lowered, route])
  useEffect(() => {
    const root = document.documentElement
    if (!immersive) { delete root.dataset.immersive; return }
    // The player only glides down when it is docked at the bottom of the screen
    // (sticky); when the page is short and it sits in the flow, it stays put.
    const dock = () => {
      const c = document.querySelector<HTMLElement>('.listen-page .player-card')
      if (!c) return
      const ty = new DOMMatrixReadOnly(getComputedStyle(c).transform === 'none' ? undefined : getComputedStyle(c).transform).m42
      const navTop = document.querySelector('.nav')?.getBoundingClientRect().height ?? 0
      const bottom = c.getBoundingClientRect().bottom - ty
      const docked = bottom >= innerHeight - navTop - 40
      if (docked) root.dataset.dock = '1'; else delete root.dataset.dock
    }
    const t = setTimeout(() => { dock(); root.dataset.immersive = '1' }, 220)
    addEventListener('scroll', dock, { passive: true })
    addEventListener('resize', dock)
    return () => { clearTimeout(t); removeEventListener('scroll', dock); removeEventListener('resize', dock) }
  }, [immersive])

  const Page = PAGES[route]
  const showMini = s.active && route !== 'listen' && (s.playing || s.current > 0 || s.mode !== null)
  // While a presentation module runs, the player owns the screen
  // whole — the sealed fiction stage replaces the shell, and the
  // shell returns unchanged when the module ends (any ending).
  if (presLaunch.current) return <PresentationHost />

  return (
    <>
      <div className="aurora" />
      <div className="grain" />
      <div className="shell">
        <SideRail />
        <div className="main">
          <header className="topbar">
            <div className="brand"><BubbleMark /><a className="brand-name-link" href="#/listen" aria-label={t('Logos home')}><span className="brand-name">Logos</span></a></div>
            <div className="spacer" />
            <StatusPill />
            <div className="topbar-fade" aria-hidden="true" />
          </header>
          <main key={route === 'book' ? location.hash : route} className="page-host" style={{ display: 'contents' }}>
            {route === 'listen' && <PresentationOffer />}
            <PageWrap mini={showMini}><Page /></PageWrap>
          </main>
        </div>
      </div>
      <MiniPlayer />
      <BottomNav />
      <Toasts />
      <KeepAskSheet />
      <ConfirmHost />
    </>
  )
}

function PageWrap({ mini, children }: { mini: boolean; children: React.ReactNode }) {
  // Pages render their own `.page` root; add bottom room when the mini player shows.
  useEffect(() => {
    document.querySelectorAll('.page').forEach((el) => el.classList.toggle('has-mini', mini))
  })
  return <>{children}</>
}
