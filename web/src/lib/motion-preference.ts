import { useSyncExternalStore } from 'react'

const query = '(prefers-reduced-motion: reduce)'

function subscribe(update: () => void) {
  const preference = window.matchMedia?.(query)
  preference?.addEventListener('change', update)
  return () => preference?.removeEventListener('change', update)
}

function prefersReducedMotion() {
  return window.matchMedia?.(query).matches ?? true
}

export function useMotionPreference() {
  return useSyncExternalStore(subscribe, prefersReducedMotion, () => true)
}
