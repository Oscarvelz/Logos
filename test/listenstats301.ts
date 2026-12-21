// 1.4.301 — the listening record: seconds and finishes by day,
// and a summary that compares only what is honestly comparable.
import { addSeconds, addFinished, summarizeStats, dayKey, type StatsDays } from '../src/lib/listen-stats.ts'

let pass = 0, fail = 0
const ok = (cond: boolean, name: string) => { if (cond) { pass++; console.log('ok', name) } else { fail++; console.log('FAIL', name) } }

ok(dayKey(new Date(2026, 11, 20)) === '2026-12-20', 'the day key is the local date')

let d: StatsDays = {}
d = addSeconds(d, '2026-12-20', 90)
d = addSeconds(d, '2026-12-20', 30)
d = addFinished(d, '2026-12-20')
d = addSeconds(d, '2026-12-03', 600)
d = addSeconds(d, '2026-11-15', 300)
ok(d['2026-12-20'].secs === 120 && d['2026-12-20'].done === 1, 'a day gathers its seconds and its finish apart')

const s = summarizeStats(d, new Date(2026, 11, 20))
ok(s.todaySecs === 120, 'today reads its own seconds')
ok(s.monthSecs === 720, 'the month sums its days')
ok(s.monthDone === 1, 'the month counts its finishes')
ok(s.vsLastMonth === 140, 'the comparison is against last month, in percent')
ok(s.prevMonthSecs === 300, 'the summary carries last month seconds as the comparison base')
ok(s.any === true, 'a record with days is a record')

const empty = summarizeStats({}, new Date(2026, 11, 20))
ok(empty.any === false && empty.vsLastMonth === null, 'an empty record says nothing and compares nothing')

const noPrev = summarizeStats({ '2026-12-01': { secs: 60, done: 0 } }, new Date(2026, 11, 20))
ok(noPrev.vsLastMonth === null, 'no last month, no comparison invented')

console.log(`listenstats301: ${pass} pass, ${fail} fail`)
if (fail) process.exit(1)
