// 1.4.301 — skip while reading: the voice steps over the asides
// and links the switches name; the text itself stays whole, and a
// bracket that never closes never eats the rest of the sentence.
import { applyReadSkips } from '../src/lib/text.ts'

let pass = 0, fail = 0
const eq = (got: string, want: string, name: string) => {
  if (got === want) { pass++; console.log('ok', name) } else { fail++; console.log('FAIL', name, '→ got', JSON.stringify(got), 'want', JSON.stringify(want)) }
}
const NONE = { skipParens: false, skipBrackets: false, skipBraces: false, skipLinks: false }
const P = { ...NONE, skipParens: true }
const B = { ...NONE, skipBrackets: true }
const ALL = { skipParens: true, skipBrackets: true, skipBraces: true, skipLinks: true }

eq(applyReadSkips('La casa (que era grande) sigue en pie.', NONE), 'La casa (que era grande) sigue en pie.', 'all switches off: the text is untouched')
eq(applyReadSkips('La casa (que era grande) sigue en pie.', P), 'La casa sigue en pie.', 'parentheses step over their aside')
eq(applyReadSkips('El dato (véase (la nota 4) del anexo) cierra el caso.', P), 'El dato cierra el caso.', 'nested parentheses fall together')
eq(applyReadSkips('El dato [sin cerrar sigue entero.', B), 'El dato [sin cerrar sigue entero.', 'an unclosed bracket keeps its text')
eq(applyReadSkips('Como dijo Ruiz [2019] y (Ruiz, 2019) también.', B), 'Como dijo Ruiz y (Ruiz, 2019) también.', 'brackets only: the citation in parentheses stays')
eq(applyReadSkips('Como dijo Ruiz [2019] y (Ruiz, 2019) también.', ALL), 'Como dijo Ruiz y también.', 'both switches: both asides fall')
eq(applyReadSkips('La fórmula {x=1} no se lee y la casa sí.', ALL), 'La fórmula no se lee y la casa sí.', 'braces fall under their switch')
eq(applyReadSkips('Mira https://example.com/a?b=1 para el detalle completo.', ALL), 'Mira para el detalle completo.', 'links fall entirely under their switch')
eq(applyReadSkips('Mira https://example.com para el detalle.', P), 'Mira https://example.com para el detalle.', 'links stand when their switch is off (speakable will name them)')
eq(applyReadSkips('Uno (a) dos [b] tres {c} cuatro.', ALL), 'Uno dos tres cuatro.', 'the three families in one sentence')

console.log(`readskip301: ${pass} pass, ${fail} fail`)
if (fail) process.exit(1)
