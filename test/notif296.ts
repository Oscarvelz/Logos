// notif296 — completeness, Oscar's first charge: the whole
// message. The caps stand at the shell's new bounds, the
// truncation flags judge by them, and the segmenter the
// interlude now feeds the engine with covers the whole text —
// no head-only readings. All names and texts are invented.
import { MSG_CAP, newSpeech, TEXT_CAP, type NotifDump } from '../src/lib/notif.ts'
import { segmentText } from '../src/lib/text.ts'

let pass = 0, fail = 0
const check = (name: string, ok: boolean, extra = '') => {
  if (ok) { pass++; console.log('PASS', name) } else { fail++; console.log('FAIL', name, extra) }
}

// — The caps, paired with the shell's take(4000)/take(2000).
check('text cap is 4000', TEXT_CAP === 4000)
check('message cap is 2000', MSG_CAP === 2000)

// — The truncation flags at the new bounds: what the probe era
// called cut (500 chars) now stands whole.
const mid: NotifDump = { pkg: 'chat.app', app: 'ChatApp', title: 'Sala Zulu', text: 'x'.repeat(500) }
check('a 500-char text is not flagged cut', newSpeech(mid, undefined, 'Sala Zulu').truncated === false)
const huge: NotifDump = { pkg: 'chat.app', app: 'ChatApp', title: 'Sala Zulu', text: 'x'.repeat(4500) }
check('a 4500-char text is flagged cut', newSpeech(huge, undefined, 'Sala Zulu').truncated === true)
const midMsg: NotifDump = { pkg: 'chat.app', app: 'ChatApp', messages: [{ sender: 'Ana Zulu', text: 'y'.repeat(500) }] }
check('a 500-char message is not flagged cut', newSpeech(midMsg, undefined, null).truncated === false)
const hugeMsg: NotifDump = { pkg: 'chat.app', app: 'ChatApp', messages: [{ sender: 'Ana Zulu', text: 'y'.repeat(2500) }] }
check('a 2500-char message is flagged cut', newSpeech(hugeMsg, undefined, null).truncated === true)

// — The segmenter covers the whole text: a long message splits
// into segments whose words are the message's words, all of
// them — the completeness the engine is fed, segment by segment.
const sentences: string[] = []
for (let i = 0; i < 9; i++) sentences.push(`La nota número ${i} trae palabras claras para la prueba del mensaje completo y sin cortes en la lectura ${i}.`)
const whole = sentences.join(' ')
const segs = segmentText(whole, 'es')
check('a long message splits into several segments', segs.length >= 4, `got ${segs.length}`)
const joined = segs.map((s) => s.text).join(' ')
const missing = whole.split(/\s+/).filter((w) => w.length > 2 && !joined.includes(w))
check('every word of the message survives segmentation', missing.length === 0, missing.slice(0, 5).join(','))

console.log(`\nnotif296: ${pass} pass, ${fail} fail`)
if (fail) process.exit(1)
