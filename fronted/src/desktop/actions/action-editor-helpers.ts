import {
  BUILTIN_STATUS_PRESETS,
  mapTokenSize,
  MAX_DEPTH,
  type ActionBlock,
  type ActionCondition,
  type ActionRange,
  type ActionResourceKind,
  type ActionScript,
  type CharacterAttribute,
  type DynamicInt,
  type MapToken,
  type StatusExpiry,
  type StatusPolarity,
} from '@dhgc/shared/desktop'
import { MAP_RANGES, tokenTouchesRange } from '../map/map-geometry'

export type BlockCategory = 'blue' | 'red' | 'yellow' | 'slate'

export interface BlockMeta {
  kind: ActionBlock['kind']
  label: string
  category: BlockCategory
  categoryLabel: string
}

export const BLOCK_CATALOG: BlockMeta[] = [
  { kind: 'pay_resource', label: '消耗资源', category: 'blue', categoryLabel: '触发与检定' },
  { kind: 'roll_action_check', label: '投掷检定', category: 'blue', categoryLabel: '触发与检定' },
  { kind: 'request_reaction_roll', label: '发起反应检定', category: 'blue', categoryLabel: '触发与检定' },
  { kind: 'deal_damage', label: '造成伤害', category: 'red', categoryLabel: '伤害与资源' },
  { kind: 'modify_resource', label: '增减/恢复资源', category: 'red', categoryLabel: '伤害与资源' },
  { kind: 'apply_status', label: '施加状态', category: 'yellow', categoryLabel: '状态与分支' },
  { kind: 'remove_status', label: '移除/净化状态', category: 'yellow', categoryLabel: '状态与分支' },
  { kind: 'if_else', label: '如果…否则…', category: 'yellow', categoryLabel: '状态与分支' },
  { kind: 'prompt_choice', label: '分支选择', category: 'yellow', categoryLabel: '状态与分支' },
  { kind: 'select_targets', label: '选择目标', category: 'slate', categoryLabel: '目标与世界' },
  { kind: 'move_token', label: '移动棋子', category: 'slate', categoryLabel: '目标与世界' },
  { kind: 'adjust_clock', label: '调整倒计时', category: 'slate', categoryLabel: '目标与世界' },
  { kind: 'broadcast_log', label: '播报叙事卡', category: 'slate', categoryLabel: '目标与世界' },
]

export const BLOCK_META_MAP: Record<ActionBlock['kind'], BlockMeta> = Object.fromEntries(
  BLOCK_CATALOG.map(item => [item.kind, item])
) as Record<ActionBlock['kind'], BlockMeta>

export const RANGE_OPTIONS: Array<{ value: ActionRange; label: string }> = [
  { value: 'self', label: '自身' },
  { value: 'melee', label: '近战 (1格)' },
  { value: 'very_close', label: '邻近 (3格)' },
  { value: 'close', label: '近距离 (6格)' },
  { value: 'far', label: '远距离 (12格)' },
]

export const RANGE_LABELS: Record<ActionRange, string> = {
  self: '自身',
  melee: '近战',
  very_close: '邻近',
  close: '近距离',
  far: '远距离',
  very_far: '极远',
}

export const TRAIT_OPTIONS: Array<{ value: CharacterAttribute; label: string }> = [
  { value: 'agility', label: '敏捷' },
  { value: 'strength', label: '力量' },
  { value: 'finesse', label: '灵巧' },
  { value: 'instinct', label: '本能' },
  { value: 'presence', label: '风度' },
  { value: 'knowledge', label: '知识' },
]

export const ROLL_TRAIT_OPTIONS: Array<{ value: 'primary_weapon' | 'secondary_weapon' | 'spellcast' | CharacterAttribute; label: string }> = [
  { value: 'primary_weapon', label: '主手武器' },
  { value: 'secondary_weapon', label: '副手武器' },
  { value: 'spellcast', label: '施法属性' },
  ...TRAIT_OPTIONS,
]

export const RESOURCE_OPTIONS: Array<{ value: ActionResourceKind; label: string }> = [
  { value: 'hope', label: '希望' },
  { value: 'stress', label: '压力' },
  { value: 'hp', label: '生命' },
  { value: 'armor', label: '护甲' },
  { value: 'fear', label: '恐惧 (房间)' },
  { value: 'indicator', label: '指示物' },
]

export const EXPIRY_OPTIONS: Array<{ value: StatusExpiry; label: string }> = [
  { value: 'manual', label: '手动移除' },
  { value: 'on_next_roll', label: '下次掷骰后清除' },
  { value: 'on_hp_cleared', label: '恢复生命后清除' },
  { value: 'end_of_scene', label: '场景结束清除' },
]

