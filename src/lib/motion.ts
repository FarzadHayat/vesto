export const prefersStill = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Smooth scrolling, unless the person asked for less motion. */
export const glide = (): ScrollBehavior => (prefersStill() ? 'auto' : 'smooth')
