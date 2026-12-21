export interface GuideSubsection {
  id: string
  title: string
}

export interface GuideChapter {
  id: string
  title: string
  subsections: GuideSubsection[]
}

export interface GuideExampleStep {
  step: string
  detail: string
  highlight?: boolean
}

export interface GuideExampleCard {
  badge: string
  title: string
  summary: string
  setup: string
  steps: GuideExampleStep[]
  pitfall?: {
    title: string
    body: string
  }
}

export interface GuideBlockCategoryCard {
  tone: 'blue' | 'red' | 'yellow' | 'slate'
  title: string
  items: Array<{ name: string; desc: string }>
}

export interface GuideFaqItem {
  q: string
  a: string
}

export const GUIDE_CHAPTERS: GuideChapter[] = [
  {
    id: 'guide-ch1',
    title: '第一章：使用指南',
    subsections: [
      { id: 'guide-1-1', title: '1.1 行动编辑器是什么？' },
      { id: 'guide-1-2', title: '1.2 实战：拼出一张卡' },
      { id: 'guide-1-3', title: '1.3 积木速查' },
      { id: 'guide-1-4', title: '1.4 试跑与QA' },
    ],
  },
  {
    id: 'guide-ch2',
    title: '第二章：AI用 提示词（复制即用）',
    subsections: [
      { id: 'guide-2-1', title: '2.1 零基础 4 步' },
      { id: 'guide-2-2', title: '2.2 完整系统提示词' },
    ],
  },
]

export const GUIDE_EXAMPLE_CARDS: GuideExampleCard[] = [
  {
    badge: '例子 A · 单体法术 + 状态',
    title: '余烬之握',
    summary: '贴脸伸出灼热之手：选目标、施法掷骰，打中了再扣血并挂上「点燃」。',
    setup: '顶部行动名称填「余烬之握」，行动射程选「近战 (1格)」，这个距离下方所有有距离选项的积木会自动应用，但仍然可以手动修改。',
    steps: [
      { step: '选择目标', detail: '点上方灰色的「选择目标」，方式选「单体」、阵营选「敌方」、范围选「近战」。' },
      { step: '投掷检定', detail: '点蓝色的「投掷检定」，属性选「施法属性」，难度选「目标难度」（系统会自动对比敌人的难度）。' },
      { step: '如果…否则…', detail: '点黄色的「如果…否则…」，条件保持「上次检定结果：命中」。' },
      {
        step: '拖进黄线框（最关键！）',
        detail:
          '点红色的「造成伤害」（公式填 1d20+3，类型选「魔法」）和黄色的「施加状态」（选「+ 自定义标签」，标签名填「点燃」），把这两块都拖进「满足条件时执行」的黄线框里面！',
        highlight: true,
      },
    ],
    pitfall: {
      title: '常踩的坑：忘了放进「满足条件时执行」里面！',
      body: '如果你把「造成伤害」或「施加状态」留在最外层，没有拖进「如果命中」的黄线框内，那么就算这次没打中，系统也会照样扣血或把敌人推开。拼完记得扫一眼右侧「中文转译」确认缩进在命中分支里。',
    },
  },
  {
    badge: '例子 B · 范围法术 + 条件增伤',
    title: '滂沱剑雨',
    summary: '消耗 1 点希望向周围洒下剑雨，并对身上带着「脆弱」的敌人额外追伤。',
    setup: '顶部行动名称填「滂沱剑雨」，行动射程选「邻近 (3格)」。',
    steps: [
      { step: '消耗资源', detail: '点蓝色的「消耗资源」，资源选「希望」、数量填 1，余额不足选「中止行动」。' },
      { step: '选择目标', detail: '点灰色的「选择目标」，方式选「自身周围」、范围选「邻近」、阵营选「敌方」。' },
      { step: '投掷检定', detail: '点蓝色的「投掷检定」，属性选「施法属性」，难度选「目标难度」。' },
      {
        step: '命中伤害 + 条件增伤',
        detail:
          '加一块「如果…否则…（命中）」，把「造成伤害」拖进「满足条件时执行」里：公式填 1d8+2、类型选「魔法」、骰数缩放选「按熟练度」。接着点伤害积木底部的「+ 添加条件增伤」，条件选「目标具有状态：脆弱」，增伤公式填 1d8。',
        highlight: true,
      },
    ],
  },
]

export const GUIDE_ADVANCED_MINI_TIPS = [
  {
    title: '护身爆发（按射程击退 + 按施法属性缩放）',
    body: '想把身边的敌人直接震飞到远距离？在「如果命中」里放入「移动棋子」，把距离按钮切到「至射程」再选「远距离 (12格)」即可，不用自己数格子；同时在「造成伤害」里把「骰数缩放」选为「按施法属性」，就能自动按当前施法属性值决定掷几颗伤害骰。',
  },
  {
    title: '飞行奇术（动态属性「数 → 属」与保底）',
    body: '凡是数字框右侧带有「数」字小按钮的地方（比如倒计时格数、指示物层数），点一下就能切成「属」，实时引用角色当前的敏捷、力量、施法属性等。建议顺手把旁边的保底设为「至少 1」——因为角色的某项属性可能是 0 甚至 -1，加上保底就能保证效果至少生效 1 点，不会变成 0 或负数！',
  },
] as const

