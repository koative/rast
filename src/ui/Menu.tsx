import { useEffect, useRef, type ReactNode, type RefObject } from 'react'

/**
 * Popover-API menu anchored to a trigger. The browser handles light dismiss, Escape and top-layer
 * stacking; this only positions it against the anchor each time it opens: below it (top bar) or above it
 * (the bottom bar).
 */
export function Menu({
  id,
  anchor,
  placement = 'below',
  label,
  role = 'menu',
  className,
  children,
}: {
  id: string
  anchor: RefObject<HTMLElement | null>
  placement?: 'below' | 'above'
  label: string
  /** 'dialog' when it holds form controls rather than menu items. */
  role?: 'menu' | 'dialog'
  className?: string
  children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const menu = ref.current
    if (!menu) return
    const place = (event: Event) => {
      if ((event as ToggleEvent).newState !== 'open' || !anchor.current) return
      const box = anchor.current.getBoundingClientRect()
      if (placement === 'below') {
        menu.style.bottom = 'auto'
        menu.style.top = `${box.bottom + 6}px`
      } else {
        menu.style.top = 'auto'
        menu.style.bottom = `${window.innerHeight - box.top + 6}px`
      }
      menu.style.left = 'auto'
      menu.style.right = `${document.documentElement.clientWidth - box.right}px`
    }
    menu.addEventListener('beforetoggle', place)
    return () => menu.removeEventListener('beforetoggle', place)
  }, [anchor, placement])

  return (
    <div id={id} ref={ref} popover="auto" className={className ? `menu ${className}` : 'menu'} role={role} aria-label={label}>
      {children}
    </div>
  )
}
