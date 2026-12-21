/** The listening record (Oscar, 1.4.301 — the Speechify study's
 *  second gold piece, at house scale): seconds truly listened and
 *  readings finished, kept by day on this phone only. The pure core
 *  below is the whole accounting; the wrapper at the foot watches
 *  the listen store — a second counts only while a reading is
 *  actually sounding, and a finish counts when a session that was
 *  playing reaches its end. Copies and notification tracks are not
 *  readings and never enter the record. */

export interface DayStat { secs: number; done: number }
export type StatsDays = Record<string, DayStat>

export const dayKey = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export function addSeconds(days: StatsDays, key: string, n: number): StatsDays {
  const cur = days[key] ?? { secs: 0, done: 0 }
  return { ...days, [key]: { secs: cur.secs + n, done: cur.done } }
}

export function addFinished(days: StatsDays, key: string): StatsDays {
  const cur = days[key] ?? { secs: 0, done: 0 }
  return { ...days, [key]: { secs: cur.secs, done: cur.done + 1 } }
}

export interface StatsSummary {
  todaySecs: number
  monthSecs: number
  monthDone: number
  /** Percent against last month, or null when there is nothing honest to compare. */
  vsLastMonth: number | null
  /** Last month's seconds — the comparison's base, shown beside it
   *  (wrap law class 22: no comparative without its base). */
  prevMonthSecs: number
  /** Any day recorded at all. */
  any: boolean
}

export function summarizeStats(days: StatsDays, now: Date): StatsSummary {
  const today = dayKey(now)
  const ym = today.slice(0, 7)
  const prevDate = new Date(now.getFullYear(), now.getMonth() - 1, 1)
  const prevYm = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`
  let monthSecs = 0
  let monthDone = 0
  let prevSecs = 0
  let any = false
  for (const [k, v] of Object.entries(days)) {
    if (v.secs > 0 || v.done > 0) any = true
    if (k.startsWith(ym)) { monthSecs += v.secs; monthDone += v.done }
    else if (k.startsWith(prevYm)) prevSecs += v.secs
  }
  return {
    todaySecs: days[today]?.secs ?? 0,
    monthSecs,
    monthDone,
    vsLastMonth: prevSecs > 0 && monthSecs > 0 ? Math.round(((monthSecs - prevSecs) / prevSecs) * 100) : null,
    prevMonthSecs: prevSecs,
    any,
  }
}

export interface MonthTotal { year: number; month: number; secs: number; done: number }

/** The whole record by month, newest first — the history page's
 *  food (Oscar, 2026-12-20). The store keeps every day forever;
 *  this only folds days into their months, losing nothing. */
export function historyByMonth(days: StatsDays): MonthTotal[] {
  const byKey = new Map<string, MonthTotal>()
  for (const [key, day] of Object.entries(days)) {
    const m = /^(\d{4})-(\d{2})-\d{2}$/.exec(key)
    if (!m) continue
    const year = Number(m[1]), month = Number(m[2]) - 1
    const cur = byKey.get(`${year}-${month}`) ?? { year, month, secs: 0, done: 0 }
    cur.secs += day.secs || 0
    cur.done += day.done || 0
    byKey.set(`${year}-${month}`, cur)
  }
  return [...byKey.values()]
    .filter((m) => m.secs > 0 || m.done > 0)
    .sort((a, b) => b.year - a.year || b.month - a.month)
}

// ── The standing watch ──
import { listen } from '../player/listen.ts'

const KEY = 'logos.listenStats.v1'
let days: StatsDays | null = null
let started = false

function loadDays(): StatsDays {
  if (days) return days
  try {
    const raw = localStorage.getItem(KEY)
    const parsed = raw ? (JSON.parse(raw) as StatsDays) : {}
    days = parsed && typeof parsed === 'object' ? parsed : {}
  } catch { days = {} }
  return days
}

function saveDays(): void {
  try { localStorage.setItem(KEY, JSON.stringify(days)) } catch { /* a full store loses the record, never the reading */ }
}

export function statsDays(): StatsDays { return loadDays() }

export function startListenStats(): void {
  if (started) return
  started = true
  loadDays()
  let wasFinished = listen.get().finished
  setInterval(() => {
    const s = listen.get()
    const key = dayKey(new Date())
    if (s.active && s.playing && !s.finished) {
      days = addSeconds(loadDays(), key, 1)
      saveDays()
    }
    if (s.finished && !wasFinished && s.active) {
      days = addFinished(loadDays(), key)
      saveDays()
    }
    wasFinished = s.finished
  }, 1000)
}
