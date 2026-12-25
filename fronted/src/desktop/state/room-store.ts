import { createStore } from 'zustand/vanilla'
import { EMPTY_MAP, type RoomEvent, type RoomMap, type RoomV2Model } from '@dhgc/shared/desktop'

export interface ConfirmedRoomState { room: RoomV2Model | null }

function syncActiveMapEntry(room: RoomV2Model, nextMap: RoomMap, nextSpotlight?: string | null): Pick<RoomV2Model, 'map' | 'maps' | 'spotlightTokenId'> {
  const spotlightTokenId = nextSpotlight !== undefined ? nextSpotlight : (room.spotlightTokenId ?? null)
  if (!room.maps?.length) return { map: nextMap, spotlightTokenId }
  const activeId = room.activeMapId ?? room.maps[0].id
  return {
    map: nextMap,
    spotlightTokenId,
    maps: room.maps.map(entry => entry.id === activeId
      ? { ...entry, ...nextMap, spotlightTokenId }
      : entry),
  }
}

export function applyRoomEvent(room: RoomV2Model, event: RoomEvent): RoomV2Model {
  const base = { ...room, seq: event.seq, ...(event.log ? { roomLog: [...(room.roomLog ?? []), event.log].slice(-50) } : {}) }
  const map = room.map ?? EMPTY_MAP
  switch (event.type) {
    case 'room.logAppended': return { ...base, roomLog: [...(room.roomLog ?? []), event.entry].slice(-50) }
    case 'room.logCleared': return { ...base, roomLog: [] }
    case 'character.replaced': {
      const existing = room.characters.find(character => character.name === event.name)
      const characters = existing
        ? room.characters.map(character => character.name === event.name ? event.summary : character)
        : [...room.characters, event.summary]
      return { ...base, characters: characters.sort((a, b) => a.position - b.position) }
    }
    case 'character.resourcesChanged': return { ...base, characters: room.characters.map(character => character.name === event.name && character.generation === event.generation ? { ...character, resources: event.resources } : character), ...(event.statuses ? { statuses: event.statuses } : {}) }
    case 'character.deleted': {
      const bindings = { ...(room.characterBindings ?? {}) }
      delete bindings[event.name]
      const actions = { ...(room.characterActions ?? {}) }
      delete actions[event.name]
      const nextMap = room.map?.tokens.some(token => token.binding?.kind === 'character' && token.binding.characterName === event.name)
        ? { ...room.map, tokens: room.map.tokens.map(token => token.binding?.kind === 'character' && token.binding.characterName === event.name ? { ...token, binding: undefined } : token) }
        : room.map
      const nextMaps = room.maps?.map(entry => entry.tokens.some(token => token.binding?.kind === 'character' && token.binding.characterName === event.name)
        ? { ...entry, tokens: entry.tokens.map(token => token.binding?.kind === 'character' && token.binding.characterName === event.name ? { ...token, binding: undefined } : token) }
        : entry)
      return { ...base, characters: room.characters.filter(character => character.name !== event.name), characterBindings: bindings, characterActions: actions, statuses: (room.statuses ?? []).filter(status => status.actorKey !== `pc:${event.name}`), ...(nextMap ? { map: nextMap } : {}), ...(nextMaps ? { maps: nextMaps } : {}) }
    }
    case 'character.actionsChanged': return { ...base, characterActions: { ...room.characterActions, [event.name]: event.actions } }
    case 'status.changed': return { ...base, statuses: event.statuses }
    case 'statusDef.changed': return { ...base, statusDefs: event.statusDefs }
    case 'room.sceneChanged': return { ...base, sceneActive: event.sceneActive, ...(event.statuses ? { statuses: event.statuses } : {}) }
    case 'room.restChanged': return {
      ...base,
      activeRest: event.activeRest,
      ...(event.fear ? { fear: event.fear } : {}),
      ...(event.roll ? { dice: [...room.dice, event.roll].slice(-50) } : {}),
      ...(event.statuses ? { statuses: event.statuses } : {}),
    }
    case 'character.restActionResolved': return {
      ...base,
      characters: room.characters.map(character => character.name === event.name && character.generation === event.generation ? { ...character, resources: event.resources } : character),
      ...(event.roll ? { dice: [...room.dice, event.roll].slice(-50) } : {}),
      ...(event.statuses ? { statuses: event.statuses } : {}),
    }
    case 'map.spotlightChanged': return { ...base, ...syncActiveMapEntry(room, map, event.spotlightTokenId), ...(event.statuses ? { statuses: event.statuses } : {}) }
    case 'map.created': {
      const currentMaps = room.maps ?? [{ id: room.activeMapId ?? 'default', name: '默认地图', ...map, spotlightTokenId: room.spotlightTokenId ?? null }]
      const exists = currentMaps.some(item => item.id === event.map.id)
      return {
        ...base,
        maps: exists ? currentMaps.map(item => item.id === event.map.id ? event.map : item) : [...currentMaps, event.map],
        activeMapId: room.activeMapId ?? currentMaps[0]?.id ?? 'default',
      }
    }
    case 'map.renamed': {
      const currentMaps = room.maps ?? [{ id: room.activeMapId ?? 'default', name: '默认地图', ...map, spotlightTokenId: room.spotlightTokenId ?? null }]
      return {
        ...base,
        maps: currentMaps.map(item => item.id === event.id ? { ...item, name: event.name } : item),
      }
    }
    case 'map.switched': {
      const synced = syncActiveMapEntry(room, map, room.spotlightTokenId ?? null)
      const currentMaps = synced.maps ?? [{ id: room.activeMapId ?? 'default', name: '默认地图', ...map, spotlightTokenId: room.spotlightTokenId ?? null }]
      return {
        ...base,
        activeMapId: event.activeMapId,
        map: event.map,
        spotlightTokenId: event.spotlightTokenId,
        maps: currentMaps.map(item => item.id === event.activeMapId ? { ...item, ...event.map, spotlightTokenId: event.spotlightTokenId } : item),
        ...(event.sceneActive !== undefined ? { sceneActive: event.sceneActive } : {}),
        ...(event.statuses ? { statuses: event.statuses } : {}),
      }
    }
    case 'map.deleted': {
      const synced = syncActiveMapEntry(room, map, room.spotlightTokenId ?? null)
      const remaining = (synced.maps ?? []).filter(item => item.id !== event.id)
      return {
        ...base,
        activeMapId: event.activeMapId,
        map: event.map,
        spotlightTokenId: event.spotlightTokenId,
        maps: remaining.map(item => item.id === event.activeMapId ? { ...item, ...event.map, spotlightTokenId: event.spotlightTokenId } : item),
        ...(event.sceneActive !== undefined ? { sceneActive: event.sceneActive } : {}),
        ...(event.statuses ? { statuses: event.statuses } : {}),
      }
    }
    case 'map.tokenAsset.created': {
      const current = room.tokenLibrary ?? []
      const exists = current.some(item => item.id === event.asset.id)
      return {
        ...base,
        tokenLibrary: exists ? current.map(item => item.id === event.asset.id ? event.asset : item) : [...current, event.asset],
      }
    }
    case 'map.tokenAsset.deleted': {
      const nextLibrary = (room.tokenLibrary ?? []).filter(item => item.id !== event.id)
      if (!event.backfilledTokens?.length) {
        return { ...base, tokenLibrary: nextLibrary }
      }
      const byMap = new Map<string, Map<string, typeof event.backfilledTokens[number]['token']>>()
      for (const item of event.backfilledTokens) {
        let mapTokens = byMap.get(item.mapId)
        if (!mapTokens) { mapTokens = new Map(); byMap.set(item.mapId, mapTokens) }
        mapTokens.set(item.token.id, item.token)
      }
      const activeId = room.activeMapId ?? room.maps?.[0]?.id ?? 'default'
      const activeBackfill = byMap.get(activeId)
      const nextMap = activeBackfill
        ? { ...map, tokens: map.tokens.map(token => activeBackfill.get(token.id) ?? token) }
        : map
      const nextMaps = room.maps?.map(entry => {
        const entryBackfill = byMap.get(entry.id)
        return entryBackfill ? { ...entry, tokens: entry.tokens.map(token => entryBackfill.get(token.id) ?? token) } : entry
      })
      return { ...base, tokenLibrary: nextLibrary, map: nextMap, ...(nextMaps ? { maps: nextMaps } : {}) }
    }
    case 'room.batched': return event.events.filter(inner => inner.type !== 'room.logAppended').reduce((state, inner) => applyRoomEvent(state, { ...inner, seq: event.seq }), base)
    case 'action.interactionPrompted':
    case 'action.interactionResolved': return base
    case 'enemy.upserted': {
      const current = room.enemies ?? []
      const exists = current.some(item => item.id === event.enemy.id)
      return {
        ...base,
        enemies: exists
          ? current.map(item => (item.id === event.enemy.id ? event.enemy : item))
          : [...current, event.enemy],
      }
    }
    case 'enemy.deleted':
      return { ...base, enemies: (room.enemies ?? []).filter(item => item.id !== event.id) }
    case 'character.ownerChanged': return { ...base, characterBindings: event.bindings }
    case 'combat.damageResolved': return event.resources ? { ...base, characters: room.characters.map(character => character.name === event.characterName && character.generation === event.generation ? { ...character, resources: event.resources! } : character) } : base
    case 'room.fearChanged': return { ...base, fear: event.fear }
    case 'room.automationChanged': return { ...base, automation: event.automation }
    case 'room.permissionsChanged': return { ...base, permissions: event.permissions }
    case 'room.gmChanged': return {
      ...base,
      gmId: event.gmId,
      statuses: event.statuses ?? room.statuses?.filter(status => status.visibility !== 'gm_only'),
      enemies: event.enemies,
      tokenLibrary: event.tokenLibrary ?? room.tokenLibrary?.filter(asset => asset.category === 'player'),
    }
    case 'dice.rolled': return { ...base, dice: [...room.dice, event.roll].slice(-50),
      ...(event.fear ? { fear: event.fear } : {}),
      ...(event.characterResources ? { characters: room.characters.map(character => character.name === event.characterResources?.name && character.generation === event.characterResources.generation ? { ...character, resources: event.characterResources.resources } : character) } : {}), ...(event.statuses ? { statuses: event.statuses } : {}) }
    case 'dice.historyCleared': return { ...base, dice: [] }
    case 'xcard.changed': return { ...base, xCard: event.xCard }
    case 'room.pollStarted':
    case 'room.pollUpdated': return { ...base, activePoll: event.poll }
    case 'room.pollResolved': return { ...base, activePoll: null }
    case 'clock.changed': return { ...base, clocks: room.clocks.some(clock => clock.id === event.clock.id) ? room.clocks.map(clock => clock.id === event.clock.id ? event.clock : clock) : [...room.clocks, event.clock] }
    case 'clock.deleted': return { ...base, clocks: room.clocks.filter(clock => clock.id !== event.id) }
    case 'map.overlay.changed': return { ...base, ...syncActiveMapEntry(room, { ...map, overlay: event.image }) }
    case 'map.token.changed': return { ...base, ...syncActiveMapEntry(room, { ...map, tokens: map.tokens.some(item => item.id === event.token.id) ? map.tokens.map(item => item.id === event.token.id ? event.token : item) : [...map.tokens, event.token] }) }
    case 'map.token.deleted': {
      const nextMap = {
        ...map,
        tokens: map.tokens.filter(item => item.id !== event.id),
        groundVfx: (map.groundVfx ?? []).filter(item => item.geometry.kind !== 'token_line' || (item.geometry.fromTokenId !== event.id && item.geometry.toTokenId !== event.id)),
      }
      const nextSpotlight = room.spotlightTokenId === event.id ? null : (room.spotlightTokenId ?? null)
      return {
        ...base,
        ...(event.statuses ? { statuses: event.statuses } : {}),
        ...syncActiveMapEntry(room, nextMap, nextSpotlight),
      }
    }
    case 'map.stroke.added': return { ...base, ...syncActiveMapEntry(room, { ...map, strokes: [...map.strokes, event.stroke] }) }
    case 'map.stroke.deleted': return { ...base, ...syncActiveMapEntry(room, { ...map, strokes: map.strokes.filter(item => item.id !== event.id) }) }
    case 'map.vfx.created': return { ...base, ...syncActiveMapEntry(room, { ...map, groundVfx: [...(map.groundVfx ?? []).filter(item => item.id !== event.vfx.id), event.vfx] }) }
    case 'map.vfx.deleted': return { ...base, ...syncActiveMapEntry(room, { ...map, groundVfx: (map.groundVfx ?? []).filter(item => item.id !== event.id) }) }
    default: return base
  }
}

export function createRoomStore() {
  const store = createStore<ConfirmedRoomState>(() => ({ room: null }))
  return {
    getState: store.getState,
    subscribe: store.subscribe,
    setRoom(room: RoomV2Model | null) { store.setState({ room }) },
    apply(event: RoomEvent) {
      const room = store.getState().room
      if (room && event.seq === room.seq + 1) store.setState({ room: applyRoomEvent(room, event) })
    },
    destroy() { store.setState({ room: null }) },
  }
}

export type RoomStore = ReturnType<typeof createRoomStore>
