import { describe, expect, it, vi } from 'vitest'
import { statusDefToActorStatus, validateRoomStatusDef, normalizeRoomAutomation, type CharacterSummary, type RoomEvent, type RoomV2Model } from '@dhgc/shared/desktop'
import { LEGACY_TEST_PRESETS as PLAYER_ACTION_PRESETS } from './legacy-action-presets'
import { actionCostBadge } from '../desktop/actions/action-editor-helpers'
import { ActionInterruptedError, formatActionConciseSummary, formatActionNoticeSteps, formatActionRoomSummary, resolveDynamicInt, resolveEnemyUndoPatches, runActionScript } from '../desktop/actions/action-runner'
import { runCommittedTriggers, runStatusTriggers } from '../desktop/status/status-triggers'
import { applyRoomEvent } from '../desktop/state/room-store'
import type { ActionBlock, DicePoolEntry } from '@dhgc/shared/desktop'

const character: CharacterSummary = {name:'Hero',ruleSetId:'daggerheart',generation:1,position:0,resources:{hope:3,hopeMax:6,hp:[false,false,false],stress:[false,false],armor:[false]},level:'1',profession:'Blade',evasion:'10',armorValue:'0',minorThreshold:'5',majorThreshold:'10',attributes:{agility:'2',strength:'1',finesse:'1',instinct:'0',presence:'0',knowledge:'0'},primaryWeaponName:'Sword',primaryWeaponTrait:'agility',primaryWeaponRange:'melee',primaryWeaponDamage:'1d8',secondaryWeaponName:null,secondaryWeaponTrait:null,secondaryWeaponRange:null,secondaryWeaponDamage:null,proficiency:1,spellcastTrait:'knowledge'}
const room = (): RoomV2Model => ({protocolVersion:2,roomId:'room',name:'Room',inviteCode:'CODE',expiresAt:'',seq:1,members:[],characters:[structuredClone(character)],fear:{value:0,max:12},clocks:[],dice:[],xCard:{active:false,updatedAt:null},characterBindings:{Hero:'player'}})
const target = {name:'Hero',defense:10,thresholdMajor:5,thresholdSevere:10}
describe('action runner', () => {
  const damageScript = (patch: Partial<Extract<ActionBlock, { kind: 'deal_damage' }>>) => ({
    ...PLAYER_ACTION_PRESETS[5], body: [{ kind: 'deal_damage' as const, id: 'weapon', formula: '1d8', damageType: 'physical' as const, ...patch }],
  })
  const damageOptions = () => ({ mode: 'dry_run' as const, actor: { kind: 'character' as const, name: 'Hero' }, room: room(), mockTarget: { name: '木桩', defense: 10, thresholdMajor: 5, thresholdSevere: 10 } })
  it('combines mixed damage dice into a single damage step and keeps unscaled bonus dice separate from proficiency', async () => {
    const roll = vi.fn((sides: number) => sides)
    const mixed = await runActionScript({ ...damageOptions(), script: damageScript({ formula: '2d8+1d10+2' }), roll })
    expect(mixed.trace).toHaveLength(1)
    expect(mixed.trace[0].total).toBe(28)
    const state = room(); state.characters[0].proficiency = 3
    const bonus = await runActionScript({ ...damageOptions(), room: state, script: damageScript({ scaleByStat: 'proficiency', conditionalBonuses: [{ id: 'dread', formula: '1d10' }] }), roll })
    expect(bonus.trace).toHaveLength(1)
    expect(bonus.trace[0].total).toBe(34)
  })
  it('applies serrated before dropping a die and does not treat its replacement 8 as a natural maximum', async () => {
    const rolls = [1, 3, 6]
    const roll = vi.fn(() => rolls.shift()!)
    const res = await runActionScript({ ...damageOptions(), script: damageScript({ formula: '2d8', serrated: true, brutal: true, dropLowest: true }), roll })
    expect(res.trace[0].total).toBe(14)
    expect(res.trace[0].detail).toContain('1→8')
    expect(roll).toHaveBeenCalledTimes(3)
  })
  it('chains brutal extra dice of the correct sizes and applies serrated to extra dice', async () => {
    const rolls = [8, 10, 8, 1, 3]
    const roll = vi.fn<(sides: number) => number>(() => rolls.shift()!)
    const res = await runActionScript({ ...damageOptions(), script: damageScript({ formula: '1d8+1d10+2', brutal: true, serrated: true }), roll })
    expect(res.trace[0].total).toBe(39)
    expect(roll.mock.calls.map(call => call[0])).toEqual([8, 10, 8, 10, 8])
    expect(res.trace[0].detail).toContain('残暴追加')
  })
  it('leaves flat damage unchanged by weapon features and disables beta effects in ordinary rooms', async () => {
    const flat = await runActionScript({ ...damageOptions(), script: damageScript({ formula: '6', brutal: true, serrated: true }), roll: () => 1 })
    expect(flat.trace[0].total).toBe(6)
    const state = room(); state.betaFeaturesEnabled = false
    const normal = await runActionScript({ ...damageOptions(), room: state, script: damageScript({ serrated: true }), roll: () => 1 })
    expect(normal.trace[0].total).toBe(1)
  })
  it('bounds brutal chains instead of hanging on an endless sequence of maximum rolls', async () => {
    await expect(runActionScript({ ...damageOptions(), script: damageScript({ brutal: true }), roll: () => 8 })).rejects.toThrow('超过 100 枚')
  })
  it('shares the brutal extra-dice budget between base damage and bonus damage', async () => {
    let baseRolls = 0
    const roll = vi.fn((sides: number) => sides === 8 ? (++baseRolls <= 60 ? 8 : 2) : sides)
    await expect(runActionScript({ ...damageOptions(), script: damageScript({ brutal: true,
      conditionalBonuses: [{ id: 'dread', formula: '1d10' }],
    }), roll })).rejects.toThrow('超过 100 枚')
    expect(roll).toHaveBeenCalledTimes(102)
  })
  it('applies weapon effects to always-on bonus dice, then sends only one damage prompt for the combined amount', async () => {
    const rolls = [2, 10, 1]
    const submit = vi.fn<(command: { type: string }) => string>(() => 'request')
    const res = await runActionScript({ ...damageOptions(), mode: 'live', targets: [target],
      script: damageScript({ serrated: true, brutal: true, conditionalBonuses: [{ id: 'dread', formula: '1d10' }] }),
      sync: { submit }, roll: () => rolls.shift()!,
    })
    expect(res.trace[0].total).toBe(20)
    expect(submit.mock.calls.map(call => call[0]).filter((command: { type: string }) => command.type === 'combat.sendDamagePrompt')).toHaveLength(1)
    expect(submit).toHaveBeenCalledWith(expect.objectContaining({ type: 'combat.sendDamagePrompt', prompt: expect.objectContaining({ damageTotal: 20 }) }))
  })
  it('adds the maximum of all original dice on critical hits without exploding the virtual maximum', async () => {
    const script = damageScript({ formula: '2d8+1d10', brutal: true })
    const roll = vi.fn((sides: number) => sides === 12 ? 12 : sides / 2)
    const res = await runActionScript({ ...damageOptions(), script: { ...script, body: [
      { kind: 'roll_action_check', id: 'crit', trait: 'strength', advantage: 'normal', difficulty: 10 }, ...script.body,
    ] }, roll })
    expect(res.trace[1].total).toBe(39)
    expect(roll).toHaveBeenCalledTimes(5)
  })
  it('uses server dice for brutal extra rolls without applying modifiers again or falling back locally on failure', async () => {
    const requests: Array<{ type: string; payload?: { dice: DicePoolEntry[]; modifier: number }; requestId: string }> = []
    const faces = [[8, 10], [2, 1]]
    const local = vi.fn(() => 1)
    const submit = vi.fn(command => { const requestId = `r${requests.length}`; requests.push({ ...command, requestId }); return requestId })
    const waitForEvent = vi.fn(async () => {
      const request = requests.at(-1)!
      const values = faces.shift()!
      let index = 0
      const terms = request.payload!.dice.map(({ count, sides }) => {
        const rolls = Array.from({ length: count }, () => values[index++])
        return { count, sides, rolls, notation: `${count}d${sides}`, subtotal: rolls.reduce((a, b) => a + b, 0) }
      })
      return { type: 'dice.rolled', requestId: request.requestId, roll: { results: [{ terms }] } } as RoomEvent
    })
    const res = await runActionScript({ ...damageOptions(), mode: 'live', targets: [target], script: damageScript({ formula: '1d8+1d10+3', brutal: true, serrated: true }), sync: { submit, waitForEvent: waitForEvent as never }, roll: local })
    expect(res.trace[0].total).toBe(31)
    expect(requests.filter(req => req.type === 'dice.roll').map(req => req.payload?.modifier)).toEqual([3, 0])
    expect(local).not.toHaveBeenCalled()
    const failed = vi.fn().mockResolvedValueOnce({ type: 'dice.rolled', roll: { results: [{ terms: [{ sides: 8, count: 1, rolls: [8], notation: '1d8', subtotal: 8 }] }] } }).mockRejectedValue(new Error('timeout'))
    await expect(runActionScript({ ...damageOptions(), mode: 'live', targets: [target], script: damageScript({ brutal: true }), sync: { submit, waitForEvent: failed as never }, roll: local })).rejects.toThrow('timeout')
    expect(local).not.toHaveBeenCalled()
  })
  it('broadcasts a branch VFX only in live enabled rooms and keeps dry runs local', async () => {
    const state = room()
    state.automation = normalizeRoomAutomation({ mapVfxEnabled: true })
    state.map = { tokens: [{ id: 'hero-token', image: 'hero', name: 'Hero', labelColor: '#000000', x: 2, y: 3 }], strokes: [] }
    const script = { ...PLAYER_ACTION_PRESETS[0], body: [{ kind: 'if_else' as const, id: 'branch', condition: { kind: 'last_roll' as const, outcome: 'miss' as const }, thenBlocks: [{ kind: 'play_vfx' as const, id: 'fx', fxId: 'fireball' as const, anchor: 'map_point' as const, point: [7, 8] as [number, number], speed: 1.75 }] }] }
    const playVfx = vi.fn(() => true)
    const options = { script, actor: { kind: 'character' as const, name: 'Hero', tokenId: 'hero-token' }, room: state, sync: { submit: vi.fn(() => ''), playVfx } }
    const live = await runActionScript({ ...options, mode: 'live' })
    expect(live.trace.some(step => step.kind === 'play_vfx')).toBe(true)
    expect(playVfx).toHaveBeenCalledWith(expect.objectContaining({ fxId: 'fireball', speed: 1.75, anchors: { self: { kind: 'point', point: [7, 8] }, start: { kind: 'token', tokenId: 'hero-token' }, end: { kind: 'point', point: [7, 8] } } }))
    await runActionScript({ ...options, mode: 'dry_run' })
    expect(playVfx).toHaveBeenCalledTimes(1)
    state.automation.mapVfxEnabled = false
    await runActionScript({ ...options, mode: 'live' })
    expect(playVfx).toHaveBeenCalledTimes(1)
  })
  it('automatically marks enemy token HP at the damage threshold', async () => {
    const state = room()
    state.automation = normalizeRoomAutomation({ enabled: true, actionEditor: true, autoEnemyDamage: true })
    state.map = { tokens: [{ id: 'enemy-token', image: 'golem', name: '魔像', labelColor: '#000000', x: 5, y: 5, binding: { kind: 'enemy', enemyId: 'golem', enemyName: '魔像' }, enemyStatus: { hpMarked: 0, hpMax: 6, stressMarked: 0, stressMax: 3 } }], strokes: [] }
    const commands: unknown[] = []
    const script = { ...PLAYER_ACTION_PRESETS[0], body: [{ kind: 'deal_damage' as const, id: 'damage', formula: '12', damageType: 'magic' as const }] }
    const result = await runActionScript({ mode: 'live', script, actor: { kind: 'character', name: 'Hero' }, room: state, targets: [{ name: '魔像', actor: { kind: 'enemy', instanceId: 'golem', tokenId: 'enemy-token' }, defense: 10, thresholdMajor: 5, thresholdSevere: 10 }], sync: { submit(command) { commands.push(command); return '' } } })
    expect(result.trace[0].text).toContain('自动扣血')
    expect(commands).toContainEqual(expect.objectContaining({ type: 'room.batch', commands: expect.arrayContaining([expect.objectContaining({ type: 'map.token.update', patch: { enemyStatus: expect.objectContaining({ hpMarked: 3 }) } })]) }))
  })
  it('uses improvised advantage dice and experience bonus while spending hope once', async () => {
    const commands: unknown[] = []
    const script = { ...PLAYER_ACTION_PRESETS[0], body: [{ kind: 'roll_action_check' as const, id: 'roll', trait: 'agility' as const, advantage: 'disadvantage' as const, difficulty: 5 }] }
    await runActionScript({ mode: 'live', script, actor: { kind: 'character', name: 'Hero' }, room: room(), sync: { submit(command) { commands.push(command); return '' } }, getImprovised: () => ({ advantageCount: 2, experienceBonus: 5, experienceCount: 2 }), roll: () => 6 })
    expect(commands).toContainEqual(expect.objectContaining({ type: 'dice.roll', payload: expect.objectContaining({ modifier_mode: 'advantage', advantage_count: 2, modifier: 7 }) }))
    expect(commands).toContainEqual(expect.objectContaining({ type: 'room.batch', commands: expect.arrayContaining([expect.objectContaining({ type: 'character.adjustHope', delta: -1 })]) }))
  })
  it('uses the server result without rolling locally when live events are available', async () => {
    const script = { ...PLAYER_ACTION_PRESETS[0], body: [{
      kind: 'roll_action_check' as const, id: 'roll', trait: 'agility' as const, advantage: 'normal' as const, difficulty: 10,
    }] }
    const request = { mode: 'dual' as const, modifier_mode: 'normal' as const, repeat: 1, modifier: 2, dice: [] }
    const roll = vi.fn(() => 3)
    const waitForEvent = vi.fn(async () => ({
      type: 'dice.rolled' as const, requestId: 'live-roll', seq: 2,
      roll: {
        id: 'roll', created_at: new Date().toISOString(), actor_player_id: 'player', actor_name: 'Hero',
        normalized_formula: '2d12+2', request, mode: request.mode, modifier_mode: request.modifier_mode,
        results: [{ total: 15, critical: false, outcome: 'hope' as const, primary_rolls: [9, 4], terms: [] }],
      },
    }))
    const result = await runActionScript({
      mode: 'live', script, actor: { kind: 'character', name: 'Hero' }, room: room(), roll,
      sync: { submit: () => 'live-roll', waitForEvent: waitForEvent as never },
    })
    expect(roll).not.toHaveBeenCalled()
    expect(waitForEvent).toHaveBeenCalledOnce()
    expect(result.trace[0]).toMatchObject({ total: 15, outcome: 'hit' })
  })
  it('finishes a choice branch after map target confirmation, roll, and damage', async () => {
    const script = { ...PLAYER_ACTION_PRESETS[0], body: [{ kind: 'prompt_choice' as const, id: 'choice', title: '冰刺', skippable: true, options: [{ id: 'throw', label: '作为武器投射攻击', blocks: [
      { kind: 'select_targets' as const, id: 'pick', mode: 'single' as const, faction: 'enemy' as const, range: 'far' as const },
      { kind: 'roll_action_check' as const, id: 'roll', trait: 'agility' as const, advantage: 'normal' as const, difficulty: 'target_defense' as const },
      { kind: 'deal_damage' as const, id: 'damage', formula: '1d8', damageType: 'magic' as const },
    ] }] }] }
    let confirm!: (targets: Array<typeof target>) => void
    const selectTargets = vi.fn(() => new Promise<Array<typeof target>>(resolve => { confirm = resolve }))
    const command = vi.fn(() => '')
    let settled = false
    const pending = runActionScript({ mode: 'live', script, actor: { kind: 'character', name: 'Hero' }, room: room(), sync: { submit: command }, choose: () => 'throw', selectTargets, roll: () => 8 }).then(result => { settled = true; return result })
    await vi.waitFor(() => expect(selectTargets).toHaveBeenCalledOnce())
    expect(settled).toBe(false)
    confirm([{ ...target, name: '敌人' }])
    const result = await pending
    expect(settled).toBe(true)
    expect(result.trace.map(step => step.kind)).toEqual(expect.arrayContaining(['select_targets', 'roll_action_check', 'deal_damage']))
    expect(command).toHaveBeenCalledWith(expect.objectContaining({ type: 'dice.roll' }))
  })
  it('waits for targets inside a choice and stops cleanly when selection is cancelled', async () => {
    const script = { ...PLAYER_ACTION_PRESETS[0], body: [{ kind: 'prompt_choice' as const, id: 'choice', title: '释放混沌', skippable: true, options: [{ id: 'fire', label: '发射', blocks: [
      { kind: 'select_targets' as const, id: 'pick', mode: 'single' as const, faction: 'enemy' as const, range: 'far' as const },
      { kind: 'roll_action_check' as const, id: 'roll', trait: 'agility' as const, advantage: 'normal' as const, difficulty: 'target_defense' as const },
    ] }] }] }
    const selected = { ...target, name: '僵尸', actor: { kind: 'enemy' as const, instanceId: 'zombie' } }
    const roll = vi.fn(() => 8)
    const selectTargets = vi.fn(async () => [selected])
    const options = { mode: 'live' as const, script, actor: { kind: 'character' as const, name: 'Hero' }, room: room(), sync: { submit: vi.fn(() => '') }, choose: () => 'fire', roll }
    const result = await runActionScript({ ...options, selectTargets })
    expect(selectTargets).toHaveBeenCalledOnce()
    expect(result.targets).toEqual([selected])
    expect(result.trace.some(step => step.kind === 'roll_action_check' && (step.outcome === 'hit' || step.outcome === 'critical'))).toBe(true)
    const cancelledRoll = vi.fn(() => 8)
    const cancelled = await runActionScript({ ...options, roll: cancelledRoll, selectTargets: async () => null })
    expect(cancelled.aborted).toBe(true)
    expect(cancelled.trace.some(step => step.kind === 'roll_action_check')).toBe(false)
    expect(cancelledRoll).not.toHaveBeenCalled()
  })
  it.each([
    ['d8+2', 6], ['d10 物理', 4], ['1d6+1 (phy)', 5], ['敏捷：1d8＋2 物理', 6],
    ['灵巧：d6 + 1d4 － 1（魔法）', 7], ['4', 4], ['0d8+3', 3], ['', 4], ['无法解析', 4],
  ])('uses weapon damage formula %s or falls back to the block', async (weapon, expected) => {
    const state = room()
    state.characters[0].primaryWeaponDamage = weapon
    const script = { ...PLAYER_ACTION_PRESETS[0], body: [{ kind: 'deal_damage' as const, id: 'damage', formula: '1d8', useWeapon: 'primary' as const, damageType: 'physical' as const }] }
    const result = await runActionScript({ mode: 'dry_run', script, actor: { kind: 'character', name: 'Hero' }, room: state, targets: [target], roll: () => 4 })
    expect(result.trace[0].total).toBe(expected)
  })
  it('resolves stat values with a floor and skips optional choices', async () => {
    expect(resolveDynamicInt({kind:'stat',stat:'agility',min:1},character,2,12)).toMatchObject({value:2})
    expect(resolveDynamicInt({kind:'stat',stat:'spellcast',offset:-2,min:1},character,0,99).value).toBe(1)
    const script={...PLAYER_ACTION_PRESETS[0],body:[{kind:'prompt_choice' as const,id:'choice',title:'追加',skippable:true,options:[{id:'yes',label:'执行',blocks:[{kind:'broadcast_log' as const,id:'log',text:'应跳过'}]}]},{kind:'broadcast_log' as const,id:'next',text:'继续'}]}
    const result=await runActionScript({mode:'dry_run',script,actor:{kind:'character',name:'Hero'},room:room(),choose:()=> '__skip__'})
    expect(result.trace.map(step=>step.text)).toEqual(['跳过：追加','继续'])
  })
  it('clamps a dynamic clock to the backend creation range', async () => {
    const state=room(); state.characters[0].attributes.agility='-2'
    const commands:unknown[]=[]
    const result=await runActionScript({mode:'live',script:{...PLAYER_ACTION_PRESETS[0],body:[{kind:'adjust_clock',id:'clock',clockName:'飞行',mode:'create',max:{kind:'stat',stat:'agility',min:1}}]},actor:{kind:'character',name:'Hero'},room:state,sync:{submit(command){commands.push(command);return 'id'}}})
    expect(result.trace[0].text).toContain('共 2 格')
    expect(result.trace[0].text).toContain('按保底或上限取 2')
    expect(commands).toEqual([expect.objectContaining({type:'room.batch',commands:expect.arrayContaining([expect.objectContaining({type:'clock.create',max:2})])})])
  })
  it('formats deal_damage trace concisely for zero, single, equal-multi, and unequal-multi targets while filtering room summary', async () => {
    const state = room()
    state.automation = { ...state.automation!, statusAutomationEnabled: true }
    state.characters.push({ ...structuredClone(character), name: 'Other' })
    state.statuses = [{ id: 'v', actorKey: 'pc:Hero', statusId: 'vulnerable', label: '脆弱', polarity: 'debuff', stacks: 1, visibility: 'public', expiresOn: 'manual', effects: [{ kind: 'resistance_magic' }] }]
    const script = { ...PLAYER_ACTION_PRESETS[0], body: [{ kind: 'deal_damage' as const, id: 'damage', formula: '1d8', damageType: 'magic' as const, conditionalBonuses: [{ id: 'extra', formula: '1d8', condition: { kind: 'has_status' as const, target: 'target' as const, statusId: 'vulnerable' }, label: '脆弱增伤' }] }] }

    // Hero gets +4 bonus (8) halved by resistance -> 4; Other takes 4 -> equal multi-target
    const equalResult = await runActionScript({ mode: 'dry_run', script, actor: { kind: 'character', name: 'Hero' }, room: state, targets: [{ ...target, name: 'Hero' }, { ...target, name: 'Other' }], roll: () => 4 })
    expect(equalResult.trace[0].text).toBe('对 Hero、Other 各造成 4 点魔法伤害')

    // Unequal multi-target (Hero has vulnerable without resistance -> 8; Other -> 4)
    state.statuses = [{ id: 'v', actorKey: 'pc:Hero', statusId: 'vulnerable', label: '脆弱', polarity: 'debuff', stacks: 1, visibility: 'public', expiresOn: 'manual' }]
    const unequalResult = await runActionScript({ mode: 'dry_run', script, actor: { kind: 'character', name: 'Hero' }, room: state, targets: [{ ...target, name: 'Hero' }, { ...target, name: 'Other' }], roll: () => 4 })
    expect(unequalResult.trace[0].text).toBe('对 Hero 造成 8 点、Other 造成 4 点魔法伤害')

    // Single target and no target
    const singleResult = await runActionScript({ mode: 'dry_run', script: { ...PLAYER_ACTION_PRESETS[0], body: [{ kind: 'deal_damage' as const, id: 'd', formula: '2d8', damageType: 'physical' as const }] }, actor: { kind: 'character', name: 'Hero' }, room: state, targets: [{ ...target, name: '僵尸' }], roll: () => 8 })
    expect(singleResult.trace[0].text).toBe('对 僵尸 造成 16 点物理伤害')
    expect(singleResult.trace[0].total).toBe(16)

    const noTargetResult = await runActionScript({ mode: 'dry_run', script: { ...PLAYER_ACTION_PRESETS[0], body: [{ kind: 'deal_damage' as const, id: 'd', formula: '2d8', damageType: 'physical' as const }] }, actor: { kind: 'character', name: 'Hero' }, room: state, targets: [], roll: () => 8 })
    expect(noTargetResult.trace[0].text).toBe('造成 16 点物理伤害')

    // Room summary omits select_targets and if_else internal steps
    const fullResult = await runActionScript({ mode: 'dry_run', script: PLAYER_ACTION_PRESETS[0], actor: { kind: 'character', name: 'Hero' }, room: state, mockTarget: { ...target, name: '僵尸' }, roll: () => 6 })
    const summary = formatActionRoomSummary(fullResult.trace)
    expect(summary).not.toContain('选择 ')
    expect(summary).not.toContain('条件判断')
    expect(summary).toContain('动作检定')
    expect(summary).toContain('对 僵尸 造成')
    expect(summary).not.toContain('基础 ')
    expect(formatActionRoomSummary([{ blockId: 's1', kind: 'select_targets', text: '选择 1 个目标' }, { blockId: 'i1', kind: 'if_else', text: '条件判断：满足' }])).toBe('已执行')
  })
  it('moves targets to a range boundary without reversing the direction', async () => {
    const state=room(); state.map={tokens:[{id:'self',image:'warrior',name:'Hero',labelColor:'#fff',x:10,y:10},{id:'near',image:'golem',name:'Near',labelColor:'#fff',x:12,y:10},{id:'far',image:'golem',name:'Far',labelColor:'#fff',x:18,y:10}],strokes:[]}
    const script={...PLAYER_ACTION_PRESETS[0],body:[{kind:'move_token' as const,id:'move',target:'targets' as const,direction:'pull' as const,distanceMode:'to_range' as const,targetRange:'melee' as const}]}
    const result=await runActionScript({mode:'dry_run',script,actor:{kind:'character',name:'Hero',tokenId:'self'},room:state,targets:[{...target,name:'Near',actor:{kind:'enemy',instanceId:'near',tokenId:'near'}},{...target,name:'Far',actor:{kind:'enemy',instanceId:'far',tokenId:'far'}}]})
    expect(result.mapTokens?.find(token=>token.id==='near')?.x).toBe(11)
    expect(result.mapTokens?.find(token=>token.id==='far')?.x).toBeGreaterThanOrEqual(12)
  })
  it('runs whirlwind in dry run without touching room', async () => {
    const state=room()
    const result=await runActionScript({mode:'dry_run',script:PLAYER_ACTION_PRESETS[1],actor:{kind:'character',name:'Hero'},room:state,mockTarget:target,roll:()=>6})
    expect(result.trace.some(step=>step.kind==='deal_damage')).toBe(true)
    expect(result.trace.map(step => step.text).join('\n')).not.toMatch(/\b(hit|miss|critical|physical|magic|hope|fear|knockback|pull|if_else|remove_status|adjust_clock)\b/)
    expect(result.undo).toContainEqual({name:'Hero',resource:'hope',delta:1})
    expect(state.characters[0].resources.hope).toBe(3)
  })
  it('runs mending touch choice and records undo', async () => {
    const state=room(); state.characters[0].resources.hp[0]=true
    const result=await runActionScript({mode:'dry_run',script:PLAYER_ACTION_PRESETS[2],actor:{kind:'character',name:'Hero'},room:state,mockTarget:target,choose:()=> 'hp'})
    expect(result.undo.some(item=>item.resource==='hp'&&item.delta===1)).toBe(true)
  })
  it('applies vulnerable when target lacks status', async () => {
    const result=await runActionScript({mode:'dry_run',script:PLAYER_ACTION_PRESETS[4],actor:{kind:'character',name:'Hero'},room:room(),mockTarget:target})
    expect(result.statuses.some(status=>status.statusId==='vulnerable')).toBe(true)
  })
  it('submits live commands with empty dice array for dual roll_action_check', async () => {
    const commands: unknown[]=[]
    await runActionScript({mode:'live',script:PLAYER_ACTION_PRESETS[1],actor:{kind:'character',name:'Hero'},room:room(),mockTarget:target,roll:()=>6,sync:{submit(command){commands.push(command);return 'id'}}})
    expect(commands).toEqual(expect.arrayContaining([
      expect.objectContaining({type:'room.batch',commands:expect.arrayContaining([expect.objectContaining({type:'character.adjustHope'})])}),
      expect.objectContaining({type:'dice.roll',payload:expect.objectContaining({mode:'dual',dice:[]})}),
    ]))
  })
  it('applies a compound event once and keeps its inner state changes', () => {
    const state=room()
    const next=applyRoomEvent(state,{type:'room.batched',seq:2,requestId:'batch',events:[
      {type:'character.actionsChanged',seq:2,requestId:'actions',name:'Hero',generation:1,actions:PLAYER_ACTION_PRESETS},
      {type:'status.changed',seq:2,requestId:'status',statuses:[{id:'vuln',actorKey:'pc:Hero',statusId:'vulnerable',label:'脆弱',polarity:'debuff',stacks:1,visibility:'public',expiresOn:'manual'}]},
    ]})
    expect(next.seq).toBe(2)
    expect(next.characterActions?.Hero).toHaveLength(6)
    expect(next.statuses?.[0].statusId).toBe('vulnerable')
  })
  it('moves a bound target token by map cells', async () => {
    const state=room(); state.map={tokens:[{id:'self',image:'warrior',name:'Hero',labelColor:'#ffffff',x:10,y:10},{id:'enemy',image:'golem',name:'Golem',labelColor:'#ffffff',x:12,y:10}],strokes:[]}
    const script={...PLAYER_ACTION_PRESETS[5],body:[{kind:'move_token' as const,id:'move',target:'targets' as const,direction:'knockback' as const,cells:2}]}
    const result=await runActionScript({mode:'dry_run',script,actor:{kind:'character',name:'Hero',tokenId:'self'},room:state,targets:[{name:'Golem',actor:{kind:'enemy',instanceId:'golem',tokenId:'enemy'},defense:10,thresholdMajor:5,thresholdSevere:10}]})
    expect(result.trace[0].kind).toBe('move_token')
    expect(result.trace[0].text).toBe('击退 2 格')
    expect(state.map.tokens[1].x).toBe(12)
  })
  it('deletes the existing room clock through the room batch', async () => {
    const state=room(); state.clocks=[{id:'clock-1',name:'援军',value:2,max:4}]
    const commands: Array<{type:string;commands?: Array<{type:string;id:string}>}>=[]
    await runActionScript({mode:'live',script:{...PLAYER_ACTION_PRESETS[5],body:[{kind:'adjust_clock',id:'clock',clockName:'援军',mode:'delete'}]},actor:{kind:'character',name:'Hero'},room:state,sync:{submit(command){commands.push(command as typeof commands[number]);return 'id'}}})
    expect(commands[0].commands).toContainEqual({type:'clock.delete',id:'clock-1'})
  })
  it('moves every matching token in range by faction and uses normalized knockback', async () => {
    const state=room(); state.map={tokens:[
      {id:'self',image:'warrior',name:'Hero',labelColor:'#ffffff',x:10,y:10,binding:{kind:'character',characterName:'Hero'}},
      {id:'ally',image:'warrior',name:'Ally',labelColor:'#ffffff',x:12,y:10,binding:{kind:'character',characterName:'Ally'}},
      {id:'enemy',image:'golem',name:'Enemy',labelColor:'#ffffff',x:13,y:14,binding:{kind:'enemy',enemyId:'e1',enemyName:'Enemy'}},
      {id:'unbound',image:'golem',name:'Unbound',labelColor:'#ffffff',x:11,y:12},
      {id:'far',image:'golem',name:'Far',labelColor:'#ffffff',x:30,y:30},
    ],strokes:[]}
    for (const [faction, ids] of [['all',['ally','enemy','unbound']],['ally',['ally']],['enemy',['enemy','unbound']]] as const) {
      const moves: Array<{id:string;patch:{x:number;y:number}}>=[]
      await runActionScript({mode:'live',script:{...PLAYER_ACTION_PRESETS[5],body:[{kind:'move_token',id:'move',target:'area',direction:'knockback',cells:2,range:'close',faction}]},actor:{kind:'character',name:'Hero',tokenId:'self'},room:state,sync:{submit(command){const batch=command as {commands?: Array<{type:string;id:string;patch:{x:number;y:number}}>};moves.push(...(batch.commands??[]).filter(c=>c.type==='map.token.update'));return 'id'}}})
      expect(moves.map(move=>move.id).sort()).toEqual([...ids].sort())
      if(faction==='all') expect(moves.find(move=>move.id==='enemy')?.patch).toEqual({x:14,y:16})
    }
  })
  it('pulls toward the source without crossing or overlapping it', async () => {
    const state=room(); state.map={tokens:[
      {id:'self',image:'warrior',name:'Hero',labelColor:'#ffffff',x:10,y:10,size:2},
      {id:'enemy',image:'golem',name:'Enemy',labelColor:'#ffffff',x:15,y:10,size:2},
    ],strokes:[]}
    const moves: Array<{patch:{x:number;y:number}}>=[]
    await runActionScript({mode:'live',script:{...PLAYER_ACTION_PRESETS[5],body:[{kind:'move_token',id:'move',target:'targets',direction:'pull',cells:30}]},actor:{kind:'character',name:'Hero',tokenId:'self'},room:state,targets:[{name:'Enemy',actor:{kind:'enemy',instanceId:'e1',tokenId:'enemy'},defense:10,thresholdMajor:5,thresholdSevere:10}],sync:{submit(command){const batch=command as {commands?: Array<{type:string;patch:{x:number;y:number}}>};moves.push(...(batch.commands??[]).filter(c=>c.type==='map.token.update'));return 'id'}}})
    expect(moves[0].patch).toEqual({x:12,y:10})
  })
  it('stops at collisions or passes through to the nearest free destination', async () => {
    const state=room(); state.map={tokens:[
      {id:'self',image:'warrior',name:'Hero',labelColor:'#ffffff',x:5,y:10,binding:{kind:'character',characterName:'Hero'}},
      {id:'target',image:'golem',name:'Target',labelColor:'#ffffff',x:7,y:10,binding:{kind:'enemy',enemyId:'target',enemyName:'Target'}},
      {id:'blocker',image:'warrior',name:'Blocker',labelColor:'#ffffff',x:9,y:10,binding:{kind:'character',characterName:'Blocker'}},
      {id:'end',image:'warrior',name:'End',labelColor:'#ffffff',x:12,y:10,binding:{kind:'character',characterName:'End'}},
    ],strokes:[]}
    for(const [collision, expectedX] of [['stop',8],['pass_through',11]] as const) {
      const moves: Array<{id:string;patch:{x:number;y:number}}>=[]
      await runActionScript({mode:'live',script:{...PLAYER_ACTION_PRESETS[5],body:[{kind:'move_token',id:'move',target:'area',direction:'knockback',range:'close',faction:'enemy',collision}]},actor:{kind:'character',name:'Hero',tokenId:'self'},room:state,sync:{submit(command){const batch=command as {commands?: Array<{type:string;id:string;patch:{x:number;y:number}}>};moves.push(...(batch.commands??[]).filter(c=>c.type==='map.token.update'));return 'id'}}})
      expect(moves).toEqual([{type:'map.token.update',id:'target',patch:{x:expectedX,y:10}}])
    }
  })
  it('pulls area targets to the source edge in near-to-far order', async () => {
    const state=room(); state.map={tokens:[
      {id:'self',image:'warrior',name:'Hero',labelColor:'#ffffff',x:10,y:10},
      {id:'near',image:'golem',name:'Near',labelColor:'#ffffff',x:13,y:10},
      {id:'far',image:'golem',name:'Far',labelColor:'#ffffff',x:16,y:10},
    ],strokes:[]}
    const moves: Array<{id:string;patch:{x:number;y:number}}>=[]
    await runActionScript({mode:'live',script:{...PLAYER_ACTION_PRESETS[5],body:[{kind:'move_token',id:'move',target:'area',direction:'pull',range:'far',collision:'pass_through'}]},actor:{kind:'character',name:'Hero',tokenId:'self'},room:state,sync:{submit(command){const batch=command as {commands?: Array<{type:string;id:string;patch:{x:number;y:number}}>};moves.push(...(batch.commands??[]).filter(c=>c.type==='map.token.update'));return 'id'}}})
    expect(moves.map(move=>move.id)).toEqual(['near','far'])
    expect(moves[0].patch).toEqual({x:11,y:10})
    expect(moves[1].patch).toEqual({x:12,y:10})
  })
  it('expands area_around_target to primary plus matching faction tokens within aoeRadius and respects mapSize', async () => {
    const state = room()
    state.map = {
      tokens: [
        { id: 'self', image: 'warrior', name: 'Hero', labelColor: '#004BD6', x: 3, y: 3, binding: { kind: 'character', characterName: 'Hero' } },
        { id: 'e1', image: 'golem', name: '哥布林1', labelColor: '#E6332A', x: 4, y: 3, binding: { kind: 'enemy', enemyId: 'e1', enemyName: '哥布林1' } },
        { id: 'e2', image: 'golem', name: '哥布林2', labelColor: '#E6332A', x: 6, y: 3, binding: { kind: 'enemy', enemyId: 'e2', enemyName: '哥布林2' } },
        { id: 'ally', image: 'seraph', name: '友方', labelColor: '#15803D', x: 4, y: 4, binding: { kind: 'character', characterName: '友方' } },
      ],
      strokes: [],
    }
    const script = {
      ...PLAYER_ACTION_PRESETS[5],
      body: [
        { kind: 'select_targets' as const, id: 'sel', mode: 'area_around_target' as const, faction: 'enemy' as const, range: 'far' as const, aoeRadius: 'very_close' as const },
        { kind: 'move_token' as const, id: 'push', target: 'targets' as const, direction: 'knockback' as const, cells: 5 },
      ],
    }
    const result = await runActionScript({
      mode: 'dry_run',
      script,
      actor: { kind: 'character', name: 'Hero', tokenId: 'self' },
      room: state,
      targets: [{ name: '哥布林1', actor: { kind: 'enemy', instanceId: 'e1', tokenId: 'e1' }, defense: 10, thresholdMajor: 5, thresholdSevere: 10 }],
      mapSize: 7,
    })
    expect(result.targets.map(t => t.name)).toEqual(['哥布林1', '哥布林2'])
    expect(result.mapTokens?.find(t => t.id === 'e1')?.x).toBe(5)
    expect(result.mapTokens?.find(t => t.id === 'e2')?.x).toBe(6)
  })
  it('does not trigger move_token inside if_else(hit) when roll_action_check misses in dry_run or live', async () => {
    const state = room()
    state.map = {
      tokens: [
        { id: 'self', image: 'warrior', name: 'Hero', labelColor: '#004BD6', x: 3, y: 3, binding: { kind: 'character', characterName: 'Hero' } },
        { id: 'e1', image: 'golem', name: '木桩敌1', labelColor: '#E6332A', x: 4, y: 3, binding: { kind: 'enemy', enemyId: 'e1', enemyName: '木桩敌1' } },
      ],
      strokes: [],
    }
    const script = {
      ...PLAYER_ACTION_PRESETS[5],
      name: '护身爆发',
      body: [
        { kind: 'select_targets' as const, id: 'sel', mode: 'area_around_self' as const, faction: 'enemy' as const, range: 'melee' as const },
        { kind: 'roll_action_check' as const, id: 'roll', trait: 'spellcast' as const, advantage: 'normal' as const, difficulty: 'target_defense' as const },
        {
          kind: 'if_else' as const,
          id: 'ifhit',
          condition: { kind: 'last_roll' as const, outcome: 'hit' as const },
          thenBlocks: [
            { kind: 'move_token' as const, id: 'push', target: 'area' as const, direction: 'knockback' as const, range: 'far' as const, faction: 'enemy' as const },
            { kind: 'deal_damage' as const, id: 'dmg', formula: '1d8+3', damageType: 'magic' as const },
          ],
        },
      ],
    }
    const rolls = [2, 3]
    let rollIdx = 0
    const dryResult = await runActionScript({
      mode: 'dry_run',
      script,
      actor: { kind: 'character', name: 'Hero', tokenId: 'self' },
      room: state,
      targets: [{ name: '木桩敌1', actor: { kind: 'enemy', instanceId: 'e1', tokenId: 'e1' }, defense: 14, thresholdMajor: 7, thresholdSevere: 14 }],
      roll: () => rolls[rollIdx++ % rolls.length],
      mapSize: 7,
    })
    expect(dryResult.trace.some(s => s.kind === 'move_token')).toBe(false)
    expect(dryResult.mapTokens?.find(t => t.id === 'e1')).toMatchObject({ x: 4, y: 3 })

    const liveMoves: unknown[] = []
    rollIdx = 0
    await runActionScript({
      mode: 'live',
      script,
      actor: { kind: 'character', name: 'Hero', tokenId: 'self' },
      room: state,
      targets: [{ name: '木桩敌1', actor: { kind: 'enemy', instanceId: 'e1', tokenId: 'e1' }, defense: 14, thresholdMajor: 7, thresholdSevere: 14 }],
      roll: () => rolls[rollIdx++ % rolls.length],
      sync: {
        submit(command) {
          const batch = command as { commands?: Array<{ type: string }> }
          liveMoves.push(...(batch.commands ?? []).filter(c => c.type === 'map.token.update'))
          return 'req'
        },
      },
    })
    expect(liveMoves).toHaveLength(0)
  })
  it('blocks move_token for tokens with prevent_movement status in both dry_run and live', async () => {
    const state = room()
    state.automation = { ...state.automation!, statusAutomationEnabled: true }
    state.map = {
      tokens: [
        { id: 'self', image: 'warrior', name: 'Hero', labelColor: '#004BD6', x: 3, y: 3, binding: { kind: 'character', characterName: 'Hero' } },
        { id: 'e1', image: 'golem', name: '木桩敌1', labelColor: '#E6332A', x: 4, y: 3, binding: { kind: 'enemy', enemyId: 'e1', enemyName: '木桩敌1' } },
      ],
      strokes: [],
    }
    state.statuses = [
      { id: 'rest-1', actorKey: 'enemy:e1', statusId: 'restrained', label: '束缚', polarity: 'debuff', stacks: 1, visibility: 'public', expiresOn: 'manual', effects: [{ kind: 'prevent_movement' }] },
    ]
    const script = {
      ...PLAYER_ACTION_PRESETS[5],
      body: [{ kind: 'move_token' as const, id: 'push', target: 'area' as const, direction: 'knockback' as const, range: 'close' as const, faction: 'enemy' as const }],
    }
    const dryResult = await runActionScript({
      mode: 'dry_run',
      script,
      actor: { kind: 'character', name: 'Hero', tokenId: 'self' },
      room: state,
      mapSize: 7,
    })
    expect(dryResult.mapTokens?.find(t => t.id === 'e1')).toMatchObject({ x: 4, y: 3 })

    const liveMoves: unknown[] = []
    await runActionScript({
      mode: 'live',
      script,
      actor: { kind: 'character', name: 'Hero', tokenId: 'self' },
      room: state,
      sync: {
        submit(command) {
          const batch = command as { commands?: Array<{ type: string }> }
          liveMoves.push(...(batch.commands ?? []).filter(c => c.type === 'map.token.update'))
          return 'req'
        },
      },
    })
    expect(liveMoves).toHaveLength(0)
  })
  it('simulates reaction rolls in dry_run to branch on both reaction_fail and reaction_success', async () => {
    const script = {
      ...PLAYER_ACTION_PRESETS[5],
      body: [
        { kind: 'request_reaction_roll' as const, id: 'react', trait: 'agility' as const, difficulty: 13 },
        {
          kind: 'if_else' as const,
          id: 'branch',
          condition: { kind: 'last_roll' as const, outcome: 'reaction_fail' as const },
          thenBlocks: [{ kind: 'deal_damage' as const, id: 'full', formula: '1d10', damageType: 'magic' as const }],
          elseBlocks: [{ kind: 'deal_damage' as const, id: 'half', formula: '1d10', damageType: 'magic' as const, halfDamage: true }],
        },
      ],
    }
    const failSeq = [3, 5, 4]
    let fIdx = 0
    const failRes = await runActionScript({ mode: 'dry_run', script, actor: { kind: 'character', name: 'Hero' }, room: room(), mockTarget: { name: '哥布林', defense: 10, thresholdMajor: 5, thresholdSevere: 10 }, roll: () => failSeq[fIdx++ % failSeq.length] })
    expect(failRes.trace[0].outcome).toBe('reaction_fail')
    expect(failRes.trace[0].text).toContain('反应检定失败')
    expect(failRes.trace.find(s => s.blockId === 'full')?.total).toBe(4)

    const okSeq = [7, 8, 8]
    let oIdx = 0
    const okRes = await runActionScript({ mode: 'dry_run', script, actor: { kind: 'character', name: 'Hero' }, room: room(), mockTarget: { name: '哥布林', defense: 10, thresholdMajor: 5, thresholdSevere: 10 }, roll: () => okSeq[oIdx++ % okSeq.length] })
    expect(okRes.trace[0].outcome).toBe('reaction_success')
    expect(okRes.trace.find(s => s.blockId === 'half')?.total).toBe(4)
  })
  it('collects area_around_self tokens from map and truncates single target selection to 1', async () => {
    const state = room()
    state.map = {
      tokens: [
        { id: 'self', image: 'warrior', name: 'Hero', labelColor: '#004BD6', x: 3, y: 3, binding: { kind: 'character', characterName: 'Hero' } },
        { id: 'e1', image: 'golem', name: '近战敌1', labelColor: '#E6332A', x: 4, y: 3, binding: { kind: 'enemy', enemyId: 'e1', enemyName: '近战敌1' } },
        { id: 'e2', image: 'golem', name: '远方敌2', labelColor: '#E6332A', x: 10, y: 10, binding: { kind: 'enemy', enemyId: 'e2', enemyName: '远方敌2' } },
        { id: 'ally', image: 'seraph', name: '友方', labelColor: '#15803D', x: 3, y: 4, binding: { kind: 'character', characterName: '友方' } },
      ],
      strokes: [],
    }
    const aoeRes = await runActionScript({
      mode: 'dry_run',
      script: { ...PLAYER_ACTION_PRESETS[5], body: [{ kind: 'select_targets', id: 'sel', mode: 'area_around_self', faction: 'enemy', range: 'melee' }] },
      actor: { kind: 'character', name: 'Hero', tokenId: 'self' },
      room: state,
    })
    expect(aoeRes.targets.map(t => t.name)).toEqual(['近战敌1'])

    const singleRes = await runActionScript({
      mode: 'dry_run',
      script: { ...PLAYER_ACTION_PRESETS[5], body: [{ kind: 'select_targets', id: 'sel', mode: 'single', faction: 'enemy', range: 'far' }] },
      actor: { kind: 'character', name: 'Hero', tokenId: 'self' },
      room: state,
      targets: [
        { name: '友方', actor: { kind: 'character', name: '友方', tokenId: 'ally' }, defense: 10, thresholdMajor: 5, thresholdSevere: 10 },
        { name: '近战敌1', actor: { kind: 'enemy', instanceId: 'e1', tokenId: 'e1' }, defense: 11, thresholdMajor: 5, thresholdSevere: 10 },
        { name: '远方敌2', actor: { kind: 'enemy', instanceId: 'e2', tokenId: 'e2' }, defense: 15, thresholdMajor: 5, thresholdSevere: 10 },
      ],
    })
    expect(singleRes.targets.map(t => t.name)).toEqual(['近战敌1'])
  })
  it('checks AoE defense per target, scopes if_else(hit), and writes enemy token stress/hp', async () => {
    const state = room()
    state.map = {
      tokens: [
        { id: 'self', image: 'warrior', name: 'Hero', labelColor: '#004BD6', x: 3, y: 3, binding: { kind: 'character', characterName: 'Hero' } },
        { id: 'e1', image: 'golem', name: '矮怪', labelColor: '#E6332A', x: 4, y: 3, binding: { kind: 'enemy', enemyId: 'e1', enemyName: '矮怪' }, enemyStatus: { hpMarked: 0, hpMax: 6, stressMarked: 1, stressMax: 2 } },
        { id: 'e2', image: 'golem', name: '石像', labelColor: '#E6332A', x: 3, y: 4, binding: { kind: 'enemy', enemyId: 'e2', enemyName: '石像' }, enemyStatus: { hpMarked: 0, hpMax: 6, stressMarked: 0, stressMax: 3 } },
      ],
      strokes: [],
    }
    const script = {
      ...PLAYER_ACTION_PRESETS[5],
      body: [
        { kind: 'select_targets' as const, id: 'sel', mode: 'area_around_self' as const, faction: 'enemy' as const, range: 'melee' as const },
        { kind: 'roll_action_check' as const, id: 'roll', trait: 'spellcast' as const, advantage: 'normal' as const, difficulty: 'target_defense' as const },
        {
          kind: 'if_else' as const,
          id: 'ifhit',
          condition: { kind: 'last_roll' as const, outcome: 'hit' as const },
          thenBlocks: [{ kind: 'modify_resource' as const, id: 'st', target: 'targets' as const, resource: 'stress' as const, mode: 'mark' as const, amount: 2 }],
          elseBlocks: [{ kind: 'broadcast_log' as const, id: 'misslog', text: '全员闪避' }],
        },
      ],
    }
    const preTargets = [
      { name: '矮怪', actor: { kind: 'enemy' as const, instanceId: 'e1', tokenId: 'e1' }, defense: 11, thresholdMajor: 5, thresholdSevere: 10 },
      { name: '石像', actor: { kind: 'enemy' as const, instanceId: 'e2', tokenId: 'e2' }, defense: 15, thresholdMajor: 5, thresholdSevere: 10 },
    ]
    // a=6, b=7 -> total 13 -> hits 矮怪(11), misses 石像(15); 矮怪 stress 1+2 overflows 1 into hp
    const rolls = [6, 7]
    let i = 0
    const liveUpdates: unknown[] = []
    const hitRes = await runActionScript({
      mode: 'live',
      script,
      actor: { kind: 'character', name: 'Hero', tokenId: 'self' },
      room: state,
      targets: preTargets,
      roll: () => rolls[i++ % rolls.length],
      sync: {
        submit(command) {
          const batch = command as { commands?: Array<{ type: string }> }
          if (batch.commands) liveUpdates.push(...batch.commands.filter(c => c.type === 'map.token.update'))
          return 'id'
        },
      },
    })
    expect(hitRes.trace[1].text).toContain('命中 1/2：矮怪；未中：石像(难度15)')
    expect(hitRes.mapTokens?.find(t => t.id === 'e1')?.enemyStatus).toEqual({ hpMarked: 1, hpMax: 6, stressMarked: 2, stressMax: 2 })
    expect(hitRes.mapTokens?.find(t => t.id === 'e2')?.enemyStatus).toEqual({ hpMarked: 0, hpMax: 6, stressMarked: 0, stressMax: 3 })
    expect(liveUpdates).toHaveLength(1)

    // Total 9 -> misses both -> elseBlocks
    const missRolls = [4, 5]
    i = 0
    const missRes = await runActionScript({ mode: 'dry_run', script, actor: { kind: 'character', name: 'Hero', tokenId: 'self' }, room: state, targets: preTargets, roll: () => missRolls[i++ % missRolls.length] })
    expect(missRes.trace.some(s => s.text === '全员闪避')).toBe(true)
  })
  it('damages only AoE hits by default while preserving miss-branch half damage', async () => {
    const state = room()
    const targets = [
      { name: '矮怪', actor: { kind: 'enemy' as const, instanceId: 'e1' }, defense: 11, thresholdMajor: 5, thresholdSevere: 10 },
      { name: '石像', actor: { kind: 'enemy' as const, instanceId: 'e2' }, defense: 15, thresholdMajor: 5, thresholdSevere: 10 },
    ]
    const script = { ...PLAYER_ACTION_PRESETS[5], body: [
      { kind: 'roll_action_check' as const, id: 'roll', trait: 'spellcast' as const, advantage: 'normal' as const, difficulty: 'target_defense' as const },
      { kind: 'deal_damage' as const, id: 'damage', formula: '1d8', damageType: 'magic' as const },
    ] }
    const rolls = [6, 7, 8]
    let index = 0
    const result = await runActionScript({ mode: 'dry_run', script, actor: { kind: 'character', name: 'Hero' }, room: state, targets, roll: () => rolls[index++ % rolls.length] })
    expect(result.trace[1].text).toContain('矮怪')
    expect(result.trace[1].text).not.toContain('石像')
    const missScript = { ...script, body: [script.body[0], { kind: 'if_else' as const, id: 'branch', condition: { kind: 'last_roll' as const, outcome: 'hit' as const }, thenBlocks: [], elseBlocks: [{ kind: 'deal_damage' as const, id: 'half', formula: '1d8', damageType: 'magic' as const, halfDamage: true }] }] }
    index = 0
    const miss = await runActionScript({ mode: 'dry_run', script: missScript, actor: { kind: 'character', name: 'Hero' }, room: state, targets, roll: () => [4, 5, 8][index++ % 3] })
    expect(miss.trace.at(-1)?.text).toContain('石像')
  })
  it('moves self toward target and scales deal_damage by scaleByStat', async () => {
    const state = room()
    state.characters[0].attributes.knowledge = '3'
    state.characters[0].spellcastTrait = 'knowledge'
    state.map = {
      tokens: [
        { id: 'self', image: 'warrior', name: 'Hero', labelColor: '#004BD6', x: 2, y: 2, binding: { kind: 'character', characterName: 'Hero' } },
        { id: 'e1', image: 'golem', name: 'Enemy', labelColor: '#E6332A', x: 7, y: 2, binding: { kind: 'enemy', enemyId: 'e1', enemyName: 'Enemy' } },
      ],
      strokes: [],
    }
    const script = {
      ...PLAYER_ACTION_PRESETS[5],
      body: [
        { kind: 'move_token' as const, id: 'dash', target: 'self' as const, direction: 'pull' as const, distanceMode: 'to_range' as const, targetRange: 'melee' as const },
        { kind: 'deal_damage' as const, id: 'dmg', formula: '1d8+3', scaleByStat: 'spellcast' as const, damageType: 'magic' as const },
      ],
    }
    const res = await runActionScript({
      mode: 'dry_run',
      script,
      actor: { kind: 'character', name: 'Hero', tokenId: 'self' },
      room: state,
      targets: [{ name: 'Enemy', actor: { kind: 'enemy', instanceId: 'e1', tokenId: 'e1' }, defense: 10, thresholdMajor: 5, thresholdSevere: 10 }],
      roll: () => 4,
    })
    expect(res.mapTokens?.find(t => t.id === 'self')).toMatchObject({ x: 6, y: 2 })
    expect(res.trace[0].text).toBe('将自身移向目标至近战')
    expect(res.trace[1].total).toBe(15)
  })
  it('auto-creates missing indicators on add/heal for self and targets and exposes them to subsequent steps', async () => {
    const state = room()
    state.characters.push({ ...structuredClone(character), name: 'Ally', resources: { ...structuredClone(character.resources), indicators: [] } })
    const script = {
      ...PLAYER_ACTION_PRESETS[5],
      body: [
        { kind: 'modify_resource' as const, id: 'add_self', target: 'self' as const, resource: 'indicator' as const, indicatorName: '剑意', mode: 'add' as const, amount: 2 },
        {
          kind: 'if_else' as const,
          id: 'chk',
          condition: { kind: 'resource_check' as const, target: 'self' as const, resource: 'indicator' as const, indicatorName: '剑意', op: 'gte' as const, value: 2 },
          thenBlocks: [{ kind: 'broadcast_log' as const, id: 'ok', text: '剑意充足' }],
        },
        { kind: 'modify_resource' as const, id: 'heal_ally', target: 'targets' as const, resource: 'indicator' as const, indicatorName: '守护印记', mode: 'heal' as const, amount: 1 },
        { kind: 'modify_resource' as const, id: 'sub_missing', target: 'self' as const, resource: 'indicator' as const, indicatorName: '不存在', mode: 'subtract' as const, amount: 1 },
      ],
    }
    const dryRes = await runActionScript({
      mode: 'dry_run',
      script,
      actor: { kind: 'character', name: 'Hero' },
      room: state,
      targets: [{ name: 'Ally', actor: { kind: 'character', name: 'Ally' }, defense: 10, thresholdMajor: 5, thresholdSevere: 10 }],
    })
    expect(dryRes.trace.some(s => s.text === '剑意充足')).toBe(true)
    expect(dryRes.undo).toEqual(expect.arrayContaining([
      { name: 'Hero', resource: 'indicator:剑意', delta: -2 },
      { name: 'Ally', resource: 'indicator:守护印记', delta: -1 },
    ]))

    const submitted: Array<{ type: string; commands?: Array<{ type: string; name?: string; indicatorName?: string; value?: number }> }> = []
    await runActionScript({
      mode: 'live',
      script,
      actor: { kind: 'character', name: 'Hero' },
      room: state,
      targets: [{ name: 'Ally', actor: { kind: 'character', name: 'Ally' }, defense: 10, thresholdMajor: 5, thresholdSevere: 10 }],
      sync: {
        submit(command) {
          submitted.push(command as typeof submitted[number])
          return 'id'
        },
      },
    })
    const batchCommands = submitted.flatMap(entry => entry.commands ?? [])
    expect(batchCommands).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'character.addIndicator', name: 'Hero', indicatorName: '剑意', value: 2 }),
      expect.objectContaining({ type: 'character.addIndicator', name: 'Ally', indicatorName: '守护印记', value: 1 }),
    ]))
    expect(batchCommands.some(c => c.indicatorName === '不存在')).toBe(false)
  })
  it('forwards bypassArmor on live damage prompts, formats dynamic pay_resource costs, and computes enemy undo patches', async () => {
    const state = room()
    state.automation = normalizeRoomAutomation({ enabled: true, actionEditor: true, autoEnemyDamage: true })
    state.characters.push({ ...structuredClone(character), name: 'TargetPC', generation: 2 })
    state.characterBindings = { TargetPC: 'player-target' }
    state.map = {
      tokens: [{
        id: 'tok-enemy-1', image: 'golem', name: '哥布林', labelColor: '#E6332A', x: 2, y: 2,
        binding: { kind: 'enemy', enemyId: 'e-1', enemyName: '哥布林' },
        enemyStatus: { hpMarked: 1, hpMax: 6, stressMarked: 2, stressMax: 3 },
      }],
      strokes: [],
    }
    const script = {
      ...PLAYER_ACTION_PRESETS[5],
      body: [
        { kind: 'pay_resource' as const, id: 'pay', actor: 'self' as const, resource: 'hope' as const, amount: { kind: 'stat' as const, stat: 'spellcast' as const, min: 1 }, onInsufficient: 'warn' as const },
        { kind: 'deal_damage' as const, id: 'pierce', formula: '8', damageType: 'magic' as const, bypassArmor: true },
      ],
    }
    expect(actionCostBadge(script)).toBe('施法属性值（至少 1） 希望')

    const submitted: Array<Record<string, unknown>> = []
    await runActionScript({
      mode: 'live',
      script,
      actor: { kind: 'character', name: 'Hero' },
      room: state,
      targets: [{ name: 'TargetPC', actor: { kind: 'character', name: 'TargetPC', generation: 2 }, defense: 10, thresholdMajor: 5, thresholdSevere: 10 }],
      sync: { submit(command) { submitted.push(command as Record<string, unknown>); return 'req-1' } },
    })
    const promptCmd = submitted.find(c => c.type === 'combat.sendDamagePrompt') as { prompt?: { bypassArmor?: boolean } } | undefined
    expect(promptCmd?.prompt?.bypassArmor).toBe(true)

    const enemyScript = {
      ...PLAYER_ACTION_PRESETS[5],
      body: [{ kind: 'modify_resource' as const, id: 'st', target: 'targets' as const, resource: 'stress' as const, mode: 'mark' as const, amount: 2 }],
    }
    const enemyRes = await runActionScript({
      mode: 'live',
      script: enemyScript,
      actor: { kind: 'character', name: 'Hero' },
      room: state,
      targets: [{ name: '哥布林', actor: { kind: 'enemy', instanceId: 'e-1', enemyName: '哥布林', tokenId: 'tok-enemy-1' }, defense: 10, thresholdMajor: 5, thresholdSevere: 10 }],
      sync: { submit() { return 'req-2' } },
    })
    // Stress overflowed from 2/3 -> 3/3 and spilled 1 onto HP (1/6 -> 2/6)
    expect(enemyRes.mapTokens?.[0].enemyStatus).toEqual({ hpMarked: 2, hpMax: 6, stressMarked: 3, stressMax: 3 })
    const undoPatches = resolveEnemyUndoPatches(enemyRes.mapTokens, enemyRes.undo)
    expect(undoPatches).toEqual([{
      tokenId: 'tok-enemy-1',
      enemyId: 'e-1',
      enemyStatus: { hpMarked: 1, hpMax: 6, stressMarked: 2, stressMax: 3 },
    }])
  })

  it('rolls N+1 dice and drops the lowest die for deal_damage dropLowest while leaving flat formulas intact', async () => {
    const state = room()
    const rolls = [2, 7, 5]
    let rollIdx = 0
    const powerfulScript = {
      ...PLAYER_ACTION_PRESETS[5],
      body: [{ kind: 'deal_damage' as const, id: 'dmg_drop', formula: '2d8+3', damageType: 'physical' as const, dropLowest: true }],
    }
    const res = await runActionScript({
      mode: 'dry_run',
      script: powerfulScript,
      actor: { kind: 'character', name: 'Hero' },
      room: state,
      mockTarget: { name: '木桩', defense: 10, thresholdMajor: 5, thresholdSevere: 10 },
      roll: () => rolls[rollIdx++] ?? 4,
    })
    // Rolled 3d8 = [2, 7, 5], dropped min 2 -> 7 + 5 + 3 = 15
    expect(res.trace[0].total).toBe(15)
    expect(res.trace[0].text).toContain('掷 3d8[2,7,5] 弃最小 2')

    const flatScript = {
      ...PLAYER_ACTION_PRESETS[5],
      body: [{ kind: 'deal_damage' as const, id: 'dmg_flat', formula: '6', damageType: 'magic' as const, dropLowest: true }],
    }
    const flatRes = await runActionScript({
      mode: 'dry_run',
      script: flatScript,
      actor: { kind: 'character', name: 'Hero' },
      room: state,
      mockTarget: { name: '木桩', defense: 10, thresholdMajor: 5, thresholdSevere: 10 },
    })
    expect(flatRes.trace[0].total).toBe(6)
  })

  it('writes actor sourceTokenId when apply_status creates a status', async () => {
    const state = room()
    state.map = {
      tokens: [
        { id: 'tok-hero', name: 'Hero', x: 2, y: 2, image: '', labelColor: '#2563eb', binding: { kind: 'character', characterName: 'Hero' } },
        { id: 'tok-enemy-1', name: '哥布林', x: 5, y: 2, image: '', labelColor: '#dc2626', binding: { kind: 'enemy', enemyId: 'e-1', enemyName: '哥布林' } },
      ],
      strokes: [],
    }
    state.statusDefs = [{
      id: 'duel_mark',
      name: '决斗印记',
      polarity: 'debuff',
      clearOn: 'scene_end',
      clearCount: 1,
      modifiers: [],
      triggers: [],
      vfx: { fxId: 'duel' },
    }]
    const submitted: Array<Record<string, unknown>> = []
    const script = {
      ...PLAYER_ACTION_PRESETS[5],
      body: [{
        kind: 'apply_status' as const,
        id: 'st_duel',
        target: 'targets' as const,
        statusId: 'duel_mark',
        label: '决斗印记',
        polarity: 'debuff' as const,
        expiresOn: 'end_of_scene' as const,
      }],
    }
    await runActionScript({
      mode: 'live',
      script,
      actor: { kind: 'character', name: 'Hero' },
      room: state,
      targets: [{ name: '哥布林', actor: { kind: 'enemy', instanceId: 'e-1', enemyName: '哥布林', tokenId: 'tok-enemy-1' }, defense: 10, thresholdMajor: 5, thresholdSevere: 10 }],
      sync: { submit(command) { submitted.push(command as Record<string, unknown>); return 'req-duel' } },
    })
    const allInnerCommands = submitted.flatMap(cmd =>
      cmd.type === 'room.batch' && Array.isArray(cmd.commands)
        ? (cmd.commands as Array<Record<string, unknown>>)
        : [cmd],
    )
    const applyCmd = allInnerCommands.find(c => c.type === 'status.apply') as { status?: { sourceTokenId?: string; statusId?: string } } | undefined
    expect(applyCmd?.status?.statusId).toBe('duel_mark')
    expect(applyCmd?.status?.sourceTokenId).toBe('tok-hero')
  })

  it('creates persistent token_line map.vfx.create for ray/duel/tether and keeps one-shot line VFX transient', async () => {
    const state = room()
    state.automation = { ...state.automation!, mapVfxEnabled: true }
    state.map = {
      tokens: [
        { id: 'tok-hero', name: 'Hero', x: 2, y: 2, image: '', labelColor: '#2563eb', binding: { kind: 'character', characterName: 'Hero' } },
        { id: 'tok-enemy-1', name: '哥布林', x: 6, y: 2, image: '', labelColor: '#dc2626', binding: { kind: 'enemy', enemyId: 'e-1', enemyName: '哥布林' } },
      ],
      strokes: [],
    }
    const submitted: Array<Record<string, unknown>> = []
    const played: Array<{ fxId: string; anchors: Record<string, unknown> }> = []
    const script = {
      ...PLAYER_ACTION_PRESETS[5],
      body: [
        { kind: 'play_vfx' as const, id: 'fx-tether', fxId: 'tether' as const, anchor: 'line' as const, color: '#D9A400', scale: 1.2 },
        { kind: 'play_vfx' as const, id: 'fx-arrow', fxId: 'arrow' as const, anchor: 'line' as const },
      ],
    }
    await runActionScript({
      mode: 'live',
      script,
      actor: { kind: 'character', name: 'Hero' },
      room: state,
      targets: [{ name: '哥布林', actor: { kind: 'enemy', instanceId: 'e-1', enemyName: '哥布林', tokenId: 'tok-enemy-1' }, defense: 10, thresholdMajor: 5, thresholdSevere: 10 }],
      sync: {
        submit(command) { submitted.push(command as Record<string, unknown>); return 'req-vfx' },
        playVfx(payload) { played.push({ fxId: payload.fxId, anchors: payload.anchors as Record<string, unknown> }); return true },
      },
    })
    const allCmds = submitted.flatMap(cmd =>
      cmd.type === 'room.batch' && Array.isArray(cmd.commands) ? (cmd.commands as Array<Record<string, unknown>>) : [cmd],
    )
    const createVfx = allCmds.find(cmd => cmd.type === 'map.vfx.create') as { vfx?: Record<string, unknown> } | undefined
    expect(createVfx?.vfx).toMatchObject({
      fxId: 'tether',
      geometry: { kind: 'token_line', fromTokenId: 'tok-hero', toTokenId: 'tok-enemy-1' },
      color: '#D9A400',
      scale: 1.2,
    })
    expect(played).toEqual([{
      fxId: 'arrow',
      anchors: {
        self: { kind: 'token', tokenId: 'tok-hero' },
        start: { kind: 'token', tokenId: 'tok-hero' },
        end: { kind: 'token', tokenId: 'tok-enemy-1' },
      },
    }])
  })
})

