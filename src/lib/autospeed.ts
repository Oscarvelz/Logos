/** Speed training (Oscar, 1.4.301 — the one gold mechanism of the
 *  Speechify study): while the switch stands on, every N words
 *  actually heard earn one step up the rate ladder, until the cap
 *  he set. This module is the pure counter — listen.ts feeds it the
 *  sentences the reader truly finished and applies the steps it
 *  returns through setRate, so the ladder and the audio stay the
 *  session's own business. */

export interface AutoSpeedState {
  /** Words heard since the last earned step. */
  words: number
  /** The cap notice has already been spent this session. */
  capped: boolean
}

export const freshAutoSpeed = (): AutoSpeedState => ({ words: 0, capped: false })

export interface AutoSpeedFeed {
  state: AutoSpeedState
  /** Ladder steps earned by this sentence (usually 0 or 1). */
  steps: number
  /** True only on the feed that first finds the rate at the cap. */
  cappedNow: boolean
}

/** Feed one finished sentence's word count. `cur` is the rate in
 *  force before the steps land; a step is earned only while the
 *  rate stands below the cap. */
export function feedAutoSpeed(state: AutoSpeedState, sentenceWords: number, opt: { on: boolean; every: number; max: number; cur: number }): AutoSpeedFeed {
  if (!opt.on || sentenceWords <= 0) return { state, steps: 0, cappedNow: false }
  let words = state.words + sentenceWords
  let steps = 0
  let cappedNow = false
  const every = Math.max(1, Math.floor(opt.every) || 1)
  while (words >= every) {
    if (opt.cur < opt.max - 0.001) {
      words -= every
      steps++
    } else {
      if (!state.capped && !cappedNow) cappedNow = true
      words = 0
      break
    }
  }
  return { state: { words, capped: state.capped || cappedNow }, steps, cappedNow }
}

/** Words in a sentence, the way the counter hears them. */
export function countWords(text: string): number {
  const m = text.trim().match(/\S+/g)
  return m ? m.length : 0
}