export const POLARITY_OPTIONS: Array<{ value: StatusPolarity; label: string }> = [
  { value: 'debuff', label: '负面' },
  { value: 'buff', label: '增益' },
  { value: 'neutral', label: '中性' },
]

export function newId(prefix = 'blk'): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`
}

export function defaultRangeForBlock(
  kind: 'select_targets' | 'move_token_area',
  actionRange?: ActionRange
): ActionRange {
  if (kind === 'select_targets') {
    return actionRange && actionRange !== 'very_far' ? actionRange : 'melee'
  }
  if (!actionRange || actionRange === 'self') return 'close'
  if (actionRange === 'very_far') return 'far'
  return actionRange
}

export function syncActionBlocksRange(
  blocks: ActionBlock[],
  oldRange: ActionRange | undefined,
  newRange: ActionRange | undefined,
  manualBlockIds: ReadonlySet<string>
): ActionBlock[] {
  if (!newRange) return blocks
  return blocks.map(block => {
    if (block.kind === 'select_targets') {
      const canSync =
        !manualBlockIds.has(block.id) &&
        (oldRange === undefined || block.range === oldRange) &&
        newRange !== 'very_far'
      return canSync ? { ...block, range: newRange } : block
    }
    if (block.kind === 'move_token' && block.target === 'area') {
      const canSync =
        !manualBlockIds.has(block.id) &&
        (oldRange === undefined || block.range === oldRange) &&
        newRange !== 'self' &&
        newRange !== 'very_far'
      return canSync ? { ...block, range: newRange } : block
    }
    if (block.kind === 'if_else') {
      return {
        ...block,
        thenBlocks: syncActionBlocksRange(block.thenBlocks, oldRange, newRange, manualBlockIds),
        elseBlocks: block.elseBlocks
          ? syncActionBlocksRange(block.elseBlocks, oldRange, newRange, manualBlockIds)
          : undefined,
      }
    }
    if (block.kind === 'prompt_choice') {
      return {
        ...block,
        options: block.options.map(option => ({
          ...option,
          blocks: syncActionBlocksRange(option.blocks, oldRange, newRange, manualBlockIds),
        })),
      }
    }
    return block
  })
}

export function actionRangeRadius(range: ActionRange): number {
  switch (range) {
    case 'self': return 0
    case 'melee': return MAP_RANGES[0].radius
    case 'very_close': return MAP_RANGES[1].radius
    case 'close': return MAP_RANGES[2].radius
    case 'far':
    case 'very_far': return MAP_RANGES[3].radius
  }
}

export function matchesMapTokenFaction(
  token: MapToken,
  faction: 'enemy' | 'ally' | 'any'
): boolean {
  if (faction === 'any') return true
  if (faction === 'ally') return token.binding?.kind === 'character'
  return token.binding?.kind !== 'character'
}

export function resolveAreaAroundSelfTokens(
  tokens: Iterable<MapToken>,
  sourceToken: MapToken,
  faction: 'enemy' | 'ally' | 'any',
  range: ActionRange,
  maxCount = 12
): MapToken[] {
  const radius = actionRangeRadius(range)
  const centerDist = (t: MapToken) => Math.hypot(
    t.x + mapTokenSize(t) / 2 - sourceToken.x - mapTokenSize(sourceToken) / 2,
    t.y + mapTokenSize(t) / 2 - sourceToken.y - mapTokenSize(sourceToken) / 2
  )
  return [...tokens]
    .filter(token =>
      token.id !== sourceToken.id &&
      matchesMapTokenFaction(token, faction) &&
      tokenTouchesRange(sourceToken, radius, token)
    )
    .sort((a, b) => centerDist(a) - centerDist(b) || a.id.localeCompare(b.id))
    .slice(0, maxCount)
}

export function resolveAreaAroundTargetTokens(
  tokens: Iterable<MapToken>,
  primaryToken: MapToken,
  faction: 'enemy' | 'ally' | 'any',
  aoeRadius: ActionRange = 'very_close',
  maxCount = 12
): MapToken[] {
  const radius = actionRangeRadius(aoeRadius)
  const splash = [...tokens].filter(token =>
    token.id !== primaryToken.id &&
    tokenTouchesRange(primaryToken, radius, token) &&
    matchesMapTokenFaction(token, faction)
  )
  return [primaryToken, ...splash].slice(0, maxCount)
}

export function createDefaultBlock(kind: ActionBlock['kind'], actionRange?: ActionRange): ActionBlock {
  const id = newId(kind.slice(0, 4))
  switch (kind) {
    case 'pay_resource':
      return { kind: 'pay_resource', id, actor: 'self', resource: 'hope', amount: 1, onInsufficient: 'abort' }
    case 'select_targets':
      return { kind: 'select_targets', id, mode: 'single', faction: 'enemy', range: defaultRangeForBlock('select_targets', actionRange), maxCount: 1 }
    case 'roll_action_check':
      return { kind: 'roll_action_check', id, trait: 'primary_weapon', advantage: 'auto', difficulty: 'target_defense' }
    case 'request_reaction_roll':
      return { kind: 'request_reaction_roll', id, trait: 'agility', difficulty: 'last_roll_total' }
    case 'deal_damage':
      return { kind: 'deal_damage', id, formula: '1d8', useWeapon: null, scaleByProficiency: false, damageType: 'physical', bypassArmor: false, halfDamage: false, mode: 'normal_threshold' }
    case 'modify_resource':
      return { kind: 'modify_resource', id, target: 'self', resource: 'hp', mode: 'heal', amount: 1 }
    case 'apply_status': {
      const preset = BUILTIN_STATUS_PRESETS[0]
      return { kind: 'apply_status', id, target: 'targets', statusId: preset.statusId, label: preset.label, polarity: preset.polarity, stacks: 1, visibility: 'public', expiresOn: 'manual', effects: preset.effects.map(e => ({ ...e })) }
    }
    case 'remove_status':
      return { kind: 'remove_status', id, target: 'targets', statusId: 'vulnerable' }
    case 'if_else':
      return { kind: 'if_else', id, condition: { kind: 'last_roll', outcome: 'hit' }, thenBlocks: [], elseBlocks: [] }
    case 'prompt_choice':
      return {
        kind: 'prompt_choice',
        id,
        title: '选择行动效果',
        options: [
          { id: newId('opt'), label: '选项一', blocks: [] },
          { id: newId('opt'), label: '选项二', blocks: [] },
        ],
      }
    case 'move_token':
      return { kind: 'move_token', id, target: 'targets', direction: 'knockback', cells: 2 }
    case 'adjust_clock':
      return { kind: 'adjust_clock', id, clockName: '倒计时', mode: 'tick', delta: 1, max: 4 }
    case 'broadcast_log':
      return { kind: 'broadcast_log', id, text: '触发了领域卡效果。' }
  }
}

export function cloneBlockDeep(block: ActionBlock): ActionBlock {
  const copy = structuredClone(block)
  const reid = (b: ActionBlock): ActionBlock => {
    b.id = newId(b.kind.slice(0, 4))
    if (b.kind === 'if_else') {
      b.thenBlocks = b.thenBlocks.map(reid)
      if (b.elseBlocks) b.elseBlocks = b.elseBlocks.map(reid)
    } else if (b.kind === 'prompt_choice') {
      b.options = b.options.map(opt => ({ ...opt, id: newId('opt'), blocks: opt.blocks.map(reid) }))
    }
    return b
  }
  return reid(copy)
}

export type BlockContainerTarget =
  | { kind: 'root' }
  | { kind: 'if_then'; blockId: string }
  | { kind: 'if_else'; blockId: string }
  | { kind: 'choice_option'; blockId: string; optionId: string }

export type DragBlockSource =
  | { kind: 'existing'; blockId: string }
  | { kind: 'palette'; blockKind: ActionBlock['kind'] }

export const ROOT_CONTAINER_TARGET: BlockContainerTarget = { kind: 'root' }

export function containerTargetKey(target: BlockContainerTarget): string {
  switch (target.kind) {
    case 'root':
      return 'root'
    case 'if_then':
      return `if_then:${target.blockId}`
    case 'if_else':
      return `if_else:${target.blockId}`
    case 'choice_option':
      return `choice_option:${target.blockId}:${target.optionId}`
  }
}

export function sameContainerTarget(a: BlockContainerTarget, b: BlockContainerTarget): boolean {
  return containerTargetKey(a) === containerTargetKey(b)
}

export function blockNestingHeight(block: ActionBlock): number {
  if (block.kind === 'if_else') {
    const childMax = Math.max(
      0,
      ...block.thenBlocks.map(blockNestingHeight),
      ...(block.elseBlocks ?? []).map(blockNestingHeight)
    )
    return 1 + childMax
  }
  if (block.kind === 'prompt_choice') {
    const childMax = Math.max(
      0,
      ...block.options.flatMap(opt => opt.blocks.map(blockNestingHeight))
    )
    return 1 + childMax
  }
  return 0
}

export function blockKindNestingHeight(kind: ActionBlock['kind']): number {
  return kind === 'if_else' || kind === 'prompt_choice' ? 1 : 0
}

export interface FoundBlockLocation {
  block: ActionBlock
  container: BlockContainerTarget
  index: number
  depth: number
}

export function findBlockInTree(
  blocks: ActionBlock[],
  blockId: string,
  container: BlockContainerTarget = ROOT_CONTAINER_TARGET,
  depth = 0
): FoundBlockLocation | null {
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i]
    if (block.id === blockId) {
      return { block, container, index: i, depth }
    }
    if (block.kind === 'if_else') {
      const inThen = findBlockInTree(block.thenBlocks, blockId, { kind: 'if_then', blockId: block.id }, depth + 1)
      if (inThen) return inThen
      if (block.elseBlocks) {
        const inElse = findBlockInTree(block.elseBlocks, blockId, { kind: 'if_else', blockId: block.id }, depth + 1)
        if (inElse) return inElse
      }
    } else if (block.kind === 'prompt_choice') {
      for (const opt of block.options) {
        const inOpt = findBlockInTree(
          opt.blocks,
          blockId,
          { kind: 'choice_option', blockId: block.id, optionId: opt.id },
          depth + 1
        )
        if (inOpt) return inOpt
      }
    }
  }
  return null
}

export function findContainerDepth(
  blocks: ActionBlock[],
  target: BlockContainerTarget,
  depth = 0
): number | null {
  if (target.kind === 'root') return 0
  for (const block of blocks) {
    if (block.kind === 'if_else') {
      if ((target.kind === 'if_then' || target.kind === 'if_else') && block.id === target.blockId) {
        return depth + 1
      }
      const inThen = findContainerDepth(block.thenBlocks, target, depth + 1)
      if (inThen !== null) return inThen
      if (block.elseBlocks) {
        const inElse = findContainerDepth(block.elseBlocks, target, depth + 1)
        if (inElse !== null) return inElse
      }
    } else if (block.kind === 'prompt_choice') {
      if (
        target.kind === 'choice_option' &&
        block.id === target.blockId &&
        block.options.some(opt => opt.id === target.optionId)
      ) {
        return depth + 1
      }
      for (const opt of block.options) {
        const inOpt = findContainerDepth(opt.blocks, target, depth + 1)
        if (inOpt !== null) return inOpt
      }
    }
  }
  return null
}

function subtreeContainsBlockId(block: ActionBlock, targetBlockId: string): boolean {
  if (block.id === targetBlockId) return true
  if (block.kind === 'if_else') {
    return (
      block.thenBlocks.some(b => subtreeContainsBlockId(b, targetBlockId)) ||
      (block.elseBlocks ?? []).some(b => subtreeContainsBlockId(b, targetBlockId))
    )
  }
  if (block.kind === 'prompt_choice') {
    return block.options.some(opt => opt.blocks.some(b => subtreeContainsBlockId(b, targetBlockId)))
  }
  return false
}

export function isBlockDescendantOrSelf(
  blocks: ActionBlock[],
  ancestorId: string,
  target: BlockContainerTarget
): boolean {
  if (target.kind === 'root') return false
  if (target.blockId === ancestorId) return true
  const found = findBlockInTree(blocks, ancestorId)
  if (!found) return false
  return subtreeContainsBlockId(found.block, target.blockId)
}

export type DropValidationResult =
  | { ok: true; targetDepth: number }
  | { ok: false; reason: 'missing_target' | 'self_or_descendant' | 'max_depth'; message: string }

export function canDropBlock(
  blocks: ActionBlock[],
  source: DragBlockSource,
  target: BlockContainerTarget
): DropValidationResult {
  const targetDepth = findContainerDepth(blocks, target)
  if (targetDepth === null) {
    return { ok: false, reason: 'missing_target', message: '目标分支不存在' }
  }
  if (source.kind === 'existing') {
    const found = findBlockInTree(blocks, source.blockId)
    if (!found) {
      return { ok: false, reason: 'missing_target', message: '未找到被拖动积木' }
    }
    if (isBlockDescendantOrSelf(blocks, source.blockId, target)) {
      return { ok: false, reason: 'self_or_descendant', message: '不能将积木拖入自身或子分支内' }
    }
    if (targetDepth + blockNestingHeight(found.block) > MAX_DEPTH) {
      return { ok: false, reason: 'max_depth', message: `此处已是第 ${MAX_DEPTH} 层，无法再放入分支积木（可放普通积木）` }
    }
    return { ok: true, targetDepth }
  }
  if (targetDepth + blockKindNestingHeight(source.blockKind) > MAX_DEPTH) {
    return { ok: false, reason: 'max_depth', message: `此处已是第 ${MAX_DEPTH} 层，无法再放入分支积木（可放普通积木）` }
  }
  return { ok: true, targetDepth }
}

function removeBlockRecursive(blocks: ActionBlock[], blockId: string): ActionBlock[] {
  const result: ActionBlock[] = []
  for (const block of blocks) {
    if (block.id === blockId) continue
    if (block.kind === 'if_else') {
      result.push({
        ...block,
        thenBlocks: removeBlockRecursive(block.thenBlocks, blockId),
        elseBlocks: block.elseBlocks ? removeBlockRecursive(block.elseBlocks, blockId) : undefined,
      })
    } else if (block.kind === 'prompt_choice') {
      result.push({
        ...block,
        options: block.options.map(opt => ({
          ...opt,
          blocks: removeBlockRecursive(opt.blocks, blockId),
        })),
      })
    } else {
      result.push(block)
    }
  }
  return result
}

function insertIntoList(list: ActionBlock[], index: number, block: ActionBlock): ActionBlock[] {
  const clamped = Math.max(0, Math.min(list.length, index))
  const next = [...list]
  next.splice(clamped, 0, block)
  return next
}

function insertBlockRecursive(
  blocks: ActionBlock[],
  target: BlockContainerTarget,
  insertIndex: number,
  newBlock: ActionBlock
): ActionBlock[] {
  if (target.kind === 'root') {
    return insertIntoList(blocks, insertIndex, newBlock)
  }
  return blocks.map(block => {
    if (block.kind === 'if_else') {
      if (block.id === target.blockId) {
        if (target.kind === 'if_then') {
          return { ...block, thenBlocks: insertIntoList(block.thenBlocks, insertIndex, newBlock) }
        }
        if (target.kind === 'if_else') {
          return { ...block, elseBlocks: insertIntoList(block.elseBlocks ?? [], insertIndex, newBlock) }
        }
      }
      return {
        ...block,
        thenBlocks: insertBlockRecursive(block.thenBlocks, target, insertIndex, newBlock),
        elseBlocks: block.elseBlocks
          ? insertBlockRecursive(block.elseBlocks, target, insertIndex, newBlock)
          : undefined,
      }
    }
    if (block.kind === 'prompt_choice') {
      return {
        ...block,
        options: block.options.map(opt => {
          if (target.kind === 'choice_option' && block.id === target.blockId && opt.id === target.optionId) {
            return { ...opt, blocks: insertIntoList(opt.blocks, insertIndex, newBlock) }
          }
          return {
            ...opt,
            blocks: insertBlockRecursive(opt.blocks, target, insertIndex, newBlock),
          }
        }),
      }
    }
    return block
  })
}

export function moveBlockInTree(
  blocks: ActionBlock[],
  blockId: string,
  target: BlockContainerTarget,
  insertIndex: number
): ActionBlock[] {
  const check = canDropBlock(blocks, { kind: 'existing', blockId }, target)
  if (!check.ok) return blocks
  const found = findBlockInTree(blocks, blockId)
  if (!found) return blocks

  let adjustedIndex = insertIndex
  if (sameContainerTarget(found.container, target)) {
    if (insertIndex === found.index || insertIndex === found.index + 1) return blocks
    if (found.index < insertIndex) adjustedIndex = insertIndex - 1
  }

  const withoutSource = removeBlockRecursive(blocks, blockId)
  return insertBlockRecursive(withoutSource, target, adjustedIndex, found.block)
}

export function insertBlockInTree(
  blocks: ActionBlock[],
  newBlock: ActionBlock,
  target: BlockContainerTarget,
  insertIndex: number
): ActionBlock[] {
  const targetDepth = findContainerDepth(blocks, target)
  if (targetDepth === null) return blocks
  if (targetDepth + blockNestingHeight(newBlock) > MAX_DEPTH) return blocks
  return insertBlockRecursive(blocks, target, insertIndex, newBlock)
}

export function createBlankAction(equipped = false): ActionScript {
  return {
    schemaVersion: 1,
    id: newId('act'),
    name: '新行动',
    scope: 'character',
    equipped,
    range: 'melee',
    trigger: { kind: 'on_manual_cast' },
    body: [],
  }
}

export function instantiatePreset(preset: ActionScript, equipped = false): ActionScript {
  const copy = structuredClone(preset)
  copy.id = newId('act')
  copy.equipped = equipped
  copy.body = copy.body.map(cloneBlockDeep)
  return copy
}

export function defaultCondition(kind: ActionCondition['kind']): ActionCondition {
  switch (kind) {
    case 'last_roll': return { kind: 'last_roll', outcome: 'hit' }
    case 'has_status': return { kind: 'has_status', target: 'target', statusId: 'vulnerable', negated: false }
    case 'hp_check': return { kind: 'hp_check', target: 'self', op: 'gte_half' }
    case 'resource_check': return { kind: 'resource_check', target: 'self', resource: 'hope', op: 'gte', value: 1 }
  }
}

export function actionCostBadge(action: ActionScript): string | null {
  const pay = action.body.find((b): b is Extract<ActionBlock, { kind: 'pay_resource' }> => b.kind === 'pay_resource')
  if (!pay) return null
  const label = pay.resource === 'indicator'
    ? (pay.indicatorName ?? '指示物')
    : RESOURCE_OPTIONS.find(r => r.value === pay.resource)?.label.split(' ')[0] ?? pay.resource
  return `${pay.amount} ${label}`
}

export function actionPrimaryRange(action: ActionScript): ActionRange | undefined {
  if (action.range) return action.range
  const sel = action.body.find((b): b is Extract<ActionBlock, { kind: 'select_targets' }> => b.kind === 'select_targets')
  return sel?.range
}

export const DRY_RUN_GRID_SIZE = 7
export const MAX_SIM_FACTION_COUNT = 6

export interface SimToken extends MapToken {
  role: 'caster' | 'enemy' | 'ally'
  shortLabel: string
}

export function simTokenActorKey(token: SimToken): string {
  if (token.binding?.kind === 'character') return `pc:${token.binding.characterName}`
  if (token.binding?.kind === 'enemy') return `enemy:${token.binding.enemyId}`
  return `enemy:${token.id}`
}

export function findNearestEmptySimCell(
  tokens: SimToken[],
  role: 'enemy' | 'ally'
): { x: number; y: number } | null {
  const occupied = new Set(tokens.map(t => `${t.x},${t.y}`))
  const caster = tokens.find(t => t.role === 'caster')
  const anchorX = caster?.x ?? 3
  const anchorY = caster?.y ?? 3
  const candidates: Array<{ x: number; y: number; dist: number; sideBias: number }> = []
  for (let y = 0; y < DRY_RUN_GRID_SIZE; y++) {
    for (let x = 0; x < DRY_RUN_GRID_SIZE; x++) {
      if (occupied.has(`${x},${y}`)) continue
      const dist = Math.hypot(x - anchorX, y - anchorY)
      const sideBias = role === 'enemy' ? (x >= anchorX ? 0 : 1) : (x <= anchorX ? 0 : 1)
      candidates.push({ x, y, dist, sideBias })
    }
  }
  if (candidates.length === 0) return null
  candidates.sort((a, b) => a.dist - b.dist || a.sideBias - b.sideBias || a.y - b.y || a.x - b.x)
  return { x: candidates[0].x, y: candidates[0].y }
}

export function createNextSimToken(tokens: SimToken[], role: 'enemy' | 'ally'): SimToken | null {
  const existingRoleCount = tokens.filter(t => t.role === role).length
  if (existingRoleCount >= MAX_SIM_FACTION_COUNT) return null
  const cell = findNearestEmptySimCell(tokens, role)
  if (!cell) return null

  const usedIds = new Set(tokens.map(t => t.id))
  let num = role === 'enemy' ? 1 : 2
  if (role === 'ally' && !usedIds.has('sim-ally-1') && existingRoleCount === 0) {
    num = 1
  }
  while (usedIds.has(role === 'enemy' ? `sim-enemy-${num}` : `sim-ally-${num}`)) {
    num++
  }

  if (role === 'enemy') {
    const id = `sim-enemy-${num}`
    const name = `木桩敌${num}`
    return {
      id,
      role: 'enemy',
      shortLabel: `敌${num}`,
      image: 'golem',
      name,
      labelColor: '#E6332A',
      x: cell.x,
      y: cell.y,
      binding: { kind: 'enemy', enemyId: id, enemyName: name },
      enemyStatus: { hpMarked: 0, hpMax: 6, stressMarked: 0, stressMax: 4 },
    }
  }

  const id = `sim-ally-${num}`
  const name = num === 1 ? '木桩友方' : `木桩友${num}`
  return {
    id,
    role: 'ally',
    shortLabel: num === 1 ? '友' : `友${num}`,
    image: 'seraph',
    name,
    labelColor: '#15803D',
    x: cell.x,
    y: cell.y,
    binding: { kind: 'character', characterName: name },
  }
}

export function createInitialSimTokens(characterName: string): SimToken[] {
  const casterGlyph = [...characterName.trim()][0] || '我'
  return [
    {
      id: 'sim-caster',
      role: 'caster',
      shortLabel: casterGlyph,
      image: 'warrior',
      name: characterName,
      labelColor: '#004BD6',
      x: 3,
      y: 3,
      binding: { kind: 'character', characterName },
    },
    {
      id: 'sim-enemy-1',
      role: 'enemy',
      shortLabel: '敌1',
      image: 'golem',
      name: '木桩敌1',
      labelColor: '#E6332A',
      x: 4,
      y: 3,
      binding: { kind: 'enemy', enemyId: 'sim-enemy-1', enemyName: '木桩敌1' },
      enemyStatus: { hpMarked: 0, hpMax: 6, stressMarked: 0, stressMax: 4 },
    },
    {
      id: 'sim-enemy-2',
      role: 'enemy',
      shortLabel: '敌2',
      image: 'golem',
      name: '木桩敌2',
      labelColor: '#E6332A',
      x: 5,
      y: 2,
      binding: { kind: 'enemy', enemyId: 'sim-enemy-2', enemyName: '木桩敌2' },
      enemyStatus: { hpMarked: 0, hpMax: 6, stressMarked: 0, stressMax: 4 },
    },
    {
      id: 'sim-ally-1',
      role: 'ally',
      shortLabel: '友',
      image: 'seraph',
      name: '木桩友方',
      labelColor: '#15803D',
      x: 2,
      y: 4,
      binding: { kind: 'character', characterName: '木桩友方' },
    },
  ]
}

const SIM_RANGE_COLORS: Record<ActionRange, string> = {
  self: '#004BD6',
  melee: '#DC2626',
  very_close: '#EA580C',
  close: '#CA8A04',
  far: '#16A34A',
  very_far: '#16A34A',
}

export interface DryRunMapPreview {
  selectedTokenIds: Set<string>
  castRing: { cx: number; cy: number; radius: number; color: string } | null
  aoeRing: { cx: number; cy: number; radius: number; color: string } | null
  resolvedTargets: SimToken[]
}

export interface DryRunPreviewConfig {
  range?: ActionRange
  selectBlock: Pick<Extract<ActionBlock, { kind: 'select_targets' }>, 'mode' | 'faction' | 'range' | 'aoeRadius' | 'maxCount'> | null
  moveAreaBlock: Pick<Extract<ActionBlock, { kind: 'move_token'; target: 'area' }>, 'range' | 'faction'> | null
}

function findPreviewSelectBlock(blocks: ActionBlock[]): Extract<ActionBlock, { kind: 'select_targets' }> | null {
  return blocks.find((block): block is Extract<ActionBlock, { kind: 'select_targets' }> => block.kind === 'select_targets') ?? null
}

function findPreviewAreaMoveBlock(blocks: ActionBlock[]): Extract<ActionBlock, { kind: 'move_token'; target: 'area' }> | null {
  return blocks.find((block): block is Extract<ActionBlock, { kind: 'move_token'; target: 'area' }> => block.kind === 'move_token' && block.target === 'area') ?? null
}

export function extractDryRunPreviewConfig(action: ActionScript | null): DryRunPreviewConfig | null {
  if (!action) return null
  const selectBlock = findPreviewSelectBlock(action.body)
  const moveAreaBlock = selectBlock ? null : findPreviewAreaMoveBlock(action.body)
  return {
    range: action.range,
    selectBlock: selectBlock
      ? {
          mode: selectBlock.mode,
          faction: selectBlock.faction,
          range: selectBlock.range,
          aoeRadius: selectBlock.aoeRadius,
          maxCount: selectBlock.maxCount,
        }
      : null,
    moveAreaBlock: moveAreaBlock
      ? {
          range: moveAreaBlock.range,
          faction: moveAreaBlock.faction,
        }
      : null,
  }
}

export function dryRunPreviewConfigKey(action: ActionScript | null): string {
  const cfg = extractDryRunPreviewConfig(action)
  return cfg ? JSON.stringify(cfg) : ''
}

export function parseDryRunPreviewConfigKey(key: string): DryRunPreviewConfig | null {
  return key ? (JSON.parse(key) as DryRunPreviewConfig) : null
}

function matchesSimFaction(token: SimToken, faction: 'enemy' | 'ally' | 'any' | 'all'): boolean {
  if (faction === 'any' || faction === 'all') return true
  if (faction === 'enemy') return token.role === 'enemy'
  return token.role === 'ally' || token.role === 'caster'
}

export function computeDryRunPreview(
  actionOrConfig: ActionScript | DryRunPreviewConfig | null,
  tokens: SimToken[],
  primaryTargetId: string,
  resolveMaxCount: (value: DynamicInt) => number = value => typeof value === 'number' ? value : 12,
): DryRunMapPreview {
  const caster = tokens.find(t => t.role === 'caster')
  const primary = tokens.find(t => t.id === primaryTargetId) ?? tokens.find(t => t.role === 'enemy') ?? tokens[0]
  if (!actionOrConfig || !caster) {
    return {
      selectedTokenIds: new Set(primary ? [primary.id] : []),
      castRing: null,
      aoeRing: null,
      resolvedTargets: primary ? [primary] : [],
    }
  }

  const config: DryRunPreviewConfig = 'body' in actionOrConfig
    ? extractDryRunPreviewConfig(actionOrConfig)!
    : actionOrConfig

  const selectBlock = config.selectBlock
  if (!selectBlock) {
    const moveArea = config.moveAreaBlock
    if (moveArea) {
      const radius = actionRangeRadius(moveArea.range)
      const inRange = tokens.filter(t => t.id !== caster.id && tokenTouchesRange(caster, radius, t) && matchesSimFaction(t, moveArea.faction ?? 'all'))
      return {
        selectedTokenIds: new Set(inRange.map(t => t.id)),
        castRing: { cx: caster.x + 0.5, cy: caster.y + 0.5, radius, color: SIM_RANGE_COLORS[moveArea.range] },
        aoeRing: null,
        resolvedTargets: inRange,
      }
    }
    const fallbackRange = config.range
    return {
      selectedTokenIds: new Set(primary ? [primary.id] : []),
      castRing: fallbackRange && fallbackRange !== 'self'
        ? { cx: caster.x + 0.5, cy: caster.y + 0.5, radius: actionRangeRadius(fallbackRange), color: SIM_RANGE_COLORS[fallbackRange] }
        : null,
      aoeRing: null,
      resolvedTargets: primary ? [primary] : [],
    }
  }

  const castRadius = actionRangeRadius(selectBlock.range)
  const castRing = selectBlock.mode === 'self' || selectBlock.range === 'self'
    ? null
    : { cx: caster.x + 0.5, cy: caster.y + 0.5, radius: castRadius, color: SIM_RANGE_COLORS[selectBlock.range] }

  if (selectBlock.mode === 'self') {
    return {
      selectedTokenIds: new Set([caster.id]),
      castRing: null,
      aoeRing: null,
      resolvedTargets: [caster],
    }
  }

  if (selectBlock.mode === 'single') {
    const picked = selectBlock.faction === 'ally'
      ? (primary?.role === 'ally' ? primary : tokens.find(t => t.role === 'ally') ?? primary)
      : primary
    return {
      selectedTokenIds: new Set(picked ? [picked.id] : []),
      castRing,
      aoeRing: null,
      resolvedTargets: picked ? [picked] : [],
    }
  }

  if (selectBlock.mode === 'multi') {
    const maxCount = selectBlock.maxCount ?? 3
    const candidates = tokens.filter(t => t.id !== caster.id && matchesSimFaction(t, selectBlock.faction) && tokenTouchesRange(caster, castRadius, t))
    const ordered = primary && candidates.some(t => t.id === primary.id)
      ? [primary, ...candidates.filter(t => t.id !== primary.id)]
      : candidates
    const resolved = ordered.slice(0, resolveMaxCount(maxCount))
    return {
      selectedTokenIds: new Set(resolved.map(t => t.id)),
      castRing,
      aoeRing: null,
      resolvedTargets: resolved,
    }
  }

  if (selectBlock.mode === 'area_around_self') {
    const resolved = tokens
      .filter(t => t.id !== caster.id && matchesSimFaction(t, selectBlock.faction) && tokenTouchesRange(caster, castRadius, t))
      .slice(0, resolveMaxCount(selectBlock.maxCount ?? 12))
    return {
      selectedTokenIds: new Set(resolved.map(t => t.id)),
      castRing,
      aoeRing: null,
      resolvedTargets: resolved,
    }
  }

  const aoeRange = selectBlock.aoeRadius ?? 'very_close'
  const centerTarget = selectBlock.faction === 'ally'
    ? (primary?.role === 'ally' ? primary : tokens.find(t => t.role === 'ally') ?? primary)
    : primary
  if (!centerTarget) {
    return { selectedTokenIds: new Set(), castRing, aoeRing: null, resolvedTargets: [] }
  }
  const resolved = resolveAreaAroundTargetTokens(
    tokens,
    centerTarget,
    selectBlock.faction,
    aoeRange,
    resolveMaxCount(selectBlock.maxCount ?? 12)
  ) as SimToken[]
  return {
    selectedTokenIds: new Set(resolved.map(t => t.id)),
    castRing,
    aoeRing: {
      cx: centerTarget.x + 0.5,
      cy: centerTarget.y + 0.5,
      radius: actionRangeRadius(aoeRange),
      color: '#E6332A',
    },
    resolvedTargets: resolved,
  }
}