export const GUIDE_BLOCK_CATEGORIES: GuideBlockCategoryCard[] = [
  {
    tone: 'blue',
    title: '触发与检定（蓝）',
    items: [
      { name: '消耗资源', desc: '行动前先扣希望、压力、生命、护甲、房间恐惧或指示物；点数不够时可设为直接中止，防止白放技能。' },
      { name: '投掷检定', desc: '让角色用主手/副手武器、施法属性或六维属性掷二元骰；难度选「目标难度」就会自动对照每个敌人的难度。' },
      { name: '发起反应检定', desc: '让目标自己掷一次反应骰（比如躲火球），常配合后面的「如果…否则…」来做豁免成功减半伤害。' },
    ],
  },
  {
    tone: 'red',
    title: '伤害与资源（红）',
    items: [
      { name: '造成伤害', desc: '算伤害并自动对照敌人阈值扣血。可直接套用武器伤害、按熟练度或施法等属性增加骰数、勾选直标生命或半伤，还能点「+ 添加条件增伤」让满足条件的敌人单独多挨几颗骰子。' },
      { name: '增减/恢复资源', desc: '给自己或选中的队友/敌人回血、减压、修护甲、加希望，或者给角色卡上的自定义指示物加减层数。' },
    ],
  },
  {
    tone: 'yellow',
    title: '状态与分支（黄）',
    items: [
      { name: '施加 / 移除状态', desc: '直接套用内置的「脆弱」「束缚」「隐匿」，或新建「点燃」「护盾」等自定义标签；也能一键净化负面或驱散增益状态。状态自动化为独立开关（在房间「自动化设置」中可单独开启或关闭）：开启后会自动结算永久修正与触发器，关闭后仅作叙事标签。' },
      { name: '如果…否则…', desc: '最常用的分叉路口！根据刚才掷骰是否命中/重击/希望/恐惧/反应失败，或者目标血量、状态、资源，决定执行哪一段效果（最多可套 3 层）。' },
      { name: '分支选择', desc: '放技能时弹出一排选项按钮让你临场多选一；勾选「允许跳过」后，只放 1 个选项就能做成「是否花费额外资源追加一击」。' },
    ],
  },
  {
    tone: 'slate',
    title: '目标与世界（灰）',
    items: [
      { name: '选择目标', desc: '行动对象：自身、单体、多体、自身周围，或者「目标及其周围」（先点 1 个中心目标再自动圈出旁边爆炸半径内的同阵营单位，如火球术）。' },
      { name: '移动棋子', desc: '把敌人推开或拉近，也可以把对象选成「自身」实现突进贴脸或后撤脱离；距离既能按固定格数，也能切「至射程」一步到位。' },
      { name: '调整倒计时 / 播报叙事卡', desc: '在场景里新建、推进或重置倒计时条，或者往房间战报里发一段带标题的招式播报，方便全桌同步信息。' },
    ],
  },
]

export const GUIDE_FAQ_ITEMS: GuideFaqItem[] = [
  {
    q: '为什么没打中也扣血了 / 把敌人推开了？',
    a: '可能是把「造成伤害」或「移动棋子」放在了最外层，没有拖进「如果…否则…（命中）」的「满足条件时执行」黄线框里面。把它拖进框内，再看右侧「中文转译」确认它缩进在命中分支下就好了。',
  },
  {
    q: '为什么我在地图上右键看不到新建的技能？',
    a: '排查两步：① 看看左侧列表里它是不是还在「草稿区」——只有点卡片上的「装配」放进「装配区」（最多 6 个），才会出现在地图右键菜单里；② 改完之后别忘了点右上角「保存并关闭」或 × 同步给全房间。',
  },
  {
    q: '领域卡字太多懒得自己拼，想让 AI 帮我直接写怎么办？',
    a: '直接点左侧目录里的「第二章：AI 帮写提示词」，一键复制发给任意 AI，把回复的 JSON 粘贴进左侧「导入 JSON」就能直接落入草稿区，再微调一下就能使用！',
  },
]

export const GUIDE_AI_STEPS = [
  '点击下方 2.2 小节的「一键复制提示词」按钮。',
  '打开任意 AI 聊天窗口（如 DeepSeek、ChatGPT、豆包、通义等），先粘贴刚才复制的提示词，再在后面附上你的领域卡原文或自制技能想法。',
  '等 AI 回复出纯 JSON 代码后，整段复制它的输出结果。',
  '回到行动编辑器左侧顶部，点「导入 JSON」，粘贴后点击「追加到草稿区」即可落入草稿区，接着试跑微调并装配！',
] as const

