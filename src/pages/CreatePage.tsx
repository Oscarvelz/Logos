import { useEffect, useMemo, useRef, useState } from 'react'
import { readClipboard } from '../lib/clipboard.ts'
import { ArrowDownToLine, ClipboardPaste, Library, Pause, Play, RotateCcw, Share2, Sparkles, Square, Wand2 } from 'lucide-react'
import { useStore } from '../lib/store.ts'
import { drafts } from '../lib/drafts.ts'
import { settings } from '../lib/settings.ts'
import { detectLang, estimateSeconds, formatDuration, segmentText, wordCount } from '../lib/text.ts'
import { voiceById, favoriteVoices, LANG_LABEL, type Lang } from '../lib/voices.ts'
import { exportJob, queueExport, cancelExport, resetExport, titleFrom, exportFileName } from '../player/exporter.ts'
import { clipPlayer, playClip, seekClip } from '../player/clip.ts'
import { downloadBlob, formatBytes } from '../lib/audio.ts'
import { engine, POCKET_SIZE_MB, PHONON_SIZE_MB } from '../engine/engine.ts'
import { EngineNote, PreviewBtn, VoicePicker } from '../components/chrome.tsx'
import { Avatar, Range, Seg, toast, useMediaQuery } from '../components/ui.tsx'
import { RecordingsPanel } from '../components/desk.tsx'
import { navigate } from '../lib/router.ts'
import { t } from '../lib/i18n.ts'

