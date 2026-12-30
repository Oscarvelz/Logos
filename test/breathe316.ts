// 1.4.316 — the loading breath's truth table (Oscar): the
// bubble breathes while the engine works on the audio of a
// session that has not sounded yet — rendering, building its
// cushion, loading its model under a standing start — and
// stands still from the first sound on, stalls included. An
// errored, finished or departed session never breathes.
// Judged at the pure door the push itself uses.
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
  bubbleState: () => '{}',
}
;(globalThis as any).MediaMetadata = class { constructor(init: any) { Object.assign(this, init) } }
const et = new EventTarget()
;(globalThis as any).addEventListener = et.addEventListener.bind(et)
;(globalThis as any).removeEventListener = et.removeEventListener.bind(et)
;(globalThis as any).dispatchEvent = et.dispatchEvent.bind(et)
;(globalThis as any).matchMedia = () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} })
process.on('unhandledRejection', () => {})

const { loadingFlag } = await import('../src/lib/bubble.ts')

let pass = 0, fail = 0
const check = (name: string, ok: boolean) => { if (ok) { pass++; console.log('PASS', name) } else { fail++; console.log('FAIL', name) } }
const base = { buffering: false, cushion: false, active: true, error: false, finished: false, sounded: false }

check('rendering, not yet sounded: breathes', loadingFlag({ ...base, buffering: true }) === 1)
check('cushion building, not yet sounded: breathes', loadingFlag({ ...base, cushion: true }) === 1)
check('rendering after it sounded: still', loadingFlag({ ...base, buffering: true, sounded: true }) === 0)
check('cushion after it sounded: still', loadingFlag({ ...base, cushion: true, sounded: true }) === 0)
check('errored while loading: still', loadingFlag({ ...base, buffering: true, error: true }) === 0)
check('finished: still', loadingFlag({ ...base, cushion: true, finished: true }) === 0)
check('no session: still', loadingFlag({ ...base, buffering: true, active: false }) === 0)
check('sounding, nothing loading: still', loadingFlag({ ...base }) === 0)

console.log(`breathe316: ${pass} pass, ${fail} fail`)
process.exit(fail ? 1 : 0)