export const GUIDE_AI_EXAMPLE_AOE_SPELL = {
  schemaVersion: 1,
  id: 'starfall_shock',
  name: '星陨震爆',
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
          scaleByStat: 'proficiency',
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
- scope: 固定填写 "character"（或 "any" / "enemy"）
- equipped: 固定填写 false（导入后落入草稿区，避免超出最多 6 个装配上限）
- range?: "self" | "melee" | "very_close" | "close" | "far"（编辑器射程上限为 far，勿使用 very_far）
- tags?: 字符串数组（最多 12 个，每个 1~32 字）
- trigger: 固定为 { "kind": "on_manual_cast" }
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

四、14 种积木（ActionBlock）精确字段定义
【触发与检定】
1. pay_resource（消耗资源）:
   { kind: "pay_resource", id, actor: "self" | "room", resource: "hope" | "fear" | "stress" | "armor" | "hp" | "indicator", indicatorName?: "仅indicator必填 1~32字", amount: DynamicInt(1..99), onInsufficient?: "warn" | "abort" }
2. roll_action_check（投掷动作检定）:
   { kind: "roll_action_check", id, trait: "primary_weapon" | "secondary_weapon" | "spellcast" | "agility" | "strength" | "finesse" | "instinct" | "presence" | "knowledge", modifier?: DynamicInt(-99..99), advantage: "auto" | "normal" | "advantage" | "disadvantage", difficulty?: <0..99整数> | "target_defense" }
3. request_reaction_roll（发起反应检定）:
   { kind: "request_reaction_roll", id, trait: "agility" | "strength" | "finesse" | "instinct" | "presence" | "knowledge", difficulty: <0..99整数> | "last_roll_total" }

【伤害与资源】
4. deal_damage（造成伤害）:
   { kind: "deal_damage", id, formula: "<骰子公式>", useWeapon?: "primary" | "secondary" | null, scaleByStat?: "agility"|"strength"|"finesse"|"instinct"|"presence"|"knowledge"|"proficiency"|"spellcast"|null, damageType: "physical" | "magic", bypassArmor?: boolean, halfDamage?: boolean, dropLowest?: boolean, serrated?: boolean, brutal?: boolean, mode?: "normal_threshold" | "direct_hp_marks", conditionalBonuses?: [{ id, condition?: ActionCondition, formula: "<骰子公式>", scaleByStat?: DynamicStatRef|null, label?: "<1~32字>" }] }
   （说明：公式支持 2d8+1d10+2，合并为一次伤害。serrated 为锯齿（自然1按8计），brutal 为残暴（自然最大值追加同面数骰，可连锁）；作用于本积木的基础与条件增伤骰。conditionalBonuses 最多4条，合并结算；不填 condition 即总是增伤。不随基础骰数缩放的额外1d10可放在该处；按熟练度缩放填写 scaleByStat: "proficiency"）
5. modify_resource（增减/恢复资源）:
   { kind: "modify_resource", id, target: "self" | "targets", resource: "hp" | "stress" | "armor" | "hope" | "fear" | "indicator", indicatorName?: "仅indicator必填 1~32字", mode: "heal" | "mark" | "add" | "subtract", amount: DynamicInt(1..99) }
   （说明：resource 为 "indicator" 且 mode 为 "add" 或 "heal" 时，若角色卡尚无同名指示物会自动新建）

【状态与分支】
6. apply_status（施加状态）:
   { kind: "apply_status", id, target: "self" | "targets", statusId: "<1~64字>", label: "<中文显示名 1~64字>", polarity: "buff" | "debuff" | "neutral", stacks?: DynamicInt(1..99), visibility?: "public" | "gm_only", expiresOn: "manual" | "on_next_roll" | "on_hp_cleared" | "end_of_scene", effects?: [{ kind: "grant_advantage_against" | "impose_disadvantage_against" | "resistance_physical" | "resistance_magic" | "prevent_movement" | "evasion_mod", value?: <-99..99整数> }] }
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
14. play_vfx（播放特效）:
    { kind: "play_vfx", id, fxId: "<VFX 目录中 65 项一次性特效 + ray/duel/tether>", anchor: "selected_target" | "self" | "line", color?: "#RRGGBB", scale?: <0.25..3>, speed?: <0.25..3> }
    （注：连线/锥形类特效锁定为 "line"（自身 → 目标）；其余普通特效仅选 "selected_target"（目标）或 "self"（自身））
    （定点/自身特效可选 anchor="self" 或 "selected_target"；line/cone 方向特效固定 anchor="selected_target"，自动从自身向每个已选目标播放。仅播放一次性特效，不更改战斗数值。）

五、标准范例 JSON（严格合法，可直接作为参考）
范例 1（定点范围法术：选定远距离目标及其邻近敌人、按施法属性缩放伤害、脆弱目标额外增伤并施加束缚）：
${JSON.stringify(GUIDE_AI_EXAMPLE_AOE_SPELL, null, 2)}

范例 2（突进斩击：自身移向目标至近战、对未满血目标追伤、可跳过选择按敏捷动态增加「剑意」指示物）：
${JSON.stringify(GUIDE_AI_EXAMPLE_DASH_STRIKE, null, 2)}`
