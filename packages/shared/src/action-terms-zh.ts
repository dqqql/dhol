export const ACTION_TRAIT_ZH = {
  primary_weapon: '主手武器',
  secondary_weapon: '副手武器',
  spellcast: '施法属性',
  agility: '敏捷',
  strength: '力量',
  finesse: '灵巧',
  instinct: '本能',
  presence: '风度',
  knowledge: '知识',
} as const satisfies Record<string, string>

export const ACTION_DIFFICULTY_ZH = {
  target_defense: '目标难度',
  last_roll_total: '上次检定总值',
} as const satisfies Record<string, string>

export const ACTION_ADVANTAGE_ZH = {
  auto: '自动(按状态)',
  normal: '常规',
  advantage: '优势',
  disadvantage: '劣势',
} as const satisfies Record<string, string>

export const ACTION_OUTCOME_ZH = {
  hit: '命中',
  miss: '未命中',
  critical: '关键成功',
  hope: '希望结果',
  fear: '恐惧结果',
  reaction_fail: '反应检定失败',
  reaction_success: '反应检定成功',
} as const satisfies Record<string, string>

export const ACTION_RESOURCE_ZH = {
  hope: '希望',
  fear: '恐惧',
  meta_currency: '核心点数',
  stress: '压力',
  armor: '护甲',
  hp: '生命',
  indicator: '指示物',
} as const satisfies Record<string, string>

export const ACTION_DAMAGE_TYPE_ZH = {
  physical: '物理',
  magic: '魔法',
} as const satisfies Record<string, string>

export const ACTION_RANGE_ZH = {
  self: '自身',
  melee: '近战',
  very_close: '邻近',
  close: '近距离',
  far: '远距离',
  very_far: '极远',
} as const satisfies Record<string, string>

export const ACTION_DYNAMIC_STAT_ZH = {
  agility: '敏捷值', strength: '力量值', finesse: '灵巧值', instinct: '本能值',
  presence: '风度值', knowledge: '知识值', proficiency: '熟练度', spellcast: '施法属性值',
} as const satisfies Record<string, string>

export const ACTION_MOVE_DISTANCE_ZH = {
  cells: '按格数', to_range: '至射程', pass_through: '穿过其他棋子', stop: '遇阻停止',
} as const satisfies Record<string, string>

export const ACTION_STATUS_ZH = {
  vulnerable: '脆弱',
  restrained: '束缚',
  hidden: '隐匿',
} as const satisfies Record<string, string>

export const ACTION_POLARITY_ZH = {
  buff: '增益',
  debuff: '负面',
  neutral: '中性',
} as const satisfies Record<string, string>

export const ACTION_EXPIRY_ZH = {
  manual: '手动清除',
  on_next_roll: '下次检定后',
  on_hp_cleared: '清除生命时解除',
  end_of_scene: '场景结束',
} as const satisfies Record<string, string>

export const ACTION_MODE_ZH = {
  knockback: '击退',
  pull: '拉近',
  heal: '恢复',
  mark: '标记',
  add: '增加',
  subtract: '减少',
  create: '创建',
  tick: '推进',
  reset: '重置',
  delete: '删除',
  all: '所有',
  ally: '盟友',
  enemy: '敌人',
  pass_through: '穿过',
  stop: '停止',
  area_around_target: '目标及其周围',
} as const satisfies Record<string, string>

export const ACTION_BLOCK_ZH = {
  pay_resource: '消耗资源',
  select_targets: '选择目标',
  roll_action_check: '动作检定',
  request_reaction_roll: '发起反应检定',
  deal_damage: '造成伤害',
  modify_resource: '调整资源',
  apply_status: '施加状态',
  remove_status: '移除状态',
  if_else: '条件分支',
  prompt_choice: '分支选择',
  move_token: '移动棋子',
  adjust_clock: '调整倒计时',
  broadcast_log: '播报叙事卡',
} as const satisfies Record<string, string>

export function termZh(table: Record<string, string>, key: string, fallback = key): string {
  return Object.prototype.hasOwnProperty.call(table, key) ? table[key] : fallback
}
