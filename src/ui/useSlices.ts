import { useSyncExternalStore } from 'react'

const narrow = window.matchMedia('(max-width: 599px)')
/** A phone on its side has no height for the table under them. */
const short = window.matchMedia('(max-height: 500px) and (min-width: 600px)')
const listen = (changed: () => void) => {
  for (const query of [narrow, short]) query.addEventListener('change', changed)
  return () => {
    for (const query of [narrow, short]) query.removeEventListener('change', changed)
  }
}

/** This many photos fit side by side as slices, each with room for its size; more become a sheet (Sheet.tsx). */
export const useSlices = () => useSyncExternalStore(listen, () => (short.matches ? 1 : narrow.matches ? 4 : 8))
