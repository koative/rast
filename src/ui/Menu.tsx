import { useEffect, useRef, type ReactNode, type RefObject } from 'react'

/**
 * Popover-API menu anchored to a trigger. The browser handles light dismiss, Escape and top-layer
 * stacking; this only positions it against the anchor each time it opens or the screen turns: below it (top bar)
 * or above it (the bottom bar), never higher than the room there. controls.css keeps its sides on the screen.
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
    const place = () => {
      const box = anchor.current?.getBoundingClientRect()
      if (!box) return
      const below = placement === 'below'
      menu.style.top = below ? `${box.bottom}px` : 'auto'
      menu.style.bottom = below ? 'auto' : `${window.innerHeight - box.top}px`
      menu.style.setProperty('--room', `${below ? window.innerHeight - box.bottom : box.top}px`)
      menu.style.setProperty('--right', `${Math.max(0, document.documentElement.clientWidth - box.right)}px`)
    }
    const onToggle = (event: Event) => (event as ToggleEvent).newState === 'open' && place()
    menu.addEventListener('beforetoggle', onToggle)
    window.addEventListener('resize', place)
    return () => {
      menu.removeEventListener('beforetoggle', onToggle)
      window.removeEventListener('resize', place)
    }
  }, [anchor, placement])

  return (
    <div id={id} ref={ref} popover="auto" className={className ? `menu ${className}` : 'menu'} role={role} aria-label={label}>
      {children}
    </div>
  )
}
