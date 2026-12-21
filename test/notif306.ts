// notif306 — the count is never spoken (Oscar's ruling,
// 2026-12-20, on the live ear: three messages from a friend,
// each one heard, and after each the ear announced how many
// had accumulated). WhatsApp's summary notification wears the
// count as its whole text; the plain road spoke «Alvin. 3 new
// messages» after every arrival. A count-only payload now
// speaks nothing, in either of his languages, while a real
// plain message and the messages road stand untouched.
let pass = 0, fail = 0
const check = (name: string, ok: boolean, extra = '') => {
  if (ok) { pass++; console.log('PASS', name) } else { fail++; console.log('FAIL', name, extra) }
}

const { newSpeech, isCountOnly } = await import('../src/lib/notif.ts')

// The summary dump as WhatsApp posts it beside the real one.
const summary = { pkg: 'com.whatsapp', app: 'WhatsApp', title: 'Sala Zulu', text: '3 new messages' }
const sp1 = newSpeech(summary, undefined, 'Sala Zulu')
check('the count summary speaks nothing', sp1.lines.length === 0, JSON.stringify(sp1.lines))
const sp2 = newSpeech({ ...summary, text: '4 new messages' }, sp1.mark, 'Sala Zulu')
check('a rewritten count still speaks nothing', sp2.lines.length === 0)
check('the count in Spanish speaks nothing', newSpeech({ pkg: 'com.whatsapp', app: 'WhatsApp', title: 'Sala Zulu', text: '2 mensajes nuevos' }, undefined, 'Sala Zulu').lines.length === 0)
check('a one-count speaks nothing', newSpeech({ pkg: 'com.whatsapp', app: 'WhatsApp', title: 'Sala Zulu', text: '1 new message' }, undefined, 'Sala Zulu').lines.length === 0)
check('a cross-chat count speaks nothing', newSpeech({ pkg: 'com.whatsapp', app: 'WhatsApp', title: 'WhatsApp', text: '5 messages from 2 chats' }, undefined, null).lines.length === 0)

// A real plain message still speaks, name first.
const real = newSpeech({ pkg: 'com.whatsapp', app: 'WhatsApp', title: 'Sala Zulu', text: 'Llego en diez minutos' }, undefined, 'Sala Zulu')
check('a real plain message still speaks', real.lines.length === 1 && real.lines[0] === 'Sala Zulu. Llego en diez minutos', JSON.stringify(real.lines))
// A message that merely mentions a count is content, not a count.
const mention = newSpeech({ pkg: 'com.whatsapp', app: 'WhatsApp', title: 'Sala Zulu', text: 'Te dejé 3 mensajes en la mesa' }, undefined, 'Sala Zulu')
check('a message mentioning a count still speaks', mention.lines.length === 1)
// The messages road is untouched: a friend typing the count
// phrase as his message is heard like any message.
const typed = newSpeech({ pkg: 'com.whatsapp', app: 'WhatsApp', title: 'Sala Zulu', messages: [{ sender: 'Sala Zulu', text: '3 new messages' }] }, undefined, 'Sala Zulu')
check('a typed count phrase still speaks by the messages road', typed.lines.length === 1 && typed.lines[0] === '3 new messages', JSON.stringify(typed.lines))

check('isCountOnly judges the bare shapes', isCountOnly('3 new messages') && isCountOnly('12 notificaciones nuevas') && !isCountOnly('Llego en diez') && !isCountOnly(''))

console.log(`\nnotif306: ${pass} pass, ${fail} fail`)
if (fail) process.exit(1)