export function CreatePage() {
  const d = useStore(drafts)
  const st = useStore(settings)
  const job = useStore(exportJob)
  const e = useStore(engine)
  const [voice, setVoice] = useState<string | null>(st.voiceOverride)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [title, setTitle] = useState('')
  const text = d.create

  // M-40: the Create draft gets the same discipline as the Listen draft
  // (which survives because settings.saveLastText persists it under its
  // own key, debounced): the in-memory drafts store alone loses the
  // Create text on an app restart / full reload, while Listen's comes
  // back. Hydrate once from this page's own key, then persist every
  // change debounced — never before hydration, so a first empty render
  // cannot overwrite the saved draft.
  const hydrated = useRef(false)
  useEffect(() => {
    try {
      const saved = localStorage.getItem('logos.createText')
      if (saved && !drafts.get().create) drafts.set({ create: saved })
    } catch { /* storage blocked: the in-memory draft still works */ }
    hydrated.current = true
  }, [])
  useEffect(() => {
    if (!hydrated.current) return
    const t = setTimeout(() => { try { localStorage.setItem('logos.createText', text) } catch { /* quota/blocked */ } }, 300)
    return () => clearTimeout(t)
  }, [text])

  // The text area closes BETWEEN lines, never through one (the
  // EL TEXTO judgment, 1.4.303 cure): its height is snapped to a
  // whole number of lines at the font it actually renders, on
  // mount and on resize, so the bottom edge can no longer slice
  // a line of text at mid-letter.
  const createTa = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    const snap = () => {
      const el = createTa.current; if (!el) return
      const cs = getComputedStyle(el)
      const pt = parseFloat(cs.paddingTop) || 0, pb = parseFloat(cs.paddingBottom) || 0
      // The true line advance, measured on a hidden clone of the
      // area itself: the computed line-height is a fraction the
      // box does not render by (28.8 css against a real 28.83),
      // and the clip edge is the padding box — the first snap,
      // built on the fraction and the content box, still showed
      // the next line's tops through the bottom padding. The
      // height must land exactly on pt + N whole advances.
      const probe = el.cloneNode() as HTMLTextAreaElement
      probe.removeAttribute('data-present')
      probe.value = Array.from({ length: 20 }, () => 'x').join('\n')
      probe.style.cssText += ';position:absolute;visibility:hidden;height:auto;min-height:0;max-height:none'
      el.parentElement?.appendChild(probe)
      const adv = (probe.scrollHeight - pt - pb) / 20
      probe.remove()
      if (!(adv > 0)) return
      const n = Math.max(3, Math.round((el.clientHeight - pt) / adv))
      el.style.height = `${Math.round(pt + n * adv)}px`
    }
    snap()
    window.addEventListener('resize', snap)
    return () => window.removeEventListener('resize', snap)
  }, [])

  // M-45: ONE counting rule — the page's guard is the engine's own
  // segmentText (the exact function runExport renders with): a text
  // with no letter or digit ("!!! ???", emoji) yields zero segments
  // here exactly as there, so it can no longer pass the page and then
  // silently no-op in the render.
  const speakable = useMemo(() => segmentText(text, st.langMode).length, [text, st.langMode])

  const detected = detectLang(text.slice(0, 4000))
  const lang: Lang = st.langMode === 'auto' ? detected.lang : st.langMode
  const v = voiceById(voice ?? st.defaultVoice[lang])
  const favs = favoriteVoices(st.favorites)

  const elapsed = (Date.now() - job.startedAt) / 1000
  const eta = job.done > 0 ? (elapsed / job.done) * (job.total - job.done) : NaN

  const big = useMediaQuery('(min-width: 1600px)')
  const generate = () => {
    if (!speakable) { toast(t('Add some words first — punctuation alone has nothing to read')); return }
    const r = queueExport(text, { voice, speed: st.exportSpeed, format: st.format, title, origin: 'create' })
    if (r === 'queued') toast(t('Queued — it starts after the audio being made now'), { label: t('Library'), run: () => navigate('library') })
    else if (r === 'duplicate') toast(t('Already making that audio — find it in your Library when it’s ready'), { label: t('Library'), run: () => navigate('library') })
  }

  return (
    <div className="page wide create-page">
      <div className="page-head" data-present="create-head">
        <div>
          <h1 className="page-title">{t('Create')}</h1>
          <p className="page-sub">{t('Turn any text into an audio file to keep.')}</p>
        </div>
      </div>

      <div className="create-grid">
        <div>
          <div className="create-tray">
            <div className="create-tray-label">{t('The text')}</div>
            <div className="card" style={{ overflow: 'hidden' }}>
              <div className="editor">
                <textarea ref={createTa} data-present="create-editor" value={text} onChange={(ev) => drafts.set({ create: ev.target.value })} placeholder={t('What should Logos record?')} aria-label={t('Text to render')} lang={lang} />
                <div className="editor-bar">
                  {/* The count stands first, directly under the
                      text window and a step smaller; the buttons
                      drop below it (Oscar, 2026-12-20: «pasa este
                      texto debajo de la linea de texto, en su
                      lugar. Haz el texto un poco más pequeño» and
                      the buttons moved so the count sits well
                      under the window). */}
                  <div className="editor-meta one-line" data-present="create-meta">{t('{n} words', { n: wordCount(text).toLocaleString() })} · ≈ {formatDuration(estimateSeconds(text, st.exportSpeed))}</div>
                  <button className="icon-btn" data-present="create-paste" title={t('Paste')} aria-label={t('Paste')} onClick={async () => {
                    try { const c = await readClipboard(); if (c.trim()) drafts.set({ create: c }) } catch { toast(t('Clipboard blocked — long-press to paste')) }
                  }}><ClipboardPaste size={21} /></button>
                  <button className="btn sm ghost" data-present="create-use-listen" onClick={() => drafts.set({ create: drafts.get().listen })} disabled={!d.listen.trim()}>{t('Use Listen text')}</button>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="stack">
          {job.status === 'running' && job.origin !== 'listen' ? (
            <div className="card card-pad" data-present="create-progress" style={{ textAlign: 'center' }}>
              <Ring value={job.total ? job.done / job.total : 0} />
              <div style={{ fontWeight: 700, fontSize: 17 }}>{t('Rendering {d} of {t}', { d: job.done, t: job.total })}</div>
              <div className="muted small mono" style={{ margin: '4px 0 14px' }}>
                {t('{d} of audio', { d: formatDuration(job.audioSec) })} · {isFinite(eta) ? t('about {x} left', { x: formatDuration(eta) }) : e.status === 'loading' ? t('waiting for the voice model') : t('starting')}
              </div>
              <button className="btn" data-present="create-cancel" onClick={cancelExport}><Square size={16} /> {t('Cancel')}</button>
              <EngineNote present="create-engine-note" />
            </div>
          ) : job.status === 'done' && job.result && job.origin !== 'listen' ? (
            <Result onAgain={() => { resetExport(); setTitle('') }} />
          ) : (
            <>
              <div>
                <div className="create-tray">
                  <div className="create-tray-label">{t('The voice')}</div>
                  <div className="card card-pad">
                    <div className="create-voice-grid" data-present="create-voice-row">
                      <button className={`chip ${voice === null ? 'accent' : ''}`} data-present="create-voice-chip" data-voice-id="auto" onClick={() => setVoice(null)}><Wand2 size={15} /> Auto</button>
                      {favs.map((f) => <button key={f.id} className={`chip ${voice === f.id ? 'accent' : ''}`} data-present="create-voice-chip" data-voice-id={f.id} onClick={() => setVoice(f.id)}>{f.name}</button>)}
                      <button className="chip" onClick={() => setPickerOpen(true)}>{t('More…')}</button>
                    </div>
                    {v && (
                      <div className="create-chosen" data-present="create-voice-chosen">
                        <Avatar voice={v} />
                        <div className="grow"><div className="voice-name">{v.name} <span className="badge">{v.accent}</span></div><div className="voice-tag">{voice === null ? t('Switches per paragraph language') : t(v.tagline)}</div></div>
                        <PreviewBtn v={v} tab={0} anchor={false} />
                      </div>
                    )}
                    <div className="create-lang-line">{st.langMode === 'auto' ? t('Auto-detect · {l}', { l: LANG_LABEL[detected.lang] }) : LANG_LABEL[st.langMode]}</div>
                  </div>
                </div>
              </div>
              <div>
                <div className="create-tray">
                  <div className="create-tray-label">{t('The output')}</div>
                  <div className="card card-pad stack">
                    <div data-present="create-speed">
                      <div className="field-label"><span>{t('Speed')}</span><span className="mono">{st.exportSpeed.toFixed(2)}×</span></div>
                      <Range label={t('Export speed')} min={0.6} max={1.6} step={0.05} value={st.exportSpeed} onChange={(x) => settings.set({ exportSpeed: x })} />
                    </div>
                    <div className="create-div" />
                    <div data-present="create-format">
                      <div className="field-label"><span>{t('Format')}</span><span className="muted">{st.format === 'mp3' ? t('128 kbps · small') : t('Lossless · large')}</span></div>
                      <Seg value={st.format} onChange={(f) => settings.set({ format: f })} options={[{ value: 'mp3', label: 'MP3' }, { value: 'wav', label: 'WAV' }]} label={t('Format')} />
                    </div>
                    <div className="create-div" />
                    <div>
                      <div className="field-label"><span>{t('Title')}</span></div>
                      <input data-present="create-title" value={title} onChange={(ev) => setTitle(ev.target.value)} placeholder={text ? titleFrom(text) : t('Untitled')}
                        style={{ width: '100%', height: 48, borderRadius: 14, border: '1px solid var(--line)', background: 'var(--surface)', padding: '0 14px', outline: 'none' }} />
                    </div>
                  </div>
                </div>
              </div>
              <div className="create-summary">{t('{n} words', { n: wordCount(text).toLocaleString() })} · ≈ {formatDuration(estimateSeconds(text, st.exportSpeed))} · {st.format.toUpperCase()}{v ? <> · {v.name} ({v.accent})</> : null}</div>
              <button className="btn primary block" data-present="create-generate" onClick={generate} disabled={!speakable} style={{ height: 56, fontSize: 16 }}><Sparkles size={18} /> {t('Generate audio')}</button>
              {e.status !== 'ready' && <p className="muted small" style={{ margin: 0, textAlign: 'center' }}>{t('First run downloads the neural voice (~{n} MB), then works offline.', { n: e.kind === 'phonon' ? PHONON_SIZE_MB : POCKET_SIZE_MB })}</p>}
              {job.status === 'error' && <div className="error-note" data-present="create-error">{job.error}</div>}
            </>
          )}
        </div>
        {big && <RecordingsPanel />}
      </div>

      <VoicePicker open={pickerOpen} onClose={() => setPickerOpen(false)} value={voice} onPick={setVoice} />
    </div>
  )
}

