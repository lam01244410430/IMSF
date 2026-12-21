import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { AnimatePresence, LazyMotion, useIsPresent, type HTMLMotionProps } from 'motion/react'
import * as m from 'motion/react-m'
import { loadMotionFeatures } from '../lib/load-motion-features'
import { useMotionPreference } from '../lib/motion-preference'

function tabbableControls(dialog: HTMLElement) {
  return Array.from(dialog.querySelectorAll<HTMLElement>(
    'a[href], button, input:not([type="hidden"]), select, textarea, [tabindex]',
  )).filter((control) =>
    control.tabIndex >= 0 &&
    !control.matches(':disabled') &&
    !control.closest('[hidden], [inert]') &&
    (control.checkVisibility?.({ visibilityProperty: true }) ?? true),
  )
}

export function OverlayPresence({ children }: { children: ReactNode }) {
  return (
    <LazyMotion features={loadMotionFeatures}>
      <AnimatePresence>{children}</AnimatePresence>
    </LazyMotion>
  )
}

export function OverlayMotion({ kind = 'panel', ...props }: HTMLMotionProps<'div'> & {
  kind?: 'panel' | 'backdrop' | 'drawer' | 'flush'
}) {
  const present = useIsPresent()
  const reduced = useMotionPreference()
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    ref.current?.toggleAttribute('inert', !present)
  }, [present])
  const modal = props['aria-modal'] === true || props['aria-modal'] === 'true'
  const takeFocus = modal || kind === 'drawer'
  useLayoutEffect(() => {
    const dialog = ref.current
    if (!present || !takeFocus || !dialog) return
    const previous = document.activeElement
    const target = modal ? tabbableControls(dialog)[0] ?? dialog
      : dialog.querySelector<HTMLElement>('input, button, [href]')
    target?.focus({ preventScroll: true })
    function trapTab(event: KeyboardEvent) {
      if (event.key !== 'Tab' || event.defaultPrevented || !dialog) return
      const controls = tabbableControls(dialog)
      const first = controls[0]
      const last = controls.at(-1)
      const active = document.activeElement
      if (first && controls.some((control) => control === active) &&
        active !== (event.shiftKey ? first : last)) return
      event.preventDefault()
      const next = (event.shiftKey ? last : first) ?? dialog
      next.focus({ preventScroll: true })
    }
    if (modal) document.addEventListener('keydown', trapTab)
    return () => {
      if (modal) document.removeEventListener('keydown', trapTab)
      if (!(previous instanceof HTMLElement)) return
      const restoreFocus = () => {
        if (previous.isConnected) previous.focus({ preventScroll: true })
      }
      if (modal) {
        queueMicrotask(() => {
          const active = document.activeElement
          if (active === document.body || dialog.contains(active)) restoreFocus()
        })
      } else {
        restoreFocus()
      }
    }
  }, [modal, present, takeFocus])
  const state = kind === 'drawer' ? { x: 18, opacity: 0 }
    : kind === 'panel' ? { y: 7, scale: .99, opacity: 0 }
    : { opacity: 0 }
  return (
    <m.div
      data-motion-fallback
      {...props}
      ref={ref}
      tabIndex={modal ? props.tabIndex ?? -1 : props.tabIndex}
      aria-hidden={!present || props['aria-hidden']}
      style={present ? props.style : { ...props.style, pointerEvents: 'none' }}
      initial={reduced ? false : state}
      animate={{ opacity: 1, x: 0, y: 0, scale: 1 }}
      exit={reduced ? undefined : state}
      transition={kind === 'backdrop' || kind === 'flush'
        ? { duration: .14 }
        : { type: 'spring', stiffness: 470, damping: 35 }}
    />
  )
}
