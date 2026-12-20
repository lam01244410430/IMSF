import { useEffect, useRef } from 'react'
import { useInView, useMotionValue, useReducedMotion, useSpring } from 'motion/react'

// Magic UI: https://magicui.design/docs/components/number-ticker (MIT; see LICENSE.md)
export function NumberTicker({
  value,
  format,
}: {
  value: number
  format: (value: number) => string
}) {
  const ref = useRef<HTMLSpanElement>(null)
  const reduceMotion = useReducedMotion()
  const animated = !reduceMotion && typeof IntersectionObserver !== 'undefined' && Number.isFinite(value)
  const motionValue = useMotionValue(0)
  const springValue = useSpring(motionValue, { damping: 30, stiffness: 170 })
  const inView = useInView(ref, { once: true })
  const final = format(value)

  useEffect(() => {
    if (animated && inView) motionValue.set(value)
  }, [animated, inView, motionValue, value])

  useEffect(() => {
    if (!animated) return
    const update = (latest: number) => {
      if (ref.current) ref.current.textContent = format(latest)
    }
    update(springValue.get())
    return springValue.on('change', update)
  }, [animated, format, springValue])

  if (!animated) return <>{final}</>

  return (
    <>
      <span className="sr-only">{final}</span>
      <span ref={ref} aria-hidden="true">{format(0)}</span>
    </>
  )
}