function Ring({ value }: { value: number }) {
  const r = 52
  const c = 2 * Math.PI * r
  return (
    <svg className="progress-ring" viewBox="0 0 120 120" aria-hidden>
      <circle cx="60" cy="60" r={r} fill="none" stroke="var(--surface-3)" strokeWidth="6" />
      <circle cx="60" cy="60" r={r} fill="none" stroke="var(--accent)" strokeWidth="6" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - value)} transform="rotate(-90 60 60)" style={{ transition: 'stroke-dashoffset .5s var(--ease)' }} />
      <text x="60" y="68" textAnchor="middle" fontSize="26" fontFamily="var(--font-display)" fill="var(--text)">{Math.round(value * 100)}%</text>
    </svg>
  )
}

function Result({ onAgain }: { onAgain: () => void }) {
  const job = useStore(exportJob)
  const cp = useStore(clipPlayer)
  const { blob, meta } = job.result!
  const key = `clip:${meta.id}`
  const playing = cp.key === key && cp.playing
  const progress = cp.key === key && cp.duration ? cp.time / cp.duration : 0
  // M-46: the exporter's session-unique, safe-alphabet name (see exporter.ts).
  const filename = useMemo(() => exportFileName(meta.title, meta.format), [meta.id, meta.title, meta.format])
  const share = async () => {
    const file = new File([blob], filename, { type: blob.type })
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], title: meta.title }) } catch { /* cancelled */ }
    } else downloadBlob(blob, filename, true)
  }
  return (
    <div className="card card-pad stack" data-present="create-result">
      <div className="row">
        <button className="play-btn" style={{ width: 64, height: 64 }} onClick={() => playClip(key, blob, { title: meta.title })} aria-label={playing ? t('Pause') : t('Play')}>
          {playing ? <Pause size={26} fill="currentColor" /> : <Play size={26} fill="currentColor" style={{ marginLeft: 3 }} />}
        </button>
        <div className="grow">
          <div className="clip-title">{meta.title}</div>
          <div className="clip-meta"><span>{formatDuration(meta.duration)}</span><span>{meta.format.toUpperCase()}</span><span>{formatBytes(meta.size)}</span><span>{t('Saved to Library')}</span></div>
        </div>
      </div>
      <div className="clip-bar" data-present="create-result-seek" style={{ height: 6 }} onClick={(ev) => { const r = (ev.currentTarget as HTMLElement).getBoundingClientRect(); if (cp.key === key) seekClip((ev.clientX - r.left) / r.width) }}>
        <i style={{ width: `${progress * 100}%` }} />
      </div>
      <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
        <button className="btn primary grow" data-present="create-result-download" onClick={() => downloadBlob(blob, filename)}><ArrowDownToLine size={18} /> {t('Download {f}', { f: meta.format.toUpperCase() })}</button>
        <button className="btn" data-present="create-result-share" onClick={share}><Share2 size={18} /> {t('Share')}</button>
      </div>
      <div className="row" style={{ gap: 8 }}>
        <button className="btn ghost grow" data-present="create-result-library" onClick={() => navigate('library')}><Library size={18} /> {t('Library')}</button>
        <button className="btn ghost grow" data-present="create-result-new" onClick={onAgain}><RotateCcw size={18} /> {t('New')}</button>
      </div>
    </div>
  )
}
