// The notification ear's pure logic (1.4.294): the stream's
// fingerprint, the name ladder and the dedupe, judged without a
// phone. All names and texts are invented, per the house rule.
import { announceText, newSpeech, streamKey, streamKeysFor, streamName, type NotifDump } from '../src/lib/notif.ts'

let pass = 0, fail = 0
const check = (name: string, ok: boolean, extra = '') => {
  if (ok) { pass++; console.log('PASS', name) } else { fail++; console.log('FAIL', name, extra) }
}

// — The fingerprint: shortcut first, then group, tag, title.
check('key prefers shortcut', streamKey({ pkg: 'a.b', shortcut: 'sc', groupKey: 'g', tag: 't', title: 'T' }) === 'a.b|sc')
check('key falls to group', streamKey({ pkg: 'a.b', groupKey: 'g', tag: 't', title: 'T' }) === 'a.b|g')
check('key falls to tag', streamKey({ pkg: 'a.b', tag: 't', title: 'T' }) === 'a.b|t')
check('key falls to title', streamKey({ pkg: 'a.b', title: 'T' }) === 'a.b|T')
check('key bare app', streamKey({ pkg: 'a.b' }) === 'a.b|')

// — The name ladder.
const taught = { 'chat.app|room-1': 'Corredor' }
check('taught name wins', streamName({ pkg: 'chat.app', app: 'ChatApp', shortcut: 'room-1', convTitle: 'Other' }, taught) === 'Corredor')
check('conversation title names the chat', streamName({ pkg: 'chat.app', app: 'ChatApp', convTitle: 'Team Zulu' }, {}) === 'Team Zulu')
check('conversation title equal to the app names nothing', streamName({ pkg: 'chat.app', app: 'ChatApp', convTitle: 'ChatApp', title: 'ChatApp' }, {}) === null)
check('a title that names the chat wins (WhatsApp shape)', streamName({ pkg: 'wa', app: 'WhatsApp', title: 'Persona Inventada' }, {}) === 'Persona Inventada')
check('a lone sender names a one-to-one', streamName({ pkg: 'chat.app', app: 'ChatApp', title: 'ChatApp', messages: [{ sender: 'Remitente Zulu', text: 'hola' }] }, {}) === 'Remitente Zulu')
check('two senders and no title name nothing', streamName({ pkg: 'chat.app', app: 'ChatApp', title: 'ChatApp', messages: [{ sender: 'Uno', text: 'a' }, { sender: 'Dos', text: 'b' }] }, {}) === null)

// — The announcement.
const muse: NotifDump = { pkg: 'ai.app', app: 'Muse' }
check('announce named ES', announceText(muse, 'Corredor', 'es') === 'Mensaje del chat Corredor, en Muse.')
check('announce app-only ES', announceText(muse, null, 'es') === 'Mensaje de Muse.')
check('announce named EN', announceText(muse, 'Corredor', 'en') === 'Message from the chat Corredor, in Muse.')

// — MessagingStyle: only the new tail speaks.
const convo: NotifDump = {
  pkg: 'chat.app', app: 'ChatApp', dkey: 'k1',
  messages: [
    { sender: 'Ana Zulu', text: 'primero' },
    { sender: 'Beto Zulu', text: 'segundo' },
    { sender: 'Ana Zulu', text: 'tercero' },
  ],
}
const first = newSpeech(convo, undefined, 'ChatApp')
check('first sight speaks all three', first.lines.length === 3, JSON.stringify(first.lines))
check('senders ride their messages', first.lines[1] === 'Beto Zulu: segundo', first.lines[1])
const again = newSpeech(convo, first.mark, 'ChatApp')
check('an update with no new message speaks nothing', again.lines.length === 0)
const grown: NotifDump = { ...convo, messages: [...(convo.messages ?? []), { sender: 'Ana Zulu', text: 'cuarto' }] }
const tail = newSpeech(grown, first.mark, 'ChatApp')
check('growth speaks only the tail', tail.lines.length === 1 && tail.lines[0] === 'Ana Zulu: cuarto', JSON.stringify(tail.lines))
const shrunk: NotifDump = { ...convo, messages: [{ sender: 'Ana Zulu', text: 'de nuevo' }] }
const restarted = newSpeech(shrunk, tail.mark, 'ChatApp')
check('a rebuilt conversation speaks its whole body', restarted.lines.length === 1 && restarted.lines[0] === 'Ana Zulu: de nuevo')
const ownSender = newSpeech({ pkg: 'wa', app: 'WhatsApp', messages: [{ sender: 'Persona Inventada', text: 'hola' }] }, undefined, 'Persona Inventada')
check('the chat itself is not announced twice', ownSender.lines[0] === 'hola', ownSender.lines[0])

