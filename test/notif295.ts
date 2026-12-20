// notif295 — the picker page's search: the census narrowed by name
// or package, an empty query leaving it whole.
import { filterCensus, type NotifCensus } from '../src/lib/notif.ts'
let pass = 0, fail = 0
const check = (name: string, ok: boolean, detail = '') => { if (ok) { pass++; console.log('PASS', name) } else { fail++; console.log('FAIL', name, detail) } }
const census: NotifCensus[] = [
  { pkg: 'com.syn.chat', app: 'SYN Chat', at: 3, count: 9 },
  { pkg: 'com.syn.mail', app: 'SYN Mail', at: 2, count: 4 },
  { pkg: 'com.syn.noise', app: 'com.syn.noise', at: 1, count: 40 },
]
check('empty query keeps the whole census', filterCensus(census, '').length === 3)
check('blank query keeps the whole census', filterCensus(census, '   ').length === 3)
check('name match, any case', filterCensus(census, 'syn chat').map((c) => c.pkg).join() === 'com.syn.chat')
check('package match finds an app whose label fell back', filterCensus(census, 'NOISE').map((c) => c.pkg).join() === 'com.syn.noise')
check('partial package match', filterCensus(census, 'syn.m').map((c) => c.pkg).join() === 'com.syn.mail')
check('no match empties the list', filterCensus(census, 'zzz').length === 0)
console.log(`\nnotif295: ${pass} pass, ${fail} fail`)
if (fail) process.exit(1)
