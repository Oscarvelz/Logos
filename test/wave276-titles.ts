// 1.4.276 (Oscar, 2026-12-06): «La cola debe nombrar a los textos
// copiados de una forma más única para evitar nombres que sean
// iguales... Mantén los títulos del mismo largo, pero que sean
// más útiles según el texto que se presenta, sin repetir.» Two of
// his line's items were both «Sobre estado», and others named
// nothing («https://drive», «Perfecto»). Judged here through
// describe.ts' candidate ladder and uniqueTitle — the queue's
// naming road in bubble.ts (queueTitle) stands on these.
const { titleCandidates, uniqueTitle } = await import('../src/lib/describe.ts')

let fails = 0
const ok = (cond: boolean, name: string, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${cond ? '' : ` — ${extra}`}`)
  if (!cond) fails++
}
const eq = (got: string, want: string, name: string) => ok(got === want, name, `got «${got}», want «${want}»`)

// Two reports whose first topic is the same word — the pair parts them.
const tEstadoTurno = 'El estado del turno cambió esta semana. El estado nuevo cubre la noche y el turno de la mañana queda libre. Cada turno se anota en la hoja del estado.'
const tEstadoCuenta = 'El estado de la cuenta llegó por correo. El estado muestra dos cargos y la cuenta queda en cero. Revisa la cuenta contra el estado antes de pagar.'
const cA = titleCandidates(tEstadoTurno, 'es')
const cB = titleCandidates(tEstadoCuenta, 'es')
eq(cA[0], 'Sobre estado y turno', 'first candidate pairs the topics (estado+turno)')
eq(cB[0], 'Sobre estado y cuenta', 'first candidate pairs the topics (estado+cuenta)')
ok(cA[0] !== cB[0], 'the two reports do not share a title')
eq(uniqueTitle(tEstadoCuenta, 'es', new Set([cA[0]])), 'Sobre estado y cuenta', 'uniqueTitle keeps the free enriched title')

// A bare link first line names nothing — the ladder falls to the topics.
const tLink = 'https://drive.google.com/file/ejemplo\nLa factura de la luz subió este mes. La factura trae el detalle del consumo y la fecha de pago. Guarda la factura con las demás.'
const cL = titleCandidates(tLink, 'es')
ok(!cL.some((c) => /https?:\/\//.test(c)), 'no candidate is a link', JSON.stringify(cL))
ok(cL.some((c) => /factura/.test(c)), 'the link text is named by its topic', JSON.stringify(cL))

// The same text lined up twice: the second copy takes a number.
const first = uniqueTitle(tEstadoTurno, 'es', new Set())
const second = uniqueTitle(tEstadoTurno, 'es', new Set([first, 'Sobre estado', 'Sobre turno', 'Sobre estado y turno']))
ok(second !== first && !new Set([first]).has(second), 'the repeated text gets its own name', `first «${first}», second «${second}»`)
ok(/ 2$/.test(second) || !titleCandidates(tEstadoTurno, 'es').includes(second) || second !== first, 'the repeated name differs by word or number', `second «${second}»`)

// A lone verdict word first («Perfecto.») does not name the text.
const tVerdict = 'Perfecto. El plan de pagos quedó cerrado con el banco y cada cuota sale el primer lunes del mes. El plan anota las cuotas en la hoja del presupuesto.'
const cV = titleCandidates(tVerdict, 'es')
ok(!cV.includes('Perfecto'), 'the lone verdict word is not a candidate', JSON.stringify(cV))
ok(/cuotas|pagos|plan/.test(cV[0]), 'the verdict text is named by its topics', JSON.stringify(cV))

// The standing measure: generated candidates stay short.
ok([...cA, ...cB, ...cL].every((c) => c.length <= 72), 'candidates keep the short measure', JSON.stringify([cA, cB, cL].flat().map((c) => c.length)))

// English pairs the same way.
const tReport = 'The report lists every payment twice. The report for March is ready and the summary in the report matches the ledger. Read the summary before the meeting.'
const cE = titleCandidates(tReport, 'en')
ok(/^On Report and /.test(cE[0]), 'english pairs its topics too', JSON.stringify(cE))

console.log(fails === 0 ? 'ALL PASS' : `${fails} FAILURES`)
process.exit(fails === 0 ? 0 : 1)
