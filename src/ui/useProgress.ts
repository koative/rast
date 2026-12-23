import { currentPick, goalKey, pickBytes } from '../state/pick'
import { useSession } from '../state/session'
import { useSettings } from '../state/settings'

/** Of all images, or of some: how many have their file for the current goal, and what those weigh before and after. */
export function useProgress(ids?: readonly string[]): { measured: number; readable: number; before: number; after: number } {
  const images = useSession((s) => s.images)
  const order = useSession((s) => s.order)
  const settings = useSettings()
  const sum = { measured: 0, readable: 0, before: 0, after: 0 }
  for (const id of ids ?? order) {
    const image = images[id]
    if (image.status === 'error') continue
    sum.readable++
    // A pick can still give way to a smaller format, so an image counts once all its formats are in.
    const waiting = settings.enabled.some((format) => ['queued', 'encoding'].includes(image.variants[goalKey(format, settings)]?.status ?? 'queued'))
    const bytes = pickBytes(image, currentPick(image, settings))
    if (bytes === null || waiting) continue
    sum.measured++
    sum.before += image.bytes
    sum.after += bytes
  }
  return sum
}
