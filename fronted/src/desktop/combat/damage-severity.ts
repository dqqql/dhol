export function damageSeverity(damageTotal: number, minorThreshold: string | null, majorThreshold: string | null): { severity: 'minor' | 'major' | 'severe'; suggestedHp: 1 | 2 | 3 } {
  const major = minorThreshold === null ? NaN : Number.parseInt(minorThreshold, 10)
  const severe = majorThreshold === null ? NaN : Number.parseInt(majorThreshold, 10)
  if (Number.isFinite(severe) && damageTotal >= severe) return { severity: 'severe', suggestedHp: 3 }
  if (Number.isFinite(major) && damageTotal >= major) return { severity: 'major', suggestedHp: 2 }
  return { severity: 'minor', suggestedHp: 1 }
}
