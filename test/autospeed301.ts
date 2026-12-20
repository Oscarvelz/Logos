// 1.4.301 — speed training: steps are earned by words truly
// heard, only below the cap, and the cap notice spends itself once.
import { feedAutoSpeed, freshAutoSpeed, countWords } from '../src/lib/autospeed.ts'

let pass = 0, fail = 0
const ok = (cond: boolean, name: string) => { if (cond) { pass++; console.log('ok', name) } else { fail++; console.log('FAIL', name) } }

ok(countWords('  una dos  tres ') === 3, 'countWords counts words, not spaces')
ok(countWords('') === 0, 'countWords of nothing is nothing')

const opt = { on: true, every: 100, max: 2, cur: 1 }
let r = feedAutoSpeed(freshAutoSpeed(), 60, opt)
ok(r.steps === 0 && r.state.words === 60, 'sixty words bank toward the step')
r = feedAutoSpeed(r.state, 50, opt)
ok(r.steps === 1 && r.state.words === 10, 'crossing a hundred earns one step and keeps the rest')
r = feedAutoSpeed(r.state, 450, opt)
ok(r.steps === 4 && r.state.words === 60, 'a long sentence earns its steps in one feed')

const atCap = feedAutoSpeed(freshAutoSpeed(), 300, { ...opt, cur: 2 })
ok(atCap.steps === 0 && atCap.cappedNow === true, 'at the cap: no step, and the notice fires')
const again = feedAutoSpeed(atCap.state, 300, { ...opt, cur: 2 })
ok(again.cappedNow === false, 'the cap notice spends itself once per session')

const off = feedAutoSpeed(freshAutoSpeed(), 500, { ...opt, on: false })
ok(off.steps === 0 && off.state.words === 0, 'the switch off banks nothing')

console.log(`autospeed301: ${pass} pass, ${fail} fail`)
if (fail) process.exit(1)
