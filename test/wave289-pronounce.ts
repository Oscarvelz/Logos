// 1.4.289 — the pronunciation dictionary vs the variation selector.
// Oscar's first dictionary (his screenshot, 2026-12-19) taught the
// two circle names; the ice name silently failed whenever the
// copied text carried the snowflake WITHOUT its variation selector
// (❄ U+2744 alone vs ❄️ U+2744 U+FE0F in the entry). Same sign to
// the eye, different string to the matcher. The matcher now strips
// the selectors on both sides and tolerates one after any
// character of a key.
const store = new Map<string, string>()
;(globalThis as any).localStorage = {
  getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
  setItem: (k: string, v: string) => { store.set(k, String(v)) },
  removeItem: (k: string) => { store.delete(k) },
}
const hisFour = [
  { from: '🔥', to: 'Fire', lang: 'es' },
  { from: 'Círculo 🔥', to: 'Círculo de fuego', lang: 'es' },
  { from: 'Círculo de 🔥', to: 'Wheel fire', lang: 'en' },
  { from: 'Círculo ❄️', to: 'Wheel ice', lang: 'en' },
]
store.set('logos.pronounce.v1', JSON.stringify(hisFour))

const { applyPron, savePronEntries } = await import('../src/lib/pronounce.ts')

let fails = 0
function check(name: string, got: string, want: string) {
  const ok = got === want
  if (!ok) fails++
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}\n  got:  ${got}\n  want: ${want}`)
}

// His four entries, exactly as taught
check('es full fire name', applyPron('El Círculo 🔥 se reúne hoy.', 'es'), 'El Círculo de fuego se reúne hoy.')
check('en ice, selector in text', applyPron('The Círculo ❄️ ships today.', 'en'), 'The Wheel ice ships today.')
check('en ice, NO selector in text', applyPron('The Círculo ❄ ships today.', 'en'), 'The Wheel ice ships today.')
check('en de-form', applyPron('The Círculo de 🔥 ships today.', 'en'), 'The Wheel fire ships today.')
check('es bare fire', applyPron('Eso es 🔥 puro.', 'es'), 'Eso es Fire puro.')

// The completed dictionary (the two Spanish readings added): the
// longest name wins over the bare sign inside it, in Spanish too
savePronEntries([...hisFour,
  { from: 'Círculo de 🔥', to: 'Círculo de fuego', lang: 'es' },
  { from: 'Círculo ❄️', to: 'Círculo de hielo', lang: 'es' },
] as any)
check('es de-form, completed', applyPron('El Círculo de 🔥 avanza.', 'es'), 'El Círculo de fuego avanza.')
check('es ice, completed', applyPron('El Círculo ❄️ también avanza.', 'es'), 'El Círculo de hielo también avanza.')
check('es ice bare sign, completed', applyPron('El Círculo ❄ también avanza.', 'es'), 'El Círculo de hielo también avanza.')

// The tolerance runs both ways and harms nothing else
savePronEntries([{ from: '♥', to: 'corazón', lang: 'es' }] as any)
check('bare entry, selector in text', applyPron('Te quiero ♥️ mucho.', 'es'), 'Te quiero corazón mucho.')
savePronEntries([{ from: 'pan', to: 'pahn', lang: 'en' }] as any)
check('plain word untouched by the change', applyPron('El pan nuestro.', 'es'), 'El pan nuestro.')
check('plain word still fires', applyPron('Fresh pan daily.', 'en'), 'Fresh pahn daily.')

console.log(fails === 0 ? 'ALL PASS' : `${fails} FAILURES`)
process.exit(fails === 0 ? 0 : 1)
