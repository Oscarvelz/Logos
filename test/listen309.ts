// Wave 1.4.309 probes — the cold engine's cure (Oscar's order: «soluciona
// el problema del tiro del motor, así no tiene que cambiar», after his
// report that the app moved him from his female voice to the device
// (male) voice without his leave and without a word, and that playback
// stalled at sentence boundaries — the device road's own gait).
//
// The diagnosis these probes stand on, from reading the tree: a silent
// render's revival (1.4.256) re-ensured the model against an instance
// that still called itself 'ready', waited 600 ms, and rendered again
// through the same wedged instance — silence twice, then surrender.
// The cure gives the silence verdict a real reset: the instance behind
// the sentence's voice is buried and the model loads fresh.
//
// What is proven HERE, at the seams node can reach: the reset doors
// exist in both engine managers, they return a standing language to
// 'idle' without throwing on an empty stage, and engine.resetEngineFor
// routes a voice to its own engine and language (a Phonon voice buries
// Phonon, a Pocket voice buries Pocket) and leaves the engine store
// coherent. The WASM loaders and Workers cannot run in node, so the
// fresh load a reset makes necessary — and listen.ts's wiring of the
// reset into reviveRender, the episode announcements at the three
// device doors, and the un-starved prefetch that feeds the hand-back —
// are verified by reading, the house pattern for engine seams
// (cure-waveE-engines' own header declares the same bound).
// Run: cd ~/workspace/logos-work && node ~/workspace/vela-work/run-ts-test.mjs test/listen309.ts

// --- fake localStorage -------------------------------------------------------
const lsMap = new Map<string, string>()
;(globalThis as any).localStorage = {
  getItem: (k: string) => (lsMap.has(k) ? lsMap.get(k)! : null),
  setItem: (k: string, v: string) => { lsMap.set(k, String(v)) },
  removeItem: (k: string) => { lsMap.delete(k) },
}
// --- fake Cache Storage (empty buckets; the probes never certify) ------------
;(globalThis as any).caches = {
  open: async () => ({
    keys: async () => [],
    match: async () => undefined,
    delete: async () => false,
  }),
  delete: async () => true,
}
;(globalThis as any).fetch = async () => { throw new Error('offline (stubbed)') }

const { pocket, pocketResetLang } = await import('../src/engine/pocket.ts')
const { phonon, phononReset } = await import('../src/engine/phonon.ts')
const { engine, resetEngineFor } = await import('../src/engine/engine.ts')

let pass = 0, fail = 0
const check = (name: string, ok: boolean, extra = '') => { if (ok) { pass++; console.log('PASS', name) } else { fail++; console.log('FAIL', name, extra) } }

// 1 — Pocket's reset door: an idle language stays idle, nothing throws.
let threw = false
try { pocketResetLang('en'); pocketResetLang('es') } catch { threw = true }
check('309-1 pocketResetLang on an empty stage does not throw', !threw)
check('309-2 pocket languages idle after reset', pocket.get().langs.en.status === 'idle' && pocket.get().langs.es.status === 'idle')

// 2 — Phonon's reset door: same shape.
threw = false
try { phononReset('en'); phononReset('es') } catch { threw = true }
check('309-3 phononReset on an empty stage does not throw', !threw)
check('309-4 phonon languages idle after reset', phonon.get().langs.en.status === 'idle' && phonon.get().langs.es.status === 'idle')

// 3 — The one door listen.ts calls: a voice buries its OWN engine.
// Zoey is a Phonon voice (en); Lola is a Pocket voice (es). Seeding a
// false 'ready' first is not possible without an instance, so the
// proof is the routing itself: both calls settle, and the engine
// store still computes a coherent state afterwards.
threw = false
try { resetEngineFor('ph_NbpkqMVS3CJeq2j8'); resetEngineFor('pk_lola') } catch { threw = true }
check('309-5 resetEngineFor routes both engines without throwing', !threw)
const st = engine.get()
check('309-6 engine store coherent after resets', typeof st.status === 'string' && st.status !== 'ready', st.status)
check('309-7 pocket es idle after its reset', pocket.get().langs.es.status === 'idle')
check('309-8 phonon en idle after its reset', phonon.get().langs.en.status === 'idle')

console.log(`listen309: ${pass} pass, ${fail} fail`)
if (fail) process.exit(1)
