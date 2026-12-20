import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { AnimatePresence, domAnimation, LazyMotion, useIsPresent, type HTMLMotionProps } from 'motion/react'
import * as m from 'motion/react-m'
import { useMotionPreference } from '../lib/motion-preference'

export function OverlayPresence({ children }: { children: ReactNode }) {
  return (
    <LazyMotion features={domAnimation}>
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
  const takeFocus = props['aria-modal'] === true || props['aria-modal'] === 'true' || kind === 'drawer'
  useLayoutEffect(() => {
    if (!present || !takeFocus) return
    const previous = document.activeElement
    const target = ref.current?.querySelector<HTMLElement>('input, button, [href]')
    target?.focus({ preventScroll: true })
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true })
    }
  }, [present, takeFocus])
  const state = kind === 'drawer' ? { x: 18, opacity: 0 }
    : kind === 'panel' ? { y: 7, scale: .99, opacity: 0 }
    : { opacity: 0 }
  return (
    <m.div
      {...props}
      ref={ref}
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
