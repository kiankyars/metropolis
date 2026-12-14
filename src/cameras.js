// Local coordinates in kilometres. Heading is measured from south.
export const cameras = [
  { name: 'Market Street', x: 1.34, z: -3.51, angle: 0.47, pitch: 1.385, span: 3.42, pace: 0.018 },
  { name: 'Bay Bridge', x: 2.37, z: -3.72, angle: 1.74, pitch: 1.38, span: 2.85, pace: 0.017 },
  { name: 'Downtown', x: 1.46, z: -3.8, angle: -1.99, pitch: 1.26, span: 2.69, pace: 0.047 },
  { name: 'The Mission', x: 0.43, z: -0.18, angle: -0.54, pitch: 1.24, span: 3.18, pace: 0.022 },
  { name: 'Transbay Tube', x: 6.25, z: -4.59, angle: 1.26, pitch: 1.04, span: 8.6, pace: 0.025 },
  { name: 'Oakland', x: 13.17, z: -5.92, angle: -0.3, pitch: 1.165, span: 2.81, pace: 0.023 },
  { name: 'Bay Area', x: 20.2, z: 6.25, angle: 0.09, pitch: 0.59, span: 78, pace: 0 },
]
export function viewpoint(i, screen) {
  const { x, z, angle, pitch, span } = cameras[i]
  const narrow = screen.w < 760
  if (narrow && i === 0) return { x: 2.09, z: -4.08, angle: 2.18, pitch: 1.396, span: 3.72 }
  const scale = narrow ? (i === 6 ? 2.05 : 1.12) : 1
  return { x, z, angle, pitch: narrow ? Math.min(pitch, 1.32) : pitch, span: span * scale }
}
export function shortest(start, end) {
  return start + Math.atan2(Math.sin(end - start), Math.cos(end - start))
}
export function travel(view, dest, seconds) {
  const from = { ...view },
    to = { ...dest, angle: shortest(view.angle, dest.angle) }
  const distance = Math.hypot(view.x - dest.x, view.z - dest.z)
  const jump = Math.max(0, distance - Math.max(view.span, dest.span) * 0.65)
  return (elapsed) => {
    const t = Math.min(elapsed / seconds, 1)
    const u = t * t * t * (10 + t * (6 * t - 15))
    const result = {}
    for (const k of ['x', 'z', 'pitch', 'angle', 'span']) result[k] = from[k] + (to[k] - from[k]) * u
    result.span += jump * 3.25 * u * (1 - u)
    result.pitch -= Math.min(0.45, jump * 0.048) * 4 * u * (1 - u)
    return result
  }
}
