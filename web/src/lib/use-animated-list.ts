import { useAutoAnimate } from '@formkit/auto-animate/react'
import { useMotionPreference } from './motion-preference'

export function useAnimatedList<T extends HTMLElement>() {
  const [ref] = useAutoAnimate<T>({ duration: 180 })
  return useMotionPreference() ? undefined : ref
}
