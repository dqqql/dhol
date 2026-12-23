export type Position = { x: number; y: number }

/** Find the longest arc that keeps every action circle inside the viewport. */
export function radialPositions(position: Position, count: number, viewport: { width: number; height: number }, actionSize = 54): Position[] {
  if (count <= 0) return []
  const cx = position.x + 26
  const cy = position.y + 26
  const margin = actionSize / 2 + 6
  const maxRadius = Math.max(36, Math.min(Math.max(100, count * 32), Math.min(viewport.width, viewport.height) * .62))
  let radius = maxRadius
  let feasible: boolean[] = []
  for (; radius >= 30; radius -= 2) {
    feasible = Array.from({ length: 360 }, (_, degree) => {
      const angle = degree * Math.PI / 180
      const x = cx + radius * Math.cos(angle)
      const y = cy + radius * Math.sin(angle)
      return x >= margin && x <= viewport.width - margin && y >= margin && y <= viewport.height - margin
    })
    if (feasible.some(Boolean)) break
  }
  if (!feasible.some(Boolean)) return Array.from({ length: count }, () => ({ x: Math.min(viewport.width - margin, Math.max(margin, cx)), y: Math.min(viewport.height - margin, Math.max(margin, cy)) }))
  if (feasible.every(Boolean)) return Array.from({ length: count }, (_, index) => {
    const angle = (-90 + index * 360 / count) * Math.PI / 180
    return { x: radius * Math.cos(angle), y: radius * Math.sin(angle) }
  })
  let bestStart = 0
  let bestLength = 0
  let currentStart = 0
  let currentLength = 0
  for (let step = 0; step < 720; step++) {
    if (feasible[step % 360]) {
      if (!currentLength) currentStart = step
      currentLength++
      if (currentLength > bestLength && currentLength <= 360) { bestStart = currentStart; bestLength = currentLength }
    } else currentLength = 0
  }
  const inset = Math.min(5, Math.floor(bestLength / 6))
  const start = bestStart + inset
  const sweep = Math.max(0, bestLength - 1 - inset * 2)
  return Array.from({ length: count }, (_, index) => {
    const degree = count === 1 ? start + sweep / 2 : start + sweep * index / (count - 1)
    const angle = degree * Math.PI / 180
    return { x: radius * Math.cos(angle), y: radius * Math.sin(angle) }
  })
}
