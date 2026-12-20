// notif298 — the line governs itself, and provenance is spoken.
// The queue half that can be judged without a phone: a
// notification item carries its mark (so the step announcement
// steps aside and the origin is not said twice), a copy carries
// none, and the mark survives the record's own persistence.
const store = new Map<string, string>()
;(globalThis as any).localStorage = {
  getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
  setItem: (k: string, v: string) => { store.set(k, String(v)) },
  removeItem: (k: string) => { store.delete(k) },
}

let pass = 0, fail = 0
const check = (name: string, ok: boolean, extra = '') => {
  if (ok) { pass++; console.log('PASS', name) } else { fail++; console.log('FAIL', name, extra) }
}

const { enqueue, queueItems, clearQueue } = await import('../src/lib/queue.ts')

clearQueue()
const notif = enqueue('Mensaje del chat Sala Zulu, en ChatApp.\nEl mensaje mismo.', 'Mensaje del chat Sala Zulu, en ChatApp.', 9, false, true)
check('a notification arrival returns its item', !!notif)
check('the notification item carries its mark', notif?.notif === true)
const copy = enqueue('Un texto copiado a mano.', 'Un texto copiado', 4)
check('a copy carries no mark', !!copy && copy.notif === undefined)
const saved = JSON.parse(store.get('logos.queue.v1') ?? '{"items":[]}')
const savedNotif = (saved.items as { notif?: boolean }[]).find((i) => i.notif === true)
check('the mark survives the persisted record', !!savedNotif)
check('both items stand in the line', queueItems().length === 2)

console.log(`\nnotif298: ${pass} pass, ${fail} fail`)
if (fail) process.exit(1)
