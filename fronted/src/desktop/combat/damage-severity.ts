export function damageSeverity(damageTotal: number, minorThreshold: number | string | null, majorThreshold: number | string | null): { severity: 'minor' | 'major' | 'severe'; suggestedHp: 1 | 2 | 3 } {
  // Daggerheart thresholds are named by the tier below them: reaching the sheet's
  // "minorThreshold" (轻伤阈值) makes damage Major, reaching "majorThreshold" (重伤阈值) makes it Severe.
  const majorCutoff = typeof minorThreshold === 'string' ? Number.parseInt(minorThreshold, 10) : minorThreshold ?? NaN
  const severeCutoff = typeof majorThreshold === 'string' ? Number.parseInt(majorThreshold, 10) : majorThreshold ?? NaN
  if (Number.isFinite(severeCutoff) && damageTotal >= severeCutoff) return { severity: 'severe', suggestedHp: 3 }
  if (Number.isFinite(majorCutoff) && damageTotal >= majorCutoff) return { severity: 'major', suggestedHp: 2 }
  return { severity: 'minor', suggestedHp: 1 }
}
