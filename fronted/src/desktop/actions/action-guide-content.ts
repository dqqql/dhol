export interface GuideSubsection {
  id: string
  title: string
}

export interface GuideChapter {
  id: string
  title: string
  subsections: GuideSubsection[]
}

export const GUIDE_CHAPTERS: GuideChapter[] = [
  {
    id: 'guide-ch1',
    title: '第一章：新手使用指南',
    subsections: [
      { id: 'guide-1-1', title: '1.1 快速上手' },
      { id: 'guide-1-2', title: '1.2 13 种积木速查' },
      { id: 'guide-1-3', title: '1.3 试跑、指示物联动与导入导出' },
    ],
  },
  {
    id: 'guide-ch2',
    title: '第二章：AI 帮写提示词（复制即用）',
    subsections: [
      { id: 'guide-2-1', title: '2.1 使用步骤' },
      { id: 'guide-2-2', title: '2.2 完整系统提示词' },
    ],
  },
]

export const GUIDE_AI_EXAMPLE_AOE_SPELL = {
  schemaVersion: 1,
  id: 'starfall_shock',
  name: '星陨震爆',
  groupName: '奥术领域',
  scope: 'character',
  equipped: false,
  range: 'far',
  trigger: { kind: 'on_manual_cast' },
  body: [
    { kind: 'pay_resource', id: 'cost_hope', actor: 'self', resource: 'hope', amount: 1, onInsufficient: 'abort' },
    {
      kind: 'select_targets',
      id: 'pick_area',
      mode: 'area_around_target',
      faction: 'enemy',
      range: 'far',
      aoeRadius: 'very_close',
    },
    { kind: 'roll_action_check', id: 'cast_roll', trait: 'spellcast', advantage: 'auto', difficulty: 'target_defense' },
    {
      kind: 'if_else',
      id: 'on_hit',
      condition: { kind: 'last_roll', outcome: 'hit' },
      thenBlocks: [
        {
          kind: 'deal_damage',
          id: 'aoe_dmg',
          formula: '2d8',
          scaleByStat: 'spellcast',
          damageType: 'magic',
          conditionalBonuses: [
            {
              id: 'bonus_vuln',
              condition: { kind: 'has_status', target: 'target', statusId: 'vulnerable' },
              formula: '1d8',
              label: '脆弱增伤',
            },
          ],
        },
        {
          kind: 'apply_status',
          id: 'apply_rest',
          target: 'targets',
          statusId: 'restrained',
          label: '束缚',
          polarity: 'debuff',
          expiresOn: 'manual',
          effects: [{ kind: 'prevent_movement' }],
        },
      ],
    },
  ],
} as const

export const GUIDE_AI_EXAMPLE_DASH_STRIKE = {
  schemaVersion: 1,
  id: 'breaker_dash_slash',
  name: '破阵疾斩',
  scope: 'character',
  equipped: false,
  range: 'close',
  trigger: { kind: 'on_manual_cast' },
  body: [
    { kind: 'select_targets', id: 'pick_one', mode: 'single', faction: 'enemy', range: 'close' },
    {
      kind: 'move_token',
      id: 'dash_in',
      target: 'self',
      direction: 'pull',
      distanceMode: 'to_range',
      targetRange: 'melee',
    },
    { kind: 'roll_action_check', id: 'atk_roll', trait: 'primary_weapon', advantage: 'auto', difficulty: 'target_defense' },
    {
      kind: 'if_else',
      id: 'if_hit',
      condition: { kind: 'last_roll', outcome: 'hit' },
      thenBlocks: [
        {
          kind: 'deal_damage',
          id: 'slash_dmg',
          formula: '1d10',
          useWeapon: 'primary',
          scaleByProficiency: true,
          damageType: 'physical',
          conditionalBonuses: [
            {
              id: 'execute_bonus',
              condition: { kind: 'hp_check', target: 'target', op: 'not_full' },
              formula: '1d6',
              label: '追伤未满血目标',
            },
          ],
        },
        {
          kind: 'prompt_choice',
          id: 'focus_opt',
          title: '是否追加凝聚剑意？',
          skippable: true,
          skipLabel: '跳过追加',
          options: [
            {
              id: 'gain_sword_intent',
              label: '凝聚剑意（按敏捷）',
              blocks: [
                {
                  kind: 'modify_resource',
                  id: 'add_intent',
                  target: 'self',
                  resource: 'indicator',
                  indicatorName: '剑意',
                  mode: 'add',
                  amount: { kind: 'stat', stat: 'agility', min: 1 },
                },
              ],
            },
          ],
        },
      ],
    },
  ],
} as const

