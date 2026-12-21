// notif308 — the ear reads the longest text the notification
// carries (Oscar's ruling, 2026-12-20, over his Muse notice:
// the ear read him the short version of an incoming message,
// «no todo el mensaje, como me gustaría»). His notice wore a
// Reply button (chat form) and its message died at 199
// characters mid-word while the message itself ran 481. The
// cure: the plain fields are measured against each other, and
// a lone chat-form message is measured against them — when a
// plain field carries that message and more besides, the
// field speaks. Real chats keep their road; the count fence
// stands on whichever body is chosen.
let pass = 0, fail = 0
const check = (name: string, ok: boolean, extra = '') => {
  if (ok) { pass++; console.log('PASS', name) } else { fail++; console.log('FAIL', name, extra) }
}

const { newSpeech } = await import('../src/lib/notif.ts')

// The Muse-shaped dump: one chat-form message cut at 199,
// the whole 481 in the long field.
const full = 'Logos 1.4.307 está en vivo, verificada: las huellas de lo publicado son iguales a las de la construcción local. La cura quedó como la viste en la foto: el borde de las bandejas de Crear es una sola línea quieta y continua en todo el contorno, y la luz de arriba es un degradado cálido que muere antes de las esquinas. Sin quiebres y sin blanco. El filete de Ajustes no se tocó. Tu veredicto en el teléfono queda pendiente, sobre todo en la esquina de La voz con tus datos reales.'
const cut = full.slice(0, 199)
const claudeDump = { pkg: 'com.facebook.aura', app: 'Muse', title: 'Muse', text: cut, bigText: full, messages: [{ sender: '', text: cut }] }
const sp1 = newSpeech(claudeDump, undefined, null)
check('the lone cut message is read whole from the long field', sp1.lines.length === 1 && sp1.lines[0] === full, JSON.stringify(sp1.lines).slice(0, 120))
check('the mark carries the message count', sp1.mark.msgs === 1)
const sp2 = newSpeech(claudeDump, sp1.mark, null)
check('the same dump does not repeat', sp2.lines.length === 0)
// The whole in the short field and the cut in the long one:
// the longest still wins.
const swapped = newSpeech({ ...claudeDump, text: full, bigText: cut, messages: [{ sender: '', text: cut }] }, undefined, null)
check('the longest wins whichever field carries it', swapped.lines.length === 1 && swapped.lines[0] === full)
// No plain field at all: the chat form speaks as it always did.
const chatOnly = newSpeech({ pkg: 'com.facebook.aura', app: 'Muse', title: 'Muse', messages: [{ sender: '', text: cut }] }, undefined, null)
check('with no plain field the message speaks as before', chatOnly.lines.length === 1 && chatOnly.lines[0] === cut)

// The plain road measures its two fields.
const longText = newSpeech({ pkg: 'com.example.mail', app: 'Mail', title: 'Aviso', text: full, bigText: cut }, undefined, null)
check('plain road: a longer text beats a shorter bigText', longText.lines.length === 1 && longText.lines[0] === `Aviso. ${full}`, JSON.stringify(longText.lines).slice(0, 80))
const longBig = newSpeech({ pkg: 'com.example.mail', app: 'Mail', title: 'Aviso', text: cut, bigText: full }, undefined, null)
check('plain road: a longer bigText beats a shorter text', longBig.lines.length === 1 && longBig.lines[0] === `Aviso. ${full}`)

// A real chat keeps its road: two fresh messages, senders and
// slicing untouched, even with a long field standing by.
const chat = { pkg: 'com.whatsapp', app: 'WhatsApp', title: 'Sala Zulu', text: 'Segundo aviso', bigText: 'Primer aviso\nSegundo aviso\nTercer aviso de relleno', messages: [{ sender: 'Ana Zulu', text: 'Primer aviso' }, { sender: 'Ana Zulu', text: 'Segundo aviso' }] }
const c1 = newSpeech(chat, undefined, 'Sala Zulu')
check('a chat tail speaks by the messages road', c1.lines.length === 2 && c1.lines[0] === 'Ana Zulu: Primer aviso' && c1.lines[1] === 'Ana Zulu: Segundo aviso', JSON.stringify(c1.lines))
const c2 = newSpeech({ ...chat, messages: [...chat.messages, { sender: 'Ana Zulu', text: 'Tercer aviso' }] }, c1.mark, 'Sala Zulu')
check('a chat update speaks only its new tail', c2.lines.length === 1 && c2.lines[0] === 'Ana Zulu: Tercer aviso', JSON.stringify(c2.lines))

// The count fence stands on the longest body too.
const countLong = newSpeech({ pkg: 'com.whatsapp', app: 'WhatsApp', title: 'Sala Zulu', text: '3 new messages', bigText: '3 new messages' }, undefined, 'Sala Zulu')
check('a count is silent even as the longest field', countLong.lines.length === 0)

console.log(`\nnotif308: ${pass} pass, ${fail} fail`)
if (fail) process.exit(1)
