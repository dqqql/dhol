import type { BatchSubCommand, CharacterSummary, MapToken, RoomAutomationSettings } from '@dhgc/shared/desktop'
import type { EnemyHandCard } from '../combat/enemy-types'
import type { RoomSync } from '../state/room-sync'
import TokenStatusBars, { type StatusBar, type TokenStatusGeometry } from './TokenStatusBars'

// Temporary beta controls; use the existing resource commands and enemy-status sync.
export default function TokenResourceEditor({ token, automation, isGm, characters, enemyHand, sync, connected, geometry }: {
  token: MapToken
  automation: RoomAutomationSettings
  isGm: boolean
  characters: CharacterSummary[]
  enemyHand: EnemyHandCard[]
  sync: RoomSync
  connected: boolean
  geometry: TokenStatusGeometry
}) {
  const setValue = (resource: StatusBar['resource'], value: number) => {
    try {
      if (token.binding?.kind === 'character') {
        const name = token.binding.characterName
        const character = characters.find(item => item.name === name)
        if (!character) return
        const identity = { name, generation: character.generation }
        const commands: BatchSubCommand[] = []
        if (resource === 'hope') {
          const difference = value - character.resources.hope
          for (let i = 0; i < Math.abs(difference); i++) commands.push({ type: 'character.adjustHope', ...identity, delta: difference > 0 ? 1 : -1 })
        } else {
          const track = character.resources[resource]
          const targetMarked = resource === 'stress' ? value : track.length - value
          const difference = targetMarked - track.filter(Boolean).length
          const marked = difference > 0
          let remaining = Math.abs(difference)
          track.forEach((previous, index) => {
            if (remaining > 0 && previous !== marked) {
              commands.push({ type: 'character.setMark', ...identity, resource, index, marked })
              remaining--
            }
          })
        }
        if (commands.length === 1) sync.submit(commands[0])
        else if (commands.length) sync.submit({ type: 'room.batch', commands })
      } else if (isGm && token.binding?.kind === 'enemy' && (resource === 'hp' || resource === 'stress')) {
        const enemyId = token.binding.enemyId
        const status = enemyHand.find(card => card.instanceId === enemyId) ?? token.enemyStatus
        if (!status) return
        const field = resource === 'hp' ? 'hpMarked' : 'stressMarked'
        const { hpMarked, hpMax, stressMarked, stressMax, difficulty, majorThreshold, severeThreshold, attackModifier } = status
        sync.submit({ type: 'map.token.update', id: token.id, patch: { enemyStatus: {
          hpMarked, hpMax, stressMarked, stressMax, difficulty, majorThreshold, severeThreshold, attackModifier, [field]: resource === 'hp' ? hpMax - value : value,
        } } })
      }
    } catch { /* The sync UI reports submission failures. */ }
  }
  return <g role="group" aria-label="Token 数值调整" onPointerDown={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()}>
    <TokenStatusBars token={token} automation={automation} isGm={isGm} characters={characters} enemyHand={enemyHand}
      geometry={geometry} expanded disabled={!connected} onSetValue={setValue} />
  </g>
}