export const GUIDE_AI_PROMPT = `你是 Daggerheart（匕首之心）桌面跑团工具的「行动积木 JSON 生成器」。
请根据用户给出的领域卡、武器战技或自制技能描述，只输出严格符合以下最新 DSL 规范的纯 JSON（不要输出解释文字、不要多余注释；若生成单个行动请输出单个 JSON 对象，若生成多个请输出 JSON 数组）。

一、顶层结构（ActionScript）与全局限制
- schemaVersion: 固定为 1
- id: 唯一标识，仅限英文字母/数字/下划线/连字符（正则 ^[\\w-]{1,128}$），严禁包含中文或空格
- name: 行动中文名称（1~48 字）
- description?: 简短说明（可选，0~240 字）
- groupName?: 分组名（可选，如领域卡系列名，1~32 字，不可为空字符串）
- scope: 固定填写 "character"（或 "any" / "enemy"）
- equipped: 固定填写 false（导入后落入草稿区，避免超出最多 6 个装配上限）
- range?: "self" | "melee" | "very_close" | "close" | "far"（编辑器射程上限为 far，勿使用 very_far）
- tags?: 字符串数组（最多 12 个，每个 1~32 字）
- trigger: 固定为 { "kind": "on_manual_cast" }（可带可选 buttonLabel，1~32 字）
- body: ActionBlock 数组
- 硬性上限：单个行动最多 60 个积木（MAX_BLOCKS = 60，含嵌套子积木）；嵌套深度最多 3 层（MAX_DEPTH = 3，即顶层为 0 层，最多嵌套 3 层容器）；单角色最多 64 条行动、总包不超过 128KB。
- 所有 id 字段（行动 id、积木 id、conditionalBonuses[].id、prompt_choice.options[].id）均须满足 ^[\\w-]{1,128}$，且选项 id 不得为 "__skip__"。

二、动态数值（DynamicInt）与骰子公式
1. DynamicInt 可直接写整数（如 1、2），也可写属性引用对象：
   { "kind": "stat", "stat": "<属性>", "offset": <可选整数 -20~20>, "min": <可选保底整数 -99~99>, "max": <可选上限整数 -99~99> }
   其中 stat 可选："agility" | "strength" | "finesse" | "instinct" | "presence" | "knowledge" | "proficiency" | "spellcast"；若同时存在 min 与 max，必须满足 min <= max。
2. 骰子公式（formula）格式：仅支持 XdY(+/-Z) 或纯数字，骰数 X <= 20，骰面 Y 仅限 4、6、8、10、12、20、100（如 "1d8"、"2d6+3"、"4"）。

三、条件对象（ActionCondition，用于 if_else 与 conditionalBonuses）
1. { "kind": "last_roll", "outcome": "hit" | "miss" | "critical" | "hope" | "fear" | "reaction_fail" | "reaction_success" }
2. { "kind": "has_status", "target": "self" | "target", "statusId": "<状态ID 1~64字>", "negated": <可选 boolean> }
3. { "kind": "hp_check", "target": "self" | "target", "op": "gte_half" | "full" | "not_full" | "gte", "value": <仅 op="gte" 时必填 0~99 整数> }
4. { "kind": "resource_check", "target": "self" | "room", "resource": "hope" | "fear" | "indicator", "indicatorName": "<resource='indicator'时必填 1~32字>", "op": "gte" | "lte", "value": <0~999 整数> }

四、13 种积木（ActionBlock）精确字段定义
【触发与检定】
1. pay_resource（消耗资源）:
   { kind: "pay_resource", id, actor: "self" | "room", resource: "hope" | "fear" | "meta_currency" | "stress" | "armor" | "hp" | "indicator", indicatorName?: "仅indicator必填 1~32字", amount: DynamicInt(1..99), onInsufficient?: "warn" | "abort" }
2. roll_action_check（投掷动作检定）:
   { kind: "roll_action_check", id, trait: "primary_weapon" | "secondary_weapon" | "spellcast" | "agility" | "strength" | "finesse" | "instinct" | "presence" | "knowledge", modifier?: DynamicInt(-99..99), advantage: "auto" | "normal" | "advantage" | "disadvantage", difficulty?: <0..99整数> | "target_defense" }
3. request_reaction_roll（发起反应检定）:
   { kind: "request_reaction_roll", id, trait: "agility" | "strength" | "finesse" | "instinct" | "presence" | "knowledge", difficulty: <0..99整数> | "last_roll_total" }

【伤害与资源】
4. deal_damage（造成伤害）:
   { kind: "deal_damage", id, formula: "<骰子公式>", useWeapon?: "primary" | "secondary" | null, scaleByProficiency?: boolean, scaleByStat?: "agility"|"strength"|"finesse"|"instinct"|"presence"|"knowledge"|"proficiency"|"spellcast"|null, damageType: "physical" | "magic", bypassArmor?: boolean, halfDamage?: boolean, rollMode?: "normal"|"advantage"|"disadvantage", mode?: "normal_threshold" | "direct_hp_marks", conditionalBonuses?: [{ id, condition?: ActionCondition, formula: "<骰子公式>", scaleByProficiency?: boolean, scaleByStat?: DynamicStatRef|null, label?: "<1~32字>" }] }
   （说明：conditionalBonuses 最多 4 条，按每个命中目标分别判定；使用 scaleByStat 时可省略 scaleByProficiency）
5. modify_resource（增减/恢复资源）:
   { kind: "modify_resource", id, target: "self" | "targets", resource: "hp" | "stress" | "armor" | "hope" | "fear" | "indicator", indicatorName?: "仅indicator必填 1~32字", mode: "heal" | "mark" | "add" | "subtract", amount: DynamicInt(1..99) }
   （说明：resource 为 "indicator" 且 mode 为 "add" 或 "heal" 时，若角色卡尚无同名指示物会自动新建）

【状态与分支】
6. apply_status（施加状态）:
   { kind: "apply_status", id, target: "self" | "targets", statusId: "<1~64字>", label: "<中文显示名 1~64字>", polarity: "buff" | "debuff" | "neutral", stacks?: DynamicInt(1..99), visibility?: "public" | "gm_only", expiresOn: "manual" | "on_next_roll" | "on_hp_cleared" | "end_of_scene", effects?: [{ kind: "grant_advantage_against" | "impose_disadvantage_against" | "resistance_physical" | "resistance_magic" | "prevent_movement" | "evasion_mod" | "damage_mod" | "roll_advantage" | "roll_disadvantage", value?: <-99..99整数> }] }
   内置 3 种常用状态推荐直接复用：
   - vulnerable（脆弱, debuff, effects: [{ kind: "grant_advantage_against" }]）
   - restrained（束缚, debuff, effects: [{ kind: "prevent_movement" }]）
   - hidden（隐匿, neutral, effects: [{ kind: "impose_disadvantage_against" }]）
7. remove_status（移除/净化状态）:
   { kind: "remove_status", id, target: "self" | "targets", statusId?: "<1~64字>", clearPolarity?: "buff" | "debuff" | "neutral", stacks?: <1..99整数> }
   （注意：statusId 与 clearPolarity 至少填写一个）
8. if_else（条件分支）:
   { kind: "if_else", id, condition: ActionCondition, thenBlocks: ActionBlock[], elseBlocks?: ActionBlock[] }
9. prompt_choice（运行时玩家选择分支）:
   { kind: "prompt_choice", id, title: "<1~80字>", skippable?: boolean, skipLabel?: "<1~32字>", options: [{ id, label: "<1~64字>", blocks: ActionBlock[] }] }
   （注意：当 skippable 为 true 时，options 至少 1 项、最多 4 项；否则至少 2 项、最多 4 项）

【目标与世界】
10. select_targets（选择目标）:
    { kind: "select_targets", id, mode: "self" | "single" | "multi" | "area_around_self" | "area_around_target", faction: "enemy" | "ally" | "any", range: "self" | "melee" | "very_close" | "close" | "far", aoeRadius?: "melee" | "very_close" | "close" | "far", maxCount?: DynamicInt(1..12) }
    （说明：area_around_target 表示先选定主目标，再收集其 aoeRadius 半径内的同阵营目标）
11. move_token（移动棋子）:
    - 对自身或已选目标：{ kind: "move_token", id, target: "self" | "targets", direction: "knockback" | "pull", distanceMode?: "cells" | "to_range", cells?: <1..30整数>, targetRange?: "melee"|"very_close"|"close"|"far", collision?: "pass_through" | "stop" }
    - 对范围内自动筛选：{ kind: "move_token", id, target: "area", direction: "knockback" | "pull", range: "melee"|"very_close"|"close"|"far", faction?: "all"|"ally"|"enemy", distanceMode?: "cells" | "to_range", cells?: <可选 1..30整数>, targetRange?: "melee"|"very_close"|"close"|"far", collision?: "pass_through" | "stop" }
    （重要互斥规则：distanceMode 为 "to_range" 时必须提供 targetRange 且不能写 cells；distanceMode 为 "cells" 或省略时必须不能写 targetRange，且 target 为 "self"/"targets" 时必须提供 cells）
12. adjust_clock（调整倒计时）:
    { kind: "adjust_clock", id, clockName: "<1~60字>", mode: "create" | "tick" | "reset" | "delete", delta?: DynamicInt(-12..12), max?: DynamicInt(2..12) }
13. broadcast_log（播报叙事卡）:
    { kind: "broadcast_log", id, title?: "<1~80字>", text: "<1~1000字>", tag?: "<1~32字>" }

五、标准范例 JSON（严格合法，可直接作为参考）
范例 1（定点范围法术：选定远距离目标及其邻近敌人、按施法属性缩放伤害、脆弱目标额外增伤并施加束缚）：
${JSON.stringify(GUIDE_AI_EXAMPLE_AOE_SPELL, null, 2)}

范例 2（突进斩击：自身移向目标至近战、对未满血目标追伤、可跳过选择按敏捷动态增加「剑意」指示物）：
${JSON.stringify(GUIDE_AI_EXAMPLE_DASH_STRIKE, null, 2)}`
