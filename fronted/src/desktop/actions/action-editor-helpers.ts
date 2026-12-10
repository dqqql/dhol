import {
  BUILTIN_STATUS_PRESETS,
  type ActionBlock,
  type ActionCondition,
  type ActionRange,
  type ActionResourceKind,
  type ActionScript,
  type CharacterAttribute,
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
  { kind: 'move_token', label: '移动/击退 Token', category: 'slate', categoryLabel: '目标与世界' },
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
    (faction === 'any' || (faction === 'enemy' ? token.binding?.kind === 'enemy' : token.binding?.kind === 'character'))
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

export interface SimToken extends MapToken {
  role: 'caster' | 'enemy' | 'ally'
  shortLabel: string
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

function findPreviewSelectBlock(blocks: ActionBlock[]): Extract<ActionBlock, { kind: 'select_targets' }> | null {
  for (const block of blocks) {
    if (block.kind === 'select_targets') return block
    if (block.kind === 'if_else') {
      const nested = findPreviewSelectBlock(block.thenBlocks) ?? (block.elseBlocks ? findPreviewSelectBlock(block.elseBlocks) : null)
      if (nested) return nested
    } else if (block.kind === 'prompt_choice') {
      for (const opt of block.options) {
        const nested = findPreviewSelectBlock(opt.blocks)
        if (nested) return nested
      }
    }
  }
  return null
}

function findPreviewAreaMoveBlock(blocks: ActionBlock[]): Extract<ActionBlock, { kind: 'move_token'; target: 'area' }> | null {
  for (const block of blocks) {
    if (block.kind === 'move_token' && block.target === 'area') return block
    if (block.kind === 'if_else') {
      const nested = findPreviewAreaMoveBlock(block.thenBlocks) ?? (block.elseBlocks ? findPreviewAreaMoveBlock(block.elseBlocks) : null)
      if (nested) return nested
    } else if (block.kind === 'prompt_choice') {
      for (const opt of block.options) {
        const nested = findPreviewAreaMoveBlock(opt.blocks)
        if (nested) return nested
      }
    }
  }
  return null
}

function matchesSimFaction(token: SimToken, faction: 'enemy' | 'ally' | 'any' | 'all'): boolean {
  if (faction === 'any' || faction === 'all') return true
  if (faction === 'enemy') return token.role === 'enemy'
  return token.role === 'ally' || token.role === 'caster'
}

export function computeDryRunPreview(
  action: ActionScript | null,
  tokens: SimToken[],
  primaryTargetId: string
): DryRunMapPreview {
  const caster = tokens.find(t => t.role === 'caster')
  const primary = tokens.find(t => t.id === primaryTargetId) ?? tokens.find(t => t.role === 'enemy') ?? tokens[0]
  if (!action || !caster) {
    return {
      selectedTokenIds: new Set(primary ? [primary.id] : []),
      castRing: null,
      aoeRing: null,
      resolvedTargets: primary ? [primary] : [],
    }
  }

  const selectBlock = findPreviewSelectBlock(action.body)
  if (!selectBlock) {
    const moveArea = findPreviewAreaMoveBlock(action.body)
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
    const fallbackRange = action.range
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
    const resolved = ordered.slice(0, maxCount)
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
      .slice(0, selectBlock.maxCount ?? 12)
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
    selectBlock.maxCount ?? 12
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
