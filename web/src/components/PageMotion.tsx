import type { ReactNode } from 'react'
import { domAnimation, LazyMotion, useReducedMotion } from 'motion/react'
import * as m from 'motion/react-m'

export function PageMotion({
  as = 'div',
  children,
  features = domAnimation,
  className,
  id,
}: {
  as?: 'div' | 'main'
  children: ReactNode
  features?: typeof domAnimation
  className?: string
  id?: string
}) {
  const reduceMotion = useReducedMotion()
  const Element = as === 'main' ? m.main : m.div
  return (
    <LazyMotion features={features} strict>
      <Element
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
