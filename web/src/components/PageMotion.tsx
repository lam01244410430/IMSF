import type { ReactNode } from 'react'
import { LazyMotion, useReducedMotion, type FeatureBundle, type LazyFeatureBundle } from 'motion/react'
import * as m from 'motion/react-m'
import { loadMotionFeatures } from '../lib/load-motion-features'

export function PageMotion({
  as = 'div',
  children,
  features = loadMotionFeatures,
  className,
  id,
}: {
  as?: 'div' | 'main'
  children: ReactNode
  features?: FeatureBundle | LazyFeatureBundle
  className?: string
  id?: string
}) {
  const reduceMotion = useReducedMotion()
  const Element = as === 'main' ? m.main : m.div
  return (
    <LazyMotion features={features} strict>
      <Element
        data-motion-fallback
        id={id}
        className={className}
        initial={reduceMotion ? false : { opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: reduceMotion ? 0 : 0.22, ease: 'easeOut' }}
      >
        {children}
      </Element>
    </LazyMotion>
  )
}
