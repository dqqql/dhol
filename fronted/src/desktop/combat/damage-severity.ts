export function damageSeverity(damageTotal: number, minorThreshold: string | null, majorThreshold: string | null): { severity: 'minor' | 'major' | 'severe'; suggestedHp: 1 | 2 | 3 } {
  // Daggerheart thresholds are named by the tier below them: reaching the sheet's
  // "minorThreshold" (轻伤阈值) makes damage Major, reaching "majorThreshold" (重伤阈值) makes it Severe.
  const majorCutoff = minorThreshold === null ? NaN : Number.parseInt(minorThreshold, 10)
  const severeCutoff = majorThreshold === null ? NaN : Number.parseInt(majorThreshold, 10)
  if (Number.isFinite(severeCutoff) && damageTotal >= severeCutoff) return { severity: 'severe', suggestedHp: 3 }
  if (Number.isFinite(majorCutoff) && damageTotal >= majorCutoff) return { severity: 'major', suggestedHp: 2 }
  return { severity: 'minor', suggestedHp: 1 }
}
