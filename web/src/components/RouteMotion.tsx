import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { AnimatePresence, LazyMotion, useIsPresent } from 'motion/react'
import * as m from 'motion/react-m'
import { useLocation, useOutlet } from 'react-router'
import { loadMotionFeatures } from '../lib/load-motion-features'
import { useMotionPreference } from '../lib/motion-preference'

function RouteFrame({ children, enter, motion }: { children: ReactNode; enter: boolean; motion: boolean }) {
  const present = useIsPresent()
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    ref.current?.toggleAttribute('inert', !present)
  }, [present])
  return (
    <m.div
      data-motion-fallback
      ref={ref}
      className="route-motion-frame"
      data-exiting={!present || undefined}
      aria-hidden={!present || undefined}
      initial={enter ? { opacity: 0, y: 5 } : false}
      animate={{ opacity: 1, y: 0 }}
      exit={motion ? { opacity: 0, y: -4, transition: { duration: .12 } } : undefined}
      transition={{ duration: .18, ease: 'easeOut' }}
    >
      {children}
    </m.div>
  )
}

export function RouteMotion({ routeKey, immediate = false, children }: {
  routeKey: string
  immediate?: boolean
  children: ReactNode
}) {
  const reduced = useMotionPreference()
  if (typeof window.matchMedia !== 'function') return <>{children}</>
  return (
    <LazyMotion features={loadMotionFeatures}>
      <div className="route-motion">
        <AnimatePresence initial={false}>
          <RouteFrame key={routeKey} enter={!immediate && !reduced} motion={!reduced}>{children}</RouteFrame>
        </AnimatePresence>
      </div>
    </LazyMotion>
  )
}

export function AnimatedOutlet() {
  const { pathname } = useLocation()
  const outlet = useOutlet()
  return <RouteMotion routeKey={pathname}>{outlet}</RouteMotion>
}