describe('confirmed action and status effects', () => {
  const hero = { kind: 'character' as const, name: 'Hero', generation: 1 }
  const stress = { kind: 'modify_resource' as const, id: 'mark', target: 'self' as const, resource: 'stress' as const, mode: 'mark' as const, amount: 1 }
  const def = validateRoomStatusDef({
    id: 's'.repeat(64), name: '压力', polarity: 'neutral', clearOn: 'manual', modifiers: [],
    triggers: [{ id: 't'.repeat(128), when: 'on_damage_taken', blocks: [stress] }],
  })
  const setup = () => ({
    ...room(), automation: normalizeRoomAutomation({ statusAutomationEnabled: true }), statusDefs: [def],
    statuses: [statusDefToActorStatus(def, 'pc:Hero', { id: 'one' }), statusDefToActorStatus(def, 'pc:Hero', { id: 'two', visibility: 'gm_only' })],
  })
  const run = (body: Parameters<typeof runActionScript>[0]['script']['body'], state = room()) =>
    runActionScript({ room: state, actor: hero, mode: 'dry_run', script: { ...PLAYER_ACTION_PRESETS[0], body } })

  it('shares one draft for sibling triggers, including maximum legal identifiers', async () => {
    const state = setup()
    const submit = vi.fn(() => 'sent')
    await runStatusTriggers({ room: state, sync: { submit }, when: 'on_damage_taken' })
    expect(submit).toHaveBeenCalledWith(expect.objectContaining({ commands: [expect.objectContaining({ index: 0 })] }))
    expect(submit).toHaveBeenCalledWith(expect.objectContaining({ commands: [expect.objectContaining({ index: 1 })] }))
    expect(state.characters[0].resources.stress).toEqual([false, false])
  })

  it('delegates only hidden effects for a player batch, and skips empty batches', async () => {
    const state = setup()
    const submit = vi.fn(() => 'sent')
    const batch = { type: 'room.batched' as const, seq: 2, requestId: 'b', statusExecutor: 'hidden' as const }
    await runCommittedTriggers(state, { ...batch, events: [] }, { submit })
    expect(submit).not.toHaveBeenCalled()
    await runCommittedTriggers(state, { ...batch, events: [{
      type: 'character.resourcesChanged', name: 'Hero', generation: 1, seq: 2, requestId: 'b-0',
      resources: { ...character.resources, hp: [true, false, false] },
    }] }, { submit })
    expect(submit).toHaveBeenCalledOnce() // hidden trigger mutation only, no public appendLog (A1)
  })

  it('does not run nested effects or create undo entries for an unmodified mark', async () => {
    const submit = vi.fn(() => 'empty')
    const result = await runActionScript({
      room: setup(), actor: hero, mode: 'live', script: { ...PLAYER_ACTION_PRESETS[0], body: [{ ...stress, resource: 'hp' }] },
      sync: { submit, waitForCommit: async () => ({ type: 'room.batched', requestId: 'empty', seq: 2, events: [] }) },
    })
    expect(submit).toHaveBeenCalledOnce()
    expect(result.undo).toEqual([])
  })

  it('never targets a same-name PC when applying enemy self or stale character effects', async () => {
    const state = room()
    const enemy = { kind: 'enemy' as const, instanceId: 'e', enemyName: 'Hero', tokenId: 'old' }
    state.map = { tokens: [{ id: 'actual', image: 'golem', name: 'Hero', x: 2, y: 3, labelColor: '#000000',
      binding: { kind: 'enemy', enemyName: 'Hero', enemyId: 'e' }, enemyStatus: { hpMarked: 0, hpMax: 2, stressMarked: 0, stressMax: 2 } }], strokes: [] }
    const options = { room: state, mode: 'dry_run' as const, script: { ...PLAYER_ACTION_PRESETS[0], body: [stress] } }
    const result = await runActionScript({ ...options, actor: enemy })
    expect(result.mapTokens?.[0].enemyStatus?.stressMarked).toBe(1)
    expect(result.undo[0].resource).toBe('enemy:actual:stress')
    expect((await runActionScript({ ...options, actor: { ...hero, generation: 99 } })).undo).toEqual([])
    expect((await runActionScript({ ...options, actor: { ...enemy, instanceId: 'missing' } })).undo).toEqual([])
  })

  it('keeps only confirmed nearby targets and recomputes subsequent area blocks', async () => {
    const state = room()
    const token = { id: 'h', image: 'warrior', name: 'Hero', x: 2, y: 3, labelColor: '#000000' }
    state.map = { tokens: [token, ...['a', 'b'].map(id => ({ ...token, id, x: 3, name: id }))], strokes: [] }
    const areaBlock = { kind: 'select_targets' as const, id: 'sel', mode: 'area_around_self' as const, faction: 'enemy' as const, range: 'melee' as const }
    const firstOnly = await runActionScript({ mode: 'dry_run', actor: { ...hero, tokenId: 'h' }, room: state,
      script: { ...PLAYER_ACTION_PRESETS[0], body: [areaBlock] },
      targets: [{ ...target, name: 'a', actor: { kind: 'enemy', instanceId: 'a', tokenId: 'a' } }] })
    expect(firstOnly.targets.map(item => item.name)).toEqual(['a'])
    const withSecond = await runActionScript({ mode: 'dry_run', actor: { ...hero, tokenId: 'h' }, room: state,
      script: { ...PLAYER_ACTION_PRESETS[0], body: [areaBlock, { ...areaBlock, id: 'sel2' }] },
      targets: [{ ...target, name: 'a', actor: { kind: 'enemy', instanceId: 'a', tokenId: 'a' } }] })
    expect(withSecond.targets.map(item => item.name)).toEqual(['a', 'b'])
  })

  it('propagates child trigger resource changes back to the parent action draft up to track capacity', async () => {
    const state = setup()
    state.statuses = [state.statuses[0]]
    const result = await run([
      { ...stress, id: 'dmg', resource: 'hp' },
      { ...stress, id: 'after' },
      { ...stress, id: 'overflow' },
    ], state)
    expect(result.undo.filter(entry => entry.resource === 'stress')).toEqual([
      { name: 'Hero', resource: 'stress', delta: -1, index: 1 },
    ])
  })

  it.each(['primary_weapon', 'secondary_weapon'] as const)('resolves Chinese %s keys through effective attributes', async trait => {
    const state = setup()
    state.characters[0].primaryWeaponTrait = state.characters[0].secondaryWeaponTrait = '力量'
    state.statusDefs = [{ ...def, modifiers: [{ id: 'm', kind: 'strength', value: 2 }] }]
    state.statuses = state.statuses.slice(0, 1)
    const result = await runActionScript({ mode: 'dry_run', actor: hero, room: state, roll: () => 4,
      script: { ...PLAYER_ACTION_PRESETS[0], body: [{ kind: 'roll_action_check', id: 'roll', trait, advantage: 'normal', difficulty: 10 }] } })
    expect(result.trace[0].total).toBe(11)
  })

  it('retains partial stacks and branches on the remaining status', async () => {
    const state = setup()
    state.statuses = [{ ...state.statuses[0], stacks: 3 }]
    const result = await run([
      { kind: 'remove_status', id: 'r', target: 'self', statusId: def.id, stacks: 1 },
      { kind: 'if_else', id: 'b', condition: { kind: 'has_status', target: 'self', statusId: def.id }, thenBlocks: [stress] },
    ], state)
    expect(result.statuses[0].stacks).toBe(2)
    expect(result.undo[0].resource).toBe('stress')
  })

  it('records only real hope and fear deltas at both bounds', async () => {
    const result = await run([{ ...stress, resource: 'hope', mode: 'add', amount: 8 },
      { ...stress, id: 'full', resource: 'hope', mode: 'add' }, { ...stress, id: 'empty', resource: 'fear', mode: 'subtract' }])
    expect(result.undo).toEqual([{ name: 'Hero', resource: 'hope', delta: -3 }])
  })

  it('replays enemy undo patches in reverse order and ignores mismatched enemy bindings', () => {
    const tokens = [{
      id: 'tok', image: 'golem', name: 'Golem', x: 1, y: 1, labelColor: '#000000',
      binding: { kind: 'enemy' as const, enemyName: 'Golem', enemyId: 'e-new' },
      enemyStatus: { hpMarked: 1, hpMax: 3, stressMarked: 0, stressMax: 2 },
    }]
    const patches = resolveEnemyUndoPatches(tokens, [
      { name: 'Golem', enemyId: 'e-old', resource: 'enemy:tok:hp', delta: 2 },
      { name: 'Golem', enemyId: 'e-new', resource: 'enemy:tok:hp', delta: -1 },
      { name: 'Golem', enemyId: 'e-new', resource: 'enemy:tok:hp', delta: 1 },
    ])
    expect(patches).toEqual([{
      tokenId: 'tok', enemyId: 'e-new',
      enemyStatus: { hpMarked: 1, hpMax: 3, stressMarked: 0, stressMax: 2 },
    }])
  })

  it('hides gm_only status steps and nested hidden trigger logs from public room summary (A1)', async () => {
    const state = setup()
    const submit = vi.fn(() => 'b1')
    const result = await runActionScript({
      mode: 'live',
      actor: hero,
      room: state,
      sync: { submit },
      script: {
        ...PLAYER_ACTION_PRESETS[0],
        body: [
          { kind: 'apply_status', id: 'hide', target: 'self', statusId: def.id, label: '秘密诅咒', polarity: 'debuff', visibility: 'gm_only', expiresOn: 'manual' },
          { kind: 'broadcast_log', id: 'pub', text: '公开描述' },
        ],
      },
    })
    expect(formatActionRoomSummary(result.trace)).toBe('公开描述')
    expect(formatActionRoomSummary(result.trace, { includeHidden: true })).toContain('秘密诅咒')
    expect(submit).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'room.appendLog' }))
  })

  it('groups per-target reaction outcomes and supports GM individual/group/ignore modes (B6)', async () => {
    const state = room()
    const tA = { ...target, name: '哥布林A', actor: { kind: 'enemy' as const, instanceId: 'ea', tokenId: 'ta' } }
    const tB = { ...target, name: '哥布林B', actor: { kind: 'enemy' as const, instanceId: 'eb', tokenId: 'tb' } }
    const fireballBody = [
      { kind: 'request_reaction_roll' as const, id: 'rr', trait: 'agility' as const, difficulty: 12 },
      {
        kind: 'if_else' as const, id: 'branch', condition: { kind: 'last_roll' as const, outcome: 'reaction_fail' as const },
        thenBlocks: [{ kind: 'deal_damage' as const, id: 'full', formula: '10', damageType: 'magic' as const }],
        elseBlocks: [{ kind: 'deal_damage' as const, id: 'half', formula: '10', damageType: 'magic' as const, halfDamage: true }],
      },
    ]
    let rolls = [2, 3, 8, 9] // A: 5 (fail), B: 17 (success)
    const individual = await runActionScript({
      mode: 'live', actor: hero, room: state, sync: { submit: vi.fn(() => 'id') }, targets: [tA, tB],
      roll: () => rolls.shift() ?? 6,
      promptGmReaction: async () => 'individual',
      script: { ...PLAYER_ACTION_PRESETS[0], body: fireballBody },
    })
    expect(individual.trace.find(s => s.blockId === 'full')?.text).toContain('哥布林A')
    expect(individual.trace.find(s => s.blockId === 'full')?.text).not.toContain('哥布林B')
    expect(individual.trace.find(s => s.blockId === 'half')?.text).toContain('哥布林B')

    rolls = [10, 10] // crit -> group success
    const grouped = await runActionScript({
      mode: 'live', actor: hero, room: state, sync: { submit: vi.fn(() => 'id') }, targets: [tA, tB],
      roll: () => rolls.shift() ?? 10,
      promptGmReaction: async () => 'group',
      script: { ...PLAYER_ACTION_PRESETS[0], body: fireballBody },
    })
    expect(grouped.trace.find(s => s.blockId === 'full')).toBeUndefined()
    expect(grouped.trace.find(s => s.blockId === 'half')?.text).toContain('哥布林A、哥布林B')

    const ignored = await runActionScript({
      mode: 'live', actor: hero, room: state, sync: { submit: vi.fn(() => 'id') }, targets: [tA, tB],
      promptGmReaction: async () => 'ignore',
      script: { ...PLAYER_ACTION_PRESETS[0], body: fireballBody },
    })
    expect(ignored.trace.find(s => s.blockId === 'full')).toBeUndefined()
    expect(ignored.trace.find(s => s.blockId === 'half')).toBeUndefined()
  })

  it('asks leading choice before paying resource and reports confirmed batches if cancelled later (B9)', async () => {
    const submit = vi.fn(() => 'batch-1')
    const state = room()
    const choiceOpts = [
      { id: 'a', label: 'A', blocks: [{ kind: 'broadcast_log' as const, id: 'o1', text: '选项A' }] },
      { id: 'b', label: 'B', blocks: [{ kind: 'broadcast_log' as const, id: 'o2', text: '选项B' }] },
    ]
    await expect(runActionScript({
      mode: 'live', actor: hero, room: state, sync: { submit },
      choose: async () => { throw new Error('ACTION_CANCELLED') },
      script: {
        ...PLAYER_ACTION_PRESETS[0],
        body: [
          { kind: 'pay_resource', id: 'pay', actor: 'self', resource: 'hope', amount: 1, onInsufficient: 'abort' },
          { kind: 'prompt_choice', id: 'ch', title: '选择模式', options: choiceOpts },
        ],
      },
    })).rejects.toThrow('ACTION_CANCELLED')
    expect(submit).not.toHaveBeenCalled()

    await expect(runActionScript({
      mode: 'live', actor: hero, room: state,
      sync: { submit, waitForCommit: async () => ({ type: 'room.batched', seq: 2, requestId: 'batch-1', events: [] }) },
      choose: async () => { throw new Error('ACTION_CANCELLED') },
      script: {
        ...PLAYER_ACTION_PRESETS[0],
        body: [
          { kind: 'pay_resource', id: 'pay', actor: 'self', resource: 'hope', amount: 1, onInsufficient: 'abort' },
          { kind: 'broadcast_log', id: 'mid', text: '中间步骤' },
          { kind: 'prompt_choice', id: 'ch', title: '选择模式', options: choiceOpts },
        ],
      },
    })).rejects.toBeInstanceOf(ActionInterruptedError)
  })

  it('isolates persistent token_line VFX from rule batch and preserves builtin expiry overrides & skips unbound tokens (B13/B15/B16)', async () => {
    const state = room()
    state.automation = normalizeRoomAutomation({ enabled: true, mapEnabled: true, mapVfxEnabled: true, statusAutomationEnabled: true })
    state.map = {
      tokens: [
        { id: 'h', image: 'warrior', name: 'Hero', x: 1, y: 1, labelColor: '#000000', binding: { kind: 'character', characterName: 'Hero' } },
        { id: 'e', image: 'golem', name: '魔像', x: 2, y: 1, labelColor: '#000000', binding: { kind: 'enemy', enemyId: 'e1', enemyName: '魔像' } },
        { id: 'u', image: 'golem', name: '未绑定怪', x: 3, y: 1, labelColor: '#000000' },
      ],
      strokes: [],
    }
    const calls: string[] = []
    const onNotice = vi.fn()
    const submit = vi.fn((cmd: { type: string }) => {
      calls.push(cmd.type)
      return cmd.type === 'map.vfx.create' ? 'vfx-req' : 'batch-req'
    })
    const result = await runActionScript({
      mode: 'live',
      actor: { ...hero, tokenId: 'h' },
      room: state,
      onNotice,
      targets: [
        { ...target, name: '魔像', actor: { kind: 'enemy', instanceId: 'e1', tokenId: 'e' } },
        { ...target, name: '未绑定怪', actor: { kind: 'enemy', instanceId: 'unbound:u', tokenId: 'u' } },
      ],
      sync: {
        submit,
        waitForCommit: async id => {
          if (id === 'vfx-req') throw new Error('地图已达容量上限')
          return { type: 'room.batched', seq: 2, requestId: id, events: [] }
        },
      },
      script: {
        ...PLAYER_ACTION_PRESETS[0],
        body: [
          { kind: 'apply_status', id: 'st', target: 'targets', statusId: 'vulnerable', label: '脆弱', polarity: 'debuff', expiresOn: 'on_next_roll' },
          { kind: 'play_vfx', id: 'fx', fxId: 'ray', anchor: 'line' },
        ],
      },
    })
    expect(calls[0]).toBe('room.batch')
    expect(calls).toContain('map.vfx.create')
    expect(result.statuses).toHaveLength(1)
    expect(result.statuses[0]).toMatchObject({ actorKey: 'enemy:e1', expiresOn: 'on_next_roll', clearOn: 'on_roll', remainingCount: 1 })
    expect(onNotice).toHaveBeenCalledWith(expect.stringContaining('未绑定怪'))
    expect(onNotice).toHaveBeenCalledWith(expect.stringContaining('持久特效未创建'))
  })

  it('silently skips play_vfx when betaFeaturesEnabled is false without interrupting subsequent blocks', async () => {
    const state = room()
    state.betaFeaturesEnabled = false
    state.automation = normalizeRoomAutomation({ enabled: true, mapEnabled: true, mapVfxEnabled: true })
    const playVfx = vi.fn(() => true)
    const submit = vi.fn(() => 'b1')
    const result = await runActionScript({
      mode: 'live',
      actor: hero,
      room: state,
      sync: { submit, playVfx },
      script: {
        ...PLAYER_ACTION_PRESETS[0],
        body: [
          { kind: 'play_vfx', id: 'fx', fxId: 'fireball', anchor: 'self' },
          { kind: 'broadcast_log', id: 'after', text: '后续步骤继续执行' },
        ],
      },
    })
    expect(playVfx).not.toHaveBeenCalled()
    expect(result.trace.map(s => s.text)).toContain('后续步骤继续执行')
  })

  it('routes action check, player-triggered enemy reaction rolls, and damage rolls through silentLog dice.roll with concise summary and detailed step faces', async () => {
    const state = room()
    const tA = { ...target, name: '士兵', defense: 12, actor: { kind: 'enemy' as const, instanceId: 'e1', tokenId: 't1' } }
    const tB = { ...target, name: '幽灵', defense: 12, actor: { kind: 'enemy' as const, instanceId: 'e2', tokenId: 't2' } }
    const submittedRolls: Array<Record<string, unknown>> = []
    let seq = 1
    let reqCount = 0
    const pendingEvents = new Map<string, RoomEvent>()
    const submit = vi.fn((cmd: Record<string, unknown>) => {
      const id = `req-${++reqCount}`
      if (cmd.type === 'dice.roll') {
        submittedRolls.push(cmd)
        const payload = cmd.payload as { mode: 'dual' | 'standard'; reaction?: boolean; modifier: number; dice: Array<{ sides: number; count: number }> }
        if (payload.mode === 'dual' && !payload.reaction) {
          pendingEvents.set(id, {
            type: 'dice.rolled', seq: ++seq, requestId: id,
            roll: {
              id: `r-${id}`, created_at: new Date().toISOString(), actor_player_id: 'p1', actor_name: 'Hero',
              normalized_formula: '希望 d12 + 恐惧 d12 + 2', request: { ...payload, modifier_mode: 'normal', repeat: 1 }, mode: 'dual', modifier_mode: 'normal',
              results: [{ total: 17, critical: false, outcome: 'hope', hope: 9, fear: 6, primary_rolls: [9, 6], terms: [] }],
            },
          })
        } else if (payload.mode === 'dual' && payload.reaction) {
          const isFirst = submittedRolls.filter(item => (item.payload as { reaction?: boolean }).reaction).length === 1
          const hope = isFirst ? 8 : 5
          const fear = isFirst ? 7 : 4
          pendingEvents.set(id, {
            type: 'dice.rolled', seq: ++seq, requestId: id,
            roll: {
              id: `r-${id}`, created_at: new Date().toISOString(), actor_player_id: 'p1', actor_name: 'Hero',
              normalized_formula: '希望 d12 + 恐惧 d12', request: { ...payload, modifier_mode: 'normal', repeat: 1 }, mode: 'dual', modifier_mode: 'normal', reaction: true,
              results: [{ total: hope + fear, critical: false, outcome: 'hope', hope, fear, primary_rolls: [hope, fear], terms: [] }],
            },
          })
        } else {
          pendingEvents.set(id, {
            type: 'dice.rolled', seq: ++seq, requestId: id,
            roll: {
              id: `r-${id}`, created_at: new Date().toISOString(), actor_player_id: 'p1', actor_name: 'Hero',
              normalized_formula: '2d6 + 2', request: { ...payload, modifier_mode: 'normal', repeat: 1 }, mode: 'standard', modifier_mode: 'normal',
              results: [{ total: 10, critical: false, primary_rolls: [], terms: [{ notation: '2d6', sides: 6, count: 2, rolls: [5, 3], subtotal: 8 }] }],
            },
          })
        }
      }
      return id
    })
    const waitForEvent = vi.fn(async (_match: unknown, opts?: { requestId?: string }) => pendingEvents.get(opts?.requestId ?? '')!)

    const res = await runActionScript({
      mode: 'live',
      actor: hero,
      room: state,
      targets: [tA, tB],
      sync: { submit, waitForEvent: waitForEvent as never },
      script: {
        ...PLAYER_ACTION_PRESETS[0],
        name: '烈焰波',
        body: [
          { kind: 'roll_action_check', id: 'chk', trait: 'agility', advantage: 'normal', difficulty: 'target_defense' },
          { kind: 'request_reaction_roll', id: 'rr', trait: 'agility', difficulty: 13 },
          { kind: 'deal_damage', id: 'dmg', formula: '2d6+2', damageType: 'magic' },
        ],
      },
    })

    // 1 action check + 2 enemy reaction rolls (even without promptGmReaction!) + 1 damage roll = 4 dice.roll calls, all silentLog: true
    expect(submittedRolls).toHaveLength(4)
    expect(submittedRolls.every(item => item.silentLog === true)).toBe(true)
    expect(submittedRolls.filter(item => (item.payload as { reaction?: boolean }).reaction === true)).toHaveLength(2)
    expect(submittedRolls.filter(item => (item.payload as { mode: string }).mode === 'standard')).toHaveLength(1)

    // Concise outer/Toast summary omits reaction details and keeps core conclusion
    expect(formatActionConciseSummary(res.trace)).toBe('动作检定 17 · 命中 · 对 士兵、幽灵 造成 10 伤害')

    // Expanded steps retain exact dice faces for check, each target reaction, and damage roll
    const steps = formatActionNoticeSteps(res.trace)
    expect(steps[0].value).toContain('希望[9] + 恐惧[6]')
    expect(steps[1].value).toContain('士兵 希望[8]+恐惧[7]=15（成功）')
    expect(steps[1].value).toContain('幽灵 希望[5]+恐惧[4]=9（失败）')
    expect(steps[2].value).toContain('2d6[5,3]')
  })
})
