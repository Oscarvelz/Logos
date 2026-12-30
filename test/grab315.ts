// 1.4.315 — the double-tap is the whole petition (Oscar): take
// the link, paste it, and press play in the bubble. The shell's
// eyes took the link; it waits in the grab slot; the page pulls
// it, converts it in the background, and the text takes the
// paste road — playing at once, the app never opened. Judged
// here at the real doors: the grab pull in bubble.ts, the real
// fetchWebText (its Jina relay fed by a stub fetch), and
// playClipboardText's stage in listen.ts.
//   a taken link converts and plays, and reports true
//   a failed conversion reports false and takes no stage
//   with the queue ON the grab still plays directly (a play
//     order, not an arrival)
const store = new Map<string, string>()
;(globalThis as any).localStorage = {
  getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
  setItem: (k: string, v: string) => { store.set(k, String(v)) },
  removeItem: (k: string) => { store.delete(k) },
}
;(globalThis as any).window = globalThis
;(globalThis as any).document = { addEventListener: () => {}, hidden: false }
let grabSlot = ''
const grabResults: boolean[] = []
;(globalThis as any).LogosAndroid = {
  playing: () => {}, media: () => {}, mediaF: () => {},
  bubbleNative: () => {}, bubbleNativeStop: () => {},
  bubbleState: () => '{}',
  bubbleClip: () => '',
  bubbleGrab: () => { const g = grabSlot; grabSlot = ''; return g },
  bubbleGrabResult: (ok: boolean) => { grabResults.push(ok) },
}
;(globalThis as any).MediaMetadata = class { constructor(init: any) { Object.assign(this, init) } }
const et = new EventTarget()
;(globalThis as any).addEventListener = et.addEventListener.bind(et)
;(globalThis as any).removeEventListener = et.removeEventListener.bind(et)
;(globalThis as any).dispatchEvent = et.dispatchEvent.bind(et)
;(globalThis as any).matchMedia = () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} })
process.on('unhandledRejection', () => {})

let fetchDown = false
;(globalThis as any).fetch = async (url: string) => {
  if (fetchDown) throw new Error('network down')
  if (String(url).startsWith('https://r.jina.ai/')) {
    return {
      ok: true,
      json: async () => ({ data: { title: 'La nota del día', content: '# La nota del día\n\nEl consejo aprobó el plan anual el martes por la mañana en sesión abierta. Las familias del condado recibirán apoyo directo durante el invierno, con pagos mensuales y visitas de seguimiento. La directora dijo que el programa empieza en enero y que las inscripciones abren la semana próxima en las oficinas del centro. Los vecinos presentes celebraron la medida y pidieron que el apoyo llegue también a las zonas rurales del condado. El presupuesto aprobado cubre seis meses de operación y dos equipos nuevos de trabajo social en la región norte.' } }),
    }
  }
  throw new Error('no other road')
}

const { settings } = await import('../src/lib/settings.ts')
const { listen } = await import('../src/player/listen.ts')
const { initBubble } = await import('../src/lib/bubble.ts')
const { queueItems, clearQueue } = await import('../src/lib/queue.ts')

let pass = 0, fail = 0
const check = (name: string, ok: boolean, extra = '') => { if (ok) { pass++; console.log('PASS', name) } else { fail++; console.log('FAIL', name, extra) } }
const settle = (ms = 60) => new Promise((r) => setTimeout(r, ms))

settings.set({ uiLang: 'es', copyQueue: false })
initBubble()
await settle()

// A taken link converts and plays.
grabSlot = JSON.stringify({ u: 'https://example.com/la-nota-del-dia' })
;(globalThis as any).dispatchEvent(new Event('logosandroid-grab'))
await settle(300)
check('the converted text holds the stage', listen.get().active && listen.get().text.includes('El consejo aprobó el plan anual'), `text=${listen.get().text.slice(0, 60)}`)
check('success reported to the shell', grabResults.length === 1 && grabResults[0] === true, `results=${grabResults}`)

// A failed conversion reports false and takes no stage.
const before = listen.get().text
fetchDown = true
grabSlot = JSON.stringify({ u: 'https://example.com/otra-nota' })
;(globalThis as any).dispatchEvent(new Event('logosandroid-grab'))
await settle(300)
check('failure reported to the shell', grabResults.length === 2 && grabResults[1] === false, `results=${grabResults}`)
check('the stage is untouched by the failure', listen.get().text === before)
fetchDown = false

// With the queue ON the grab still plays directly.
settings.set({ copyQueue: true })
clearQueue()
grabSlot = JSON.stringify({ u: 'https://example.com/la-nota-del-dia' })
;(globalThis as any).dispatchEvent(new Event('logosandroid-grab'))
await settle(300)
check('queue on: the grab takes the stage at once', listen.get().text.includes('El consejo aprobó el plan anual'), `text=${listen.get().text.slice(0, 60)}`)
check('queue on: nothing was lined up instead', queueItems().length === 0, `items=${queueItems().length}`)
check('the second success reported', grabResults.length === 3 && grabResults[2] === true, `results=${grabResults}`)

console.log(`grab315: ${pass} pass, ${fail} fail`)
process.exit(fail ? 1 : 0)
