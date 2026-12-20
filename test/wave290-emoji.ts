/**
 * Wave 290 bench — the built-in emoji names (Oscar's order: «no voy a
 * crear un diccionario manualmente para cada emoji»), plus the two
 * pipeline facts the layer stands on: the dictionary fires FIRST (a
 * taught entry always wins over a built-in name), and an emoji-only
 * line now survives segmentation (it has a name to say) while a
 * punctuation-only line still dies.
 */
const store = new Map<string, string>()
;(globalThis as any).localStorage = {
  getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
  setItem: (k: string, v: string) => { store.set(k, String(v)) },
  removeItem: (k: string) => { store.delete(k) },
}
// The dictionary is seeded before the imports so the module cache
// loads it; it is then emptied through savePronEntries itself — the
// app's own door — for the built-in-name legs.
store.set('logos.pronounce.v1', JSON.stringify([{ from: '🔥', to: 'Fire', lang: 'es' }]))
const { nameEmojis } = await import('../src/lib/emoji.ts')
const { speakable, segmentText } = await import('../src/lib/text.ts')
const { savePronEntries } = await import('../src/lib/pronounce.ts')

let fails = 0
const eq = (got: string, want: string, label: string) => {
  const ok = got === want
  if (!ok) fails++
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}: ${JSON.stringify(got)}${ok ? '' : ` (want ${JSON.stringify(want)})`}`)
}

// The dictionary fires first — a taught entry beats the built-in name
eq(speakable('Esto es 🔥 puro.', 'es'), 'Esto es Fire puro.', 'taught entry wins over built-in name')
savePronEntries([])

// The built-in names, Spanish and English
eq(speakable('El Círculo ❄️ se reúne hoy.', 'es'), 'El Círculo copo de nieve se reúne hoy.', 'es snowflake named')
eq(speakable('It is 🔥 today.', 'en'), 'It is fire today.', 'en fire named')
eq(nameEmojis('Muy bien 👍🏽 gracias', 'es'), 'Muy bien pulgar hacia arriba gracias', 'skin tone stripped')
eq(nameEmojis('La 👨‍👩‍👧 llegó', 'es'), 'La familia llegó', 'known ZWJ sequence named whole')
eq(nameEmojis('El 🐻‍❄️ nada', 'es'), 'El 🐻‍❄️ nada', 'unknown ZWJ sequence left standing')
eq(nameEmojis('Vivo en 🇳🇮 ahora', 'es'), 'Vivo en bandera de Nicaragua ahora', 'known flag named')
eq(nameEmojis('La 🇬🇧 ganó', 'es'), 'La bandera del Reino Unido ganó', 'flag with article contracts')
eq(nameEmojis('The 🇬🇧 won', 'en'), 'The flag of the United Kingdom won', 'flag in English')
eq(nameEmojis('Una 🇦🇶 lejana', 'es'), 'Una bandera lejana', 'unknown flag named generically')
eq(nameEmojis('Pulsa 1️⃣ ahora', 'es'), 'Pulsa 1 ahora', 'keycap keeps its digit')
eq(nameEmojis('Un 🦤 extinto', 'es'), 'Un 🦤 extinto', 'unknown emoji left standing')
eq(nameEmojis('hola🔥', 'es'), 'hola fuego', 'glued emoji gets its spaces')
eq(nameEmojis('Esto es 🔥', undefined), 'Esto es 🔥', 'no language, no naming')

// Segmentation: an emoji-only line survives; a punctuation line dies
const only = segmentText('🔥')
eq(String(only.length), '1', 'emoji-only line becomes a segment')
const dash = segmentText('Capítulo uno.\n\n---\n\nSigue el texto.')
eq(String(dash.length), '2', 'punctuation-only line still dies')
eq(speakable('Esto es 🔥'), 'Esto es 🔥', 'estimate path (no lang) untouched')

console.log(fails === 0 ? 'WAVE290 ALL PASS' : `WAVE290 ${fails} FAILURES`)
process.exit(fails === 0 ? 0 : 1)
