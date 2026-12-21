// Wave 1.4.303 — the listening history folds days into months
// and years without losing a second or a finish.
import { historyByMonth } from '../src/lib/listen-stats.ts'

let pass = 0, fail = 0
const ok = (c: boolean, name: string) => { if (c) { pass++; console.log('ok -', name) } else { fail++; console.log('FAIL -', name) } }

const stats = {
  '2026-12-03': { secs: 1500, done: 2 },
  '2026-12-20': { secs: 754, done: 1 },
  '2026-11-15': { secs: 900, done: 1 },
  '2025-12-24': { secs: 600, done: 0 },
  '2025-01-05': { secs: 0, done: 0 },
  'garbage': { secs: 99, done: 9 },
}
const h = historyByMonth(stats as never)
ok(h.length === 3, 'three months carry something; the empty month and the bad key fall away')
ok(h[0].year === 2026 && h[0].month === 11 && h[0].secs === 2254 && h[0].done === 3, 'the newest month folds its days whole')
ok(h[1].year === 2026 && h[1].month === 10 && h[1].secs === 900, 'months order newest first inside the year')
ok(h[2].year === 2025 && h[2].month === 11 && h[2].secs === 600, 'the older year follows, its data preserved')
ok(historyByMonth({} as never).length === 0, 'an empty record gives an empty history')

console.log(`history303: ${pass} pass, ${fail} fail`)
if (fail) process.exit(1)
