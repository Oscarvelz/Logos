import { useEffect, useRef } from 'react'

/** A separate page owns one history entry while it stands
 *  (Oscar, 1.4.304 — the general navigation law, after the app
 *  picker's back key walked him to the player): the phone's
 *  back key, which the shell routes through the page's own
 *  history, must fold the page and land exactly where it was
 *  opened from, never walk away to another surface. The queue
 *  sheet has owned its entry since 1.4.274; this is that same
 *  deed as a shared hook for every page of the kind. The
 *  returned closer is what the page's own back arrow calls:
 *  closing by hand takes the entry back with it, so the next
 *  back press starts from the true origin again. */
export function useBackPage(open: boolean, close: () => void): () => void {
  const armed = useRef(false)
  useEffect(() => {
    if (!open) return
    history.pushState({ logosBackPage: 1 }, '')
    armed.current = true
    const onPop = () => { armed.current = false; close() }
    addEventListener('popstate', onPop)
    return () => removeEventListener('popstate', onPop)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open ])
  return () => {
    if (armed.current) { armed.current = false; history.back() }
    else close()
  }
}
