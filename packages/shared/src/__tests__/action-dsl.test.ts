import { describe, expect, it } from 'vitest'
import { BUILTIN_STATUS_PRESETS, effectiveDamageScaleStat, MAX_ACTION_PACK_BYTES, MAX_ACTIONS_PER_CHARACTER, PLAYER_ACTION_PRESETS, renderActionSummaryZh, renderDynamicIntZh, validateActionPackJson, validateActionScript, type ActionScript } from '../action-dsl'
import { parseMutationCommand } from '../room-v2-protocol'
import { diceFormulaValid, validateStatusTriggerBlock } from '../action-dsl'
import { summaryFromSheet, resourcesFromSheet, type CharacterSheetJson } from '../character-panel'

describe('player action contract', () => {
  it('accepts mixed damage dice and validates both weapon features in actions and status triggers', () => {
    for (const formula of ['2d10', '2d8+1d10+2', '1D8 + 2d10 - 3', '1d8+1d8', '0d8+1d10', '8']) expect(diceFormulaValid(formula), formula).toBe(true)
    for (const formula of ['1d8-1d10', '1d7', '20d8+1d8', '21d10', '1d8++1d10', '1d8+9999', '1d8junk']) expect(diceFormulaValid(formula), formula).toBe(false)
    const damage = { kind: 'deal_damage', id: 'mixed', formula: '2d8+1d10', damageType: 'physical', serrated: true, brutal: true }
    const script = validateActionScript({ ...PLAYER_ACTION_PRESETS[0], body: [damage] })
    expect(renderActionSummaryZh(script)[0]).toContain('锯齿')
    expect(renderActionSummaryZh(script)[0]).toContain('残暴')
    expect(validateStatusTriggerBlock(damage)).toMatchObject(damage)
    for (const bad of [{ serrated: 'yes' }, { brutal: 1 }]) {
      expect(() => validateActionScript({ ...script, body: [{ ...damage, ...bad }] })).toThrow()
      expect(() => validateStatusTriggerBlock({ ...damage, ...bad })).toThrow()
    }
  })
  it('validates action VFX blocks (including 3 line effects) and renders their Chinese summary', () => {
    const base = PLAYER_ACTION_PRESETS[0]
    const block = { kind: 'play_vfx', id: 'fx', fxId: 'fireball', anchor: 'selected_target', color: '#ff4400', scale: 1.5, speed: 2 }
    expect(renderActionSummaryZh(validateActionScript({ ...base, body: [block] })).join(' ')).toContain('在目标播放「火球术」（1.5 倍 · 2 倍速）')
    const lineBlock = { kind: 'play_vfx', id: 'fx-line', fxId: 'arrow', anchor: 'line' }
    expect(renderActionSummaryZh(validateActionScript({ ...base, body: [lineBlock] })).join(' ')).toContain('以连线方式播放「火焰箭」')
    const duelBlock = { kind: 'play_vfx', id: 'fx-duel', fxId: 'duel', anchor: 'line' }
    expect(renderActionSummaryZh(validateActionScript({ ...base, body: [duelBlock] })).join(' ')).toContain('以连线方式播放「嘲讽 / 决斗」')
    for (const invalid of [{ ...block, fxId: 'fire' }, { ...block, fxId: 'shield' }, { ...block, anchor: 'map_point' }, { ...block, anchor: 'line' }, { ...block, scale: 4 }, { ...block, speed: 4 }, { ...block, color: 'red' }, { ...block, fxId: 'icewall', anchor: 'self' }, { ...duelBlock, anchor: 'self' }]) {
      expect(() => validateActionScript({ ...base, body: [invalid] })).toThrow()
    }
  })
  it('renders choice and condition steps as indented groups without repeating option labels', () => {
    const script = validateActionScript({ ...PLAYER_ACTION_PRESETS[0], body: [{ kind: 'prompt_choice', id: 'choice', title: '发射数量', skippable: true, options: [{ id: 'one', label: '发射 1 发 (1d10)', blocks: [{ kind: 'if_else', id: 'hit', condition: { kind: 'last_roll', outcome: 'hit' }, thenBlocks: [{ kind: 'deal_damage', id: 'damage', formula: '1d10', damageType: 'magic' }] }] }] }] })
    const lines = renderActionSummaryZh(script)
    expect(lines).toContain('   └─ 发射 1 发 (1d10)')
    expect(lines).toContain('      └─ 如果上次掷骰为命中')
    expect(lines).toContain('         └─ 造成1d10魔法伤害')
    expect(lines.filter(line => line.includes('发射 1 发')).length).toBe(1)
  })
  it('accepts three branch levels and optional choice, and rejects a fourth level', () => {
    const base=PLAYER_ACTION_PRESETS[0]
    const leaf={kind:'broadcast_log',id:'leaf',text:'完成'}
    const branch=(id:string,child:unknown)=>({kind:'if_else',id,condition:{kind:'last_roll',outcome:'hit'},thenBlocks:[child]})
    expect(validateActionScript({...base,body:[branch('one',branch('two',branch('three',leaf)))]})).toBeTruthy()
    expect(()=>validateActionScript({...base,body:[branch('one',branch('two',branch('three',branch('four',leaf))))]})).toThrow('ACTION_DEPTH_LIMIT')
    const choice={kind:'prompt_choice',id:'choice',title:'追加效果',skippable:true,options:[{id:'yes',label:'执行',blocks:[]}]}
    expect(validateActionScript({...base,body:[choice]})).toBeTruthy()
    expect(()=>validateActionScript({...base,body:[{...choice,options:[{id:'__skip__',label:'保留',blocks:[]}]}]})).toThrow()
    expect(()=>validateActionScript({...base,body:[{...choice,skippable:false}]})).toThrow()
  })
  it('validates conditional damage, range movement and dynamic stat references', () => {
    const base=PLAYER_ACTION_PRESETS[0]
    const bonus={id:'bonus',condition:{kind:'hp_check',target:'target',op:'not_full'},formula:'1d8'}
    const damage={kind:'deal_damage',id:'damage',formula:'1d8+2',damageType:'magic',conditionalBonuses:[bonus]}
    const dynamic={kind:'stat',stat:'agility',min:1}
    const action=validateActionScript({...base,body:[damage,{kind:'move_token',id:'move',target:'targets',direction:'pull',distanceMode:'to_range',targetRange:'melee'},{kind:'adjust_clock',id:'clock',clockName:'飞行',mode:'create',max:dynamic}]})
    expect(renderActionSummaryZh(action).join('\n')).toContain('目标生命未满')
    expect(renderActionSummaryZh(action).join('\n')).toContain('拉近至近战')
    expect(renderActionSummaryZh(action).join('\n')).toContain('敏捷值')
    expect(()=>validateActionScript({...base,body:[{...damage,conditionalBonuses:[{...bonus,formula:'21d8'}]}]})).toThrow()
    expect(()=>validateActionScript({...base,body:[{kind:'move_token',id:'move',target:'targets',direction:'pull',distanceMode:'to_range',targetRange:'melee',cells:2}]})).toThrow()
    expect(()=>validateActionScript({...base,body:[{kind:'adjust_clock',id:'clock',clockName:'飞行',mode:'create',max:{...dynamic,offset:21}}]})).toThrow()
  })
  it('validates clock deletion and ranged movement with every faction', () => {
    const base = PLAYER_ACTION_PRESETS[5]
    const deletion = validateActionScript({ ...base, body: [{ kind: 'adjust_clock', id: 'delete-clock', clockName: '援军', mode: 'delete' }] })
    expect(renderActionSummaryZh(deletion)[0]).toContain('删除倒计时「援军」')
    for (const faction of ['all', 'ally', 'enemy'] as const) {
      const action = validateActionScript({ ...base, body: [{ kind: 'move_token', id: 'move', target: 'area', direction: 'pull', range: 'far', faction, collision: 'stop' }] })
      expect(renderActionSummaryZh(action)[0]).toContain('远距离范围内')
      expect(renderActionSummaryZh(action)[0]).toContain('遇阻停止')
    }
    const selected = validateActionScript({ ...base, body: [{ kind: 'move_token', id: 'move', target: 'targets', direction: 'knockback', cells: 2 }] })
    expect(renderActionSummaryZh(selected)[0]).toContain('将已选目标击退 2 格')
    expect(() => validateActionScript({ ...base, body: [{ kind: 'move_token', id: 'move', target: 'targets', direction: 'pull' }] })).toThrow()
    expect(() => validateActionScript({ ...base, body: [{ kind: 'move_token', id: 'move', target: 'area', direction: 'pull', range: 'far', collision: 'unknown' }] })).toThrow()
    expect(() => validateActionScript({ ...base, body: [{ kind: 'move_token', id: 'move', target: 'area', direction: 'pull', cells: 3, range: 'very_far' }] })).toThrow()
  })
  it('validates all presets and renders every step in Chinese without raw identifiers', () => {
    expect(PLAYER_ACTION_PRESETS).toHaveLength(12)
    expect(PLAYER_ACTION_PRESETS.map(preset => preset.id)).toEqual(Array.from({ length: 12 }, (_, index) => `preset_${String(index + 1).padStart(2, '0')}_${['unleash_chaos', 'preservation_blast', 'whirlwind', 'a_soldiers_bond', 'reckless', 'deft_maneuvers', 'ice_spike', 'wild_flame', 'fireball', 'deft_deceiver', 'rain_of_blades', 'bolt_beacon'][index]}`))
    expect(BUILTIN_STATUS_PRESETS).toHaveLength(3)
    expect(BUILTIN_STATUS_PRESETS.map(p => [p.statusId, p.label, p.polarity])).toEqual([
      ['vulnerable', '脆弱', 'debuff'],
      ['restrained', '束缚', 'debuff'],
      ['hidden', '隐匿', 'neutral'],
    ])
    const forbiddenIds = /\b(primary_weapon|secondary_weapon|spellcast|target_defense|last_roll_total|hit|miss|critical|hope|fear|vulnerable|restrained|hidden|physical|magic|knockback|pull|melee|very_close|close|far|very_far|gte_half|gte|lte|debuff|buff|neutral|heal|mark|create|tick|reset)\b/
    for (const preset of PLAYER_ACTION_PRESETS) {
      expect(validateActionScript(preset)).toBe(preset)
      const lines = renderActionSummaryZh(preset)
      expect(lines.length).toBeGreaterThan(0)
      for (const line of lines) {
        expect(line).not.toMatch(forbiddenIds)
      }
    }
    const comprehensive: ActionScript = {
      schemaVersion: 1,
      id: 'all_blocks',
      name: '全积木测试',
      scope: 'character',
      equipped: false,
      trigger: { kind: 'on_manual_cast' },
      body: [
        { kind: 'pay_resource', id: 'b1', actor: 'self', resource: 'hope', amount: 1 },
        { kind: 'select_targets', id: 'b2', mode: 'self', faction: 'ally', range: 'self' },
        { kind: 'roll_action_check', id: 'b3', trait: 'secondary_weapon', advantage: 'advantage', difficulty: 'target_defense' },
        { kind: 'request_reaction_roll', id: 'b4', trait: 'agility', difficulty: 'last_roll_total' },
        { kind: 'deal_damage', id: 'b5', formula: '2d6', damageType: 'magic', halfDamage: true },
        { kind: 'modify_resource', id: 'b6', target: 'targets', resource: 'stress', mode: 'mark', amount: 1 },
        { kind: 'apply_status', id: 'b7', target: 'targets', statusId: 'hidden', label: '隐匿', polarity: 'neutral', expiresOn: 'on_next_roll' },
        { kind: 'remove_status', id: 'b8', target: 'targets', clearPolarity: 'debuff' },
        { kind: 'move_token', id: 'b9', target: 'targets', direction: 'knockback', cells: 3 },
        { kind: 'adjust_clock', id: 'b10', clockName: '仪式', mode: 'tick', delta: 1 },
        {
          kind: 'if_else',
          id: 'b11',
          condition: { kind: 'hp_check', target: 'self', op: 'gte_half' },
          thenBlocks: [{ kind: 'broadcast_log', id: 'b12', text: '测试日志' }],
          elseBlocks: [{
            kind: 'if_else',
            id: 'b13',
            condition: { kind: 'resource_check', target: 'room', resource: 'fear', op: 'lte', value: 3 },
            thenBlocks: [{ kind: 'remove_status', id: 'b14', target: 'self', statusId: 'vulnerable' }],
          }],
        },
      ],
    }
    const allLines = renderActionSummaryZh(validateActionScript(comprehensive))
    expect(allLines.join('\n')).not.toMatch(forbiddenIds)
    expect(allLines.join('\n')).toContain('副手武器')
    expect(allLines.join('\n')).toContain('目标难度')
    expect(allLines.join('\n')).toContain('上次检定总值')
    expect(allLines.join('\n')).toContain('移除全部负面状态')
  })
  it('validates area_around_target mode and renders Chinese summary with aoeRadius', () => {
    const fireball = validateActionScript({
      schemaVersion: 1,
      id: 'fireball',
      name: '火球术',
      scope: 'character',
      equipped: false,
      trigger: { kind: 'on_manual_cast' },
      body: [{ kind: 'select_targets', id: 'sel', mode: 'area_around_target', faction: 'enemy', range: 'far', aoeRadius: 'very_close' }],
    })
    expect(renderActionSummaryZh(fireball)[0]).toBe('└─ 选择目标及其邻近范围内的敌方目标（施法射程：远距离）')
    const defaultAoe = validateActionScript({
      schemaVersion: 1,
      id: 'fireball-default',
      name: '火球术默认',
      scope: 'character',
      equipped: false,
      trigger: { kind: 'on_manual_cast' },
      body: [{ kind: 'select_targets', id: 'sel', mode: 'area_around_target', faction: 'any', range: 'close' }],
    })
    expect(renderActionSummaryZh(defaultAoe)[0]).toBe('└─ 选择目标及其邻近范围内的任意目标（施法射程：近距离）')
    expect(() => validateActionScript({
      ...fireball,
      body: [{ kind: 'select_targets', id: 'sel', mode: 'area_around_target', faction: 'enemy', range: 'far', aoeRadius: 'very_far' }],
    })).toThrow()
    expect(() => validateActionScript({
      ...fireball,
      body: [{ kind: 'select_targets', id: 'sel', mode: 'area_around_target', faction: 'enemy', range: 'far', aoeRadius: 'self' }],
    })).toThrow()
  })
  it('rejects invalid dice formulas and enforces updated action pack count and byte limits', () => {
    const preset = PLAYER_ACTION_PRESETS[0]
    expect(MAX_ACTIONS_PER_CHARACTER).toBe(64)
    expect(MAX_ACTION_PACK_BYTES).toBe(128 * 1024)
    expect(() => validateActionScript({...preset, body:[{kind:'deal_damage',id:'bad',formula:'process.exit()',damageType:'magic'}]})).toThrow()
    const valid37 = Array.from({ length: 37 }, (_, i) => ({ ...preset, id: `card_${i + 1}` }))
    expect(validateActionPackJson(valid37)).toHaveLength(37)
    const overCount = Array.from({ length: MAX_ACTIONS_PER_CHARACTER + 1 }, (_, i) => ({ ...preset, id: `card_${i + 1}` }))
    expect(() => validateActionPackJson(overCount)).toThrow('INVALID_ACTION_PACK')
    const oversized = Array.from({ length: 16 }, (_, i) => ({
      ...preset,
      id: `huge_${i + 1}`,
      body: Array.from({ length: 10 }, (_, j) => ({ kind: 'broadcast_log' as const, id: `log_${j}`, text: 'x'.repeat(900) })),
    }))
    expect(() => validateActionPackJson(oversized)).toThrow('INVALID_ACTION_PACK')
  })
  it('validates new commands and strips batch envelopes', () => {
    const base={protocolVersion:2,requestId:'request'}
    expect(parseMutationCommand({...base,type:'character.saveActions',name:'Hero',generation:1,actions:PLAYER_ACTION_PRESETS})).toMatchObject({type:'character.saveActions'})
    expect(() => parseMutationCommand({...base,type:'character.saveActions',name:'Hero',generation:1,actions:PLAYER_ACTION_PRESETS.map((item,index)=>({...item,equipped:index < 6}))})).not.toThrow()
    expect(parseMutationCommand({...base,type:'status.apply',status:{id:'status',actorKey:'pc:Hero',statusId:'hidden',label:'隐匿',polarity:'buff',stacks:1,visibility:'public',expiresOn:'manual'}})).toMatchObject({type:'status.apply'})
    expect(parseMutationCommand({...base,type:'status.remove',actorKey:'pc:Hero',statusId:'hidden'})).toMatchObject({type:'status.remove'})
    expect(parseMutationCommand({...base,type:'room.batch',commands:[{type:'room.adjustFear',delta:1}]})).toMatchObject({type:'room.batch'})
    expect(() => parseMutationCommand({...base,type:'room.batch',commands:[{type:'dice.roll',payload:{}}]})).toThrow()
    const interaction={id:'interaction',kind:'reaction_roll',targetPlayerId:'player',targetCharacterName:'Hero',trait:'agility',difficulty:12,actionName:'Attack',attackerName:'Enemy',runId:'run'}
    expect(parseMutationCommand({...base,type:'action.sendInteraction',interaction})).toMatchObject({type:'action.sendInteraction'})
    expect(parseMutationCommand({...base,type:'action.resolveInteraction',interactionId:'interaction',outcome:'success',rollTotal:14})).toMatchObject({type:'action.resolveInteraction'})
  })
  it('extracts proficiency and spellcast trait from character sheets', () => {
    const sheet: CharacterSheetJson={ruleSetId:'daggerheart',name:'Mage',hope:2,proficiency:[true,false,true],cards:[{type:'subclass',description:'施法属性：知识'}]}
    expect(summaryFromSheet(sheet,resourcesFromSheet(sheet),1,0)).toMatchObject({proficiency:2,spellcastTrait:'knowledge'})
    expect(summaryFromSheet({...sheet,proficiency:[],spellcastTrait:'agility'},resourcesFromSheet(sheet),1,0)).toMatchObject({proficiency:1,spellcastTrait:'agility'})
  })
  it('validates self movement, scaleByStat damage and renders all static summary details in Chinese', () => {
    expect(effectiveDamageScaleStat({ scaleByProficiency: true })).toBe('proficiency')
    expect(effectiveDamageScaleStat({ scaleByProficiency: true, scaleByStat: 'spellcast' })).toBe('spellcast')
    expect(effectiveDamageScaleStat({ scaleByProficiency: true, scaleByStat: null })).toBeNull()

    const script = validateActionScript({
      schemaVersion: 1,
      id: 'r2_patch_summary',
      name: '二轮补丁摘要测试',
      scope: 'character',
      equipped: false,
      trigger: { kind: 'on_manual_cast' },
      body: [
        { kind: 'select_targets', id: 's1', mode: 'multi', faction: 'enemy', range: 'melee', maxCount: 3 },
        { kind: 'roll_action_check', id: 'r1', trait: 'primary_weapon', advantage: 'advantage', modifier: 1, difficulty: 'target_defense' },
        { kind: 'deal_damage', id: 'd1', formula: '1d8+3', useWeapon: 'primary', scaleByStat: 'spellcast', bypassArmor: true, halfDamage: true, damageType: 'magic' },
        { kind: 'apply_status', id: 'a1', target: 'targets', statusId: 'corroded', label: '腐蚀', polarity: 'debuff', stacks: 2, expiresOn: 'manual' },
        { kind: 'move_token', id: 'm1', target: 'self', direction: 'pull', distanceMode: 'to_range', targetRange: 'melee' },
        { kind: 'move_token', id: 'm2', target: 'self', direction: 'knockback', cells: 2, collision: 'stop' },
        { kind: 'adjust_clock', id: 'c1', clockName: '飞行', mode: 'create', max: 4 },
        { kind: 'adjust_clock', id: 'c2', clockName: '飞行', mode: 'tick', delta: 1 },
      ],
    })
    const lines = renderActionSummaryZh(script).map(line => line.replace(/^[├└]─ /, ''))
    expect(lines).toEqual([
      '选择多名敌方目标（近战，最多 3 个）',
      '进行主手武器动作检定（优势，+1），难度目标难度',
      '造成主手武器（1d8+3）魔法伤害（按施法属性值缩放、无视护甲、减半）',
      '施加腐蚀状态（2层）',
      '将自身移向目标至近战',
      '将自身远离目标 2 格（遇阻停止）',
      '创建倒计时「飞行」（最大 4 格）',
      '推进倒计时「飞行」（变化 +1 格）',
    ])
    expect(() => validateActionScript({ ...script, body: [{ kind: 'deal_damage', id: 'bad', formula: '1d8', damageType: 'magic', scaleByStat: 'invalid_stat' }] })).toThrow()
    expect(() => validateActionScript({ ...script, body: [{ kind: 'pay_resource', id: 'bad_res', actor: 'self', resource: 'meta_currency', amount: 1 }] })).toThrow()
    expect(() => validateActionScript({ ...script, body: [{ kind: 'apply_status', id: 'bad_eff', target: 'targets', statusId: 'x', label: 'X', polarity: 'buff', expiresOn: 'manual', effects: [{ kind: 'damage_mod', value: 1 }] }] })).toThrow()
    // Historical JSON with removed optional fields like groupName remains accepted (unknown keys ignored).
    expect(() => validateActionScript({ ...script, groupName: '旧分组', trigger: { kind: 'on_manual_cast', buttonLabel: '旧按钮' } })).not.toThrow()
    expect(renderDynamicIntZh({ kind: 'stat', stat: 'spellcast', min: 1 })).toBe('施法属性值（至少 1）')
    const bonusWithRes = validateActionScript({
      ...script,
      body: [{
        kind: 'deal_damage', id: 'd_res', formula: '1d8', damageType: 'magic',
        conditionalBonuses: [{ id: 'cb1', formula: '1d6', condition: { kind: 'resource_check', target: 'room', resource: 'fear', op: 'gte', value: 3 } }],
      }],
    })
    expect(renderActionSummaryZh(bonusWithRes)[0]).toContain('若房间恐惧不少于 3，额外造成1d6伤害')
  })

  it('validates deal_damage dropLowest option and renders Chinese summary', () => {
    const powerful = validateActionScript({
      schemaVersion: 1,
      id: 'powerful_slash',
      name: '重击斩',
      scope: 'character',
      equipped: false,
      trigger: { kind: 'on_manual_cast' },
      body: [{ kind: 'deal_damage', id: 'dmg', formula: '2d8+3', damageType: 'physical', dropLowest: true }],
    })
    expect(renderActionSummaryZh(powerful)[0]).toContain('额外掷1弃最小')
    expect(() => validateActionScript({
      ...powerful,
      body: [{ kind: 'deal_damage', id: 'dmg', formula: '2d8+3', damageType: 'physical', dropLowest: 'yes' }],
    })).toThrow()
  })
})
