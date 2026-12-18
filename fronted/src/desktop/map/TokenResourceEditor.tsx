import type { CharacterSummary, MapToken, RoomAutomationSettings } from '@dhgc/shared/desktop'
import type { EnemyHandCard } from '../combat/enemy-types'
import type { RoomSync } from '../state/room-sync'
import { tokenStatusBars } from './TokenStatusBars'

// Temporary beta controls; use the existing resource commands and enemy-status sync.
export default function TokenResourceEditor({ token, automation, isGm, characters, enemyHand, sync, connected, onClose }: {
  token: MapToken
  automation: RoomAutomationSettings
  isGm: boolean
  characters: CharacterSummary[]
  enemyHand: EnemyHandCard[]
  sync: RoomSync
  connected: boolean
  onClose(): void
}) {
  const bars = tokenStatusBars(token, automation, isGm, characters, enemyHand)
  const labels = { hp: '生命', stress: '压力', armor: '护甲', hope: '希望' }
  const adjust = (resource: typeof bars[number]['resource'], delta: 1 | -1) => {
    try {
      if (token.binding?.kind === 'character') {
        const name = token.binding.characterName
        const character = characters.find(item => item.name === name)
        if (!character) return
        const identity = { name, generation: character.generation }
        if (resource === 'hope') sync.submit({ type: 'character.adjustHope', ...identity, delta })
        else {
          const marked = resource === 'stress' ? delta === 1 : delta === -1
          const index = character.resources[resource].findIndex(value => value !== marked)
          if (index >= 0) sync.submit({ type: 'character.setMark', ...identity, resource, index, marked })
        }
      } else if (isGm && token.binding?.kind === 'enemy' && (resource === 'hp' || resource === 'stress')) {
        const enemyId = token.binding.enemyId
        const status = token.enemyStatus ?? enemyHand.find(card => card.instanceId === enemyId)
        if (!status) return
        const field = resource === 'hp' ? 'hpMarked' : 'stressMarked'
        const max = resource === 'hp' ? status.hpMax : status.stressMax
        const value = Math.max(0, Math.min(max, status[field] + (resource === 'hp' ? -delta : delta)))
        const { hpMarked, hpMax, stressMarked, stressMax, difficulty, majorThreshold, severeThreshold, attackModifier } = status
        sync.submit({ type: 'map.token.update', id: token.id, patch: { enemyStatus: {
          hpMarked, hpMax, stressMarked, stressMax, difficulty, majorThreshold, severeThreshold, attackModifier, [field]: value,
        } } })
      }
    } catch { /* The sync UI reports submission failures. */ }
  }
  return <div className="room-map-token-editor" role="group" aria-label="Token 数值调整">
    <strong>{token.name}</strong>
    {bars.map(bar => <span key={bar.resource}>
      <span>{labels[bar.resource]} {bar.filled} / {bar.total} </span>
      <button type="button" className="room-map-btn-sm" aria-label={`减少${labels[bar.resource]}`} disabled={!connected || bar.filled <= 0} onClick={() => adjust(bar.resource, -1)}>−</button>
      <button type="button" className="room-map-btn-sm" aria-label={`增加${labels[bar.resource]}`} disabled={!connected || bar.filled >= bar.total} onClick={() => adjust(bar.resource, 1)}>+</button>
    </span>)}
    {!bars.length && <span>当前 Token 没有显示的数值</span>}
    <button type="button" className="room-map-btn-sm" onClick={onClose}>关闭数值调整</button>
  </div>
}