// — A plain dump: signature rules.
const plain: NotifDump = { pkg: 'mail.app', app: 'Mail', title: 'Aviso inventado', text: 'Cuerpo del aviso' }
const p1 = newSpeech(plain, undefined, null)
check('plain speaks title and text', p1.lines.length === 1 && p1.lines[0] === 'Aviso inventado. Cuerpo del aviso', JSON.stringify(p1.lines))
check('plain repeated is silent', newSpeech(plain, p1.mark, null).lines.length === 0)
const plain2: NotifDump = { ...plain, text: 'Cuerpo cambiado' }
check('plain changed speaks again', newSpeech(plain2, p1.mark, null).lines.length === 1)
const titleOnly: NotifDump = { pkg: 'x.app', app: 'XApp', title: 'XApp', text: 'Solo cuerpo' }
check('a title equal to the app is not spoken twice', newSpeech(titleOnly, undefined, null).lines[0] === 'Solo cuerpo')

// — Truncation honesty at the capture caps (raised in 1.4.296:
// 200/400 became 2,000/4,000 when Oscar's messages came home cut).
const longMsg: NotifDump = { pkg: 'chat.app', app: 'ChatApp', messages: [{ sender: 'Ana Zulu', text: 'x'.repeat(2000) }] }
check('a message at its cap is flagged cut', newSpeech(longMsg, undefined, null).truncated === true)
const longText: NotifDump = { pkg: 'mail.app', app: 'Mail', text: 'y'.repeat(4000) }
check('a text at its cap is flagged cut', newSpeech(longText, undefined, null).truncated === true)
check('a short text is not flagged', newSpeech(plain, undefined, null).truncated === false)

// — The register judged together (Oscar's phone evidence): an
// aggregate group is a section, not a chat; the channel splits
// what the group cannot.
const AGG = '0|com.syn.aura|g:Aggregate_NormalNotificationSection'
const museConvo: NotifDump = { pkg: 'com.syn.aura', app: 'Muse', dkey: 'aura|1', groupKey: AGG, tag: AGG, channel: 'aura_conversations' }
const museRuns: NotifDump = { pkg: 'com.syn.aura', app: 'Muse', dkey: 'aura|2', groupKey: AGG, tag: AGG, channel: 'aura_run_in_background', title: 'Muse is working on your request' }
const auraKeys = streamKeysFor([museConvo, museRuns])
check('aggregate group splits by channel', auraKeys.get('aura|1') === 'com.syn.aura|aura_conversations' && auraKeys.get('aura|2') === 'com.syn.aura|aura_run_in_background', JSON.stringify([...auraKeys.values()]))
check('one aggregate dump alone still falls to its channel', streamKeysFor([museConvo]).get('aura|1') === 'com.syn.aura|aura_conversations')
const waA: NotifDump = { pkg: 'com.syn.wa', app: 'WhatsApp', dkey: 'wa|1', groupKey: '0|com.syn.wa|g:chat-a', channel: 'msg' }
const waB: NotifDump = { pkg: 'com.syn.wa', app: 'WhatsApp', dkey: 'wa|2', groupKey: '0|com.syn.wa|g:chat-b', channel: 'msg' }
const waKeys = streamKeysFor([waA, waB])
check('true per-chat groups keep their identity', waKeys.get('wa|1') === 'com.syn.wa|0|com.syn.wa|g:chat-a' && waKeys.get('wa|2') === 'com.syn.wa|0|com.syn.wa|g:chat-b', JSON.stringify([...waKeys.values()]))
const sharedGroup: NotifDump[] = [
  { pkg: 'com.syn.x', app: 'XApp', dkey: 'x|1', groupKey: 'g:shared', channel: 'one' },
  { pkg: 'com.syn.x', app: 'XApp', dkey: 'x|2', groupKey: 'g:shared', channel: 'two' },
]
const sharedKeys = streamKeysFor(sharedGroup)
check('a group shared by two notifications is no identity either', sharedKeys.get('x|1') === 'com.syn.x|one' && sharedKeys.get('x|2') === 'com.syn.x|two', JSON.stringify([...sharedKeys.values()]))

console.log(`\nnotif294: ${pass} pass, ${fail} fail`)
process.exit(fail ? 1 : 0)
