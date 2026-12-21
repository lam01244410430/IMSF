export function loadMotionFeatures() {
  return import('./motion-features').then((module) => module.default)
}

export function loadMaxMotionFeatures() {
  return import('./motion-features-max').then((module) => module.default)
}
