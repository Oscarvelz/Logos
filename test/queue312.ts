// 1.4.312 — the track keys travel the line (Oscar's live report:
// a book opened directly, two texts waiting in the queue, and his
// headset's next/previous stepped SENTENCES instead of tracks).
// The claim's old wall — a line item must hold the stage — is what
// declined the press. Judged here at the real doors: skipNext /
// skipPrev from listen.ts, the claim registered by bubble.ts, the
// record in queue.ts.
//   mode on + line waiting + nothing of the line on stage
//     -> next enters the line at its head; next steps; prev steps back
//   mode off -> the claim declines (the press is the sentence step's)
//   mode on + empty line -> the claim declines
const store = new Map<string, string>()
;(globalThis as any).localStorage = {
  getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
  setItem: (k: string, v: string) => { store.set(k, String(v)) },
  removeItem: (k: string) => { store.delete(k) },
}
;(globalThis as any).window = globalThis
;(globalThis as any).LogosAndroid = {
  playing: () => {}, media: () => {}, mediaF: () => {},
  bubbleNative: () => {}, bubbleNativeStop: () => {},
}
;(globalThis as any).MediaMetadata = class { constructor(init: any) { Object.assign(this, init) } }
const et = new EventTarget()
;(globalThis as any).addEventListener = et.addEventListener.bind(et)
;(globalThis as any).removeEventListener = et.removeEventListener.bind(et)
;(globalThis as any).dispatchEvent = et.dispatchEvent.bind(et)
;(globalThis as any).matchMedia = () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} })
process.on('unhandledRejection', () => {})

const { settings } = await import('../src/lib/settings.ts')
const { queueItems, currentItem, currentIndex, enqueue, clearQueue } = await import('../src/lib/queue.ts')
const { listen, skipNext, skipPrev, loadText } = await import('../src/player/listen.ts')
await import('../src/lib/bubble.ts') // registers the track-skip claim

let pass = 0, fail = 0
const check = (name: string, ok: boolean, extra = '') => { if (ok) { pass++; console.log('PASS', name) } else { fail++; console.log('FAIL', name, extra) } }
const settle = () => new Promise((r) => setTimeout(r, 30))

const BOOK = 'Un libro abierto por su puerta. Su primera frase suena en la sala. La segunda frase sigue a la primera sin prisa.'
const A = 'Alpha text waits in line. It speaks when its turn comes round.'
const B = 'Bravo text waits behind it. It speaks second in the line today.'

settings.set({ copyQueue: true, uiLang: 'es' })
clearQueue()
enqueue(A, 'Alpha', 10)
enqueue(B, 'Bravo', 20)
check('the line holds two tracks', queueItems().length === 2)
check('no line item holds the stage', currentIndex() === -1, `idx=${currentIndex()}`)

// His stage: a book opened directly, not through the line.
loadText(BOOK)
await settle()
check('the book holds the stage, not the line', currentIndex() === -1 && listen.get().text === BOOK)

skipNext()
await settle()
check('next enters the line at its head', currentItem()?.title === 'Alpha', `cur=${currentItem()?.title}`)
check('the head track is the one loaded', listen.get().text === A)

skipNext()
await settle()
check('next steps along the line', currentItem()?.title === 'Bravo', `cur=${currentItem()?.title}`)

skipPrev()
await settle()
check('prev steps back along the line', currentItem()?.title === 'Alpha', `cur=${currentItem()?.title}`)

// Mode off: the claim declines and the line is not entered.
settings.set({ copyQueue: false })
clearQueue()
enqueue(A, 'Alpha', 10)
loadText(BOOK)
await settle()
skipNext()
await settle()
check('mode off: the press is not the line\u2019s', currentIndex() === -1, `idx=${currentIndex()}`)

// Mode on, empty line: the claim declines.
settings.set({ copyQueue: true })
clearQueue()
loadText(BOOK)
await settle()
skipNext()
await settle()
check('empty line: the press is not the line\u2019s', currentIndex() === -1, `idx=${currentIndex()}`)

console.log(fail ? `QUEUE312: ${fail} FAILURES (${pass} passed)` : `QUEUE312: ALL ${pass} PASS`)
process.exit(fail ? 1 : 0)
