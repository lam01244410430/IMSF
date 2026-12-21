export function markMotionFeaturesUnavailable(error: unknown) {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.motionFeatures = 'unavailable'
  }
  console.warn('Motion feature bundle failed to load; using static rendering fallback.', error)
}

export function withStaticRenderingFallback<T>(promise: Promise<T>): Promise<T> {
  return promise.catch((error) => {
    markMotionFeaturesUnavailable(error)
    throw error
  })
}

export function loadMotionFeatures() {
  return withStaticRenderingFallback(
    import('./motion-features').then((module) => module.default),
  )
}

export function loadMaxMotionFeatures() {
  return withStaticRenderingFallback(
    import('./motion-features-max').then((module) => module.default),
  )
}
