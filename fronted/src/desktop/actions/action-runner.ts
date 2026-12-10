import {
  ACTION_BLOCK_ZH,
  ACTION_DAMAGE_TYPE_ZH,
  ACTION_MODE_ZH,
  ACTION_OUTCOME_ZH,
  ACTION_POLARITY_ZH,
  ACTION_RESOURCE_ZH,
  ACTION_STATUS_ZH,
  ACTION_TRAIT_ZH,
  termZh,
  toActorKey,
  validateActionScript,
  MAP_SIZE,
  mapTokenSize,
  type ActionBlock,
  type ActionCondition,
  type ActionScript,
  type ActorRef,
  type ActorStatus,
  type MapToken,
  type RoomV2Model,
} from '@dhgc/shared/desktop'
import { MAP_RANGES, tokenTouchesRange } from '../map/map-geometry'
import { resolveAreaAroundTargetTokens } from './action-editor-helpers'
import type { RoomSync } from '../state/room-sync'

export const MAX_STEPS = 120
export const MAX_TARGETS = 12
export interface ActionTarget { name: string; actor?: ActorRef; defense: number; thresholdMajor: number; thresholdSevere: number; statuses?: ActorStatus[] }
export interface DryRunStep { blockId: string; kind: ActionBlock['kind']; text: string; total?: number; outcome?: string }
export interface ResourceUndoEntry { name: string; resource: string; delta: number; index?: number }
export interface ActionRunOptions {
  mode: 'live' | 'dry_run'
  script: ActionScript
  actor: ActorRef
  room: RoomV2Model
  sync?: Pick<RoomSync, 'submit'> & Partial<Pick<RoomSync, 'subscribeEvent'>>
  targets?: ActionTarget[]
  mockTarget?: ActionTarget
  roll?: (sides: number) => number
  choose?: (title: string, options: Array<{id:string;label:string}>) => Promise<string> | string
  awaitInteraction?: (interactionId: string) => Promise<{ outcome: 'success' | 'fail' | 'ignore'; rollTotal?: number }>
  onTokenMove?: (tokenId: string, direction: 'knockback' | 'pull') => void
  mapSize?: number
}
export interface ActionRunResult { trace: DryRunStep[]; undo: ResourceUndoEntry[]; statuses: ActorStatus[]; targets: ActionTarget[]; aborted: boolean; mapTokens?: MapToken[] }
const number = (value: string | null | undefined): number => Number(value) || 0
const parseFormula = (formula: string): { count: number; sides: number; modifier: number } => {
  const match = /^(?:(\d+)d(\d+)|(\d+))(?:\s*([+-])\s*(\d+))?$/.exec(formula.replaceAll(' ',''))
  if (!match) throw new Error('INVALID_DICE_FORMULA')
  return { count: match[1] ? Number(match[1]) : 0, sides: match[2] ? Number(match[2]) : 0, modifier: Number(match[3] ?? 0) + (match[4] ? Number(match[5]) * (match[4] === '-' ? -1 : 1) : 0) }
}
export async function runActionScript(options: ActionRunOptions): Promise<ActionRunResult> {
  const script = validateActionScript(options.script)
  if (options.mode === 'live' && !options.sync) throw new Error('RoomSync required')
  const room: RoomV2Model = structuredClone(options.room)
  const actor = room.characters.find(item => options.actor.kind === 'character' && item.name === options.actor.name)
  const trace: DryRunStep[] = [], undo: ResourceUndoEntry[] = []
  const statuses = [...(room.statuses ?? [])]
  let targets = (options.targets ?? (options.mockTarget ? [options.mockTarget] : [])).slice(0,MAX_TARGETS)
  let lastRoll = { total: 0, outcome: 'miss', critical: false, hopeOrFear: 'fear' }
  let aborted = false
  let steps = 0
  const roll = (sides: number) => Math.max(1,Math.min(sides,Math.floor(options.roll?.(sides) ?? (Math.floor(Math.random()*sides)+1))))
  type Draft = Parameters<NonNullable<ActionRunOptions['sync']>['submit']>[0]
  const pending: Draft[] = []
  const flush = () => { if (options.mode !== 'live') return; while (pending.length) options.sync!.submit({type:'room.batch',commands:pending.splice(0,8)} as unknown as Draft) }
  const submit = (command: Draft) => {
    if (options.mode !== 'live') return undefined
    if (command.type === 'dice.roll' || command.type === 'action.sendInteraction' || command.type === 'combat.sendDamagePrompt') { flush(); return options.sync!.submit(command) }
    else pending.push(command)
    return undefined
  }
  const actorName = options.actor.kind === 'character' ? options.actor.name : options.actor.enemyName ?? options.actor.instanceId
  const applyTrack = (name: string, resource: 'hp'|'stress'|'armor', amount: number, marked: boolean) => {
    const character = room.characters.find(item => item.name === name)
    if (!character) return
    const track = [...character.resources[resource]]
    for (let n=0;n<amount;n++) {
      const index = marked ? track.findIndex(value => !value) : track.findLastIndex(value => value)
      if (index < 0) {
        if (resource === 'stress' && marked) applyTrack(name,'hp',1,true)
        break
      }
      track[index] = marked
      undo.push({name,resource,delta:marked ? -1 : 1,index})
      submit({type:'character.setMark',name,generation:character.generation,resource,index,marked})
    }
    character.resources[resource] = track
  }
  const condition = (c: ActionCondition): boolean => {
    if (c.kind === 'last_roll') return c.outcome === lastRoll.outcome || c.outcome === 'hit' && lastRoll.outcome === 'critical' || c.outcome === lastRoll.hopeOrFear
    if (c.kind === 'has_status') { const key = c.target === 'self' ? toActorKey(options.actor) : targets[0]?.actor ? toActorKey(targets[0].actor) : `pc:${targets[0]?.name ?? ''}`; const found = statuses.some(s => s.actorKey === key && s.statusId === c.statusId); return c.negated ? !found : found }
    if (c.kind === 'hp_check') { const name = c.target === 'self' ? actorName : targets[0]?.name; const marks = room.characters.find(item => item.name === name)?.resources.hp; if (!marks) return false; const available = marks.length-marks.filter(Boolean).length; return c.op === 'full' ? available === marks.length : c.op === 'gte_half' ? available >= Math.ceil(marks.length/2) : available >= (c.value ?? 0) }
    const value = c.target === 'room' ? room.fear.value : c.resource === 'hope' ? actor?.resources.hope ?? 0 : actor?.resources.indicators?.find(item => item.name === c.indicatorName)?.value ?? 0
    return c.op === 'gte' ? value >= c.value : value <= c.value
  }
  const resourceLabel = (resource: string, indicatorName?: string) =>
    resource === 'indicator' ? (indicatorName || ACTION_RESOURCE_ZH.indicator) : termZh(ACTION_RESOURCE_ZH, resource)
  const execute = async (blocks: ActionBlock[]): Promise<void> => {
    for (const block of blocks) {
      if (++steps > MAX_STEPS) throw new Error('ACTION_STEP_LIMIT')
      if (aborted) break
      const step: DryRunStep = {blockId:block.id,kind:block.kind,text:termZh(ACTION_BLOCK_ZH, block.kind)}
      trace.push(step)
      switch (block.kind) {
        case 'pay_resource': {
          const current = block.actor === 'room' ? room.fear.value : block.resource === 'hope' ? actor?.resources.hope ?? 0 : block.resource === 'indicator' ? actor?.resources.indicators?.find(item => item.name === block.indicatorName)?.value ?? 0 : block.resource === 'hp' || block.resource === 'stress' || block.resource === 'armor' ? actor?.resources[block.resource].filter(value => !value).length ?? 0 : 0
          if (current < block.amount) { step.text = block.onInsufficient === 'abort' ? '资源不足，已中止' : '资源不足'; if (block.onInsufficient === 'abort') aborted = true; break }
          step.text = `支付 ${block.amount} 点${resourceLabel(block.resource, block.indicatorName)}`
          if (block.actor === 'room' && block.resource === 'fear') { for(let n=0;n<block.amount;n++) submit({type:'room.adjustFear',delta:-1}); room.fear.value -= block.amount; undo.push({name:'room',resource:'fear',delta:block.amount}) }
          else if (actor && block.resource === 'hope') { for(let n=0;n<block.amount;n++) submit({type:'character.adjustHope',name:actor.name,generation:actor.generation,delta:-1}); actor.resources.hope -= block.amount; undo.push({name:actor.name,resource:'hope',delta:block.amount}) }
          else if (actor && (block.resource === 'hp' || block.resource === 'stress' || block.resource === 'armor')) applyTrack(actor.name,block.resource,block.amount,true)
          else if (actor && block.resource === 'indicator') { const indicator=actor.resources.indicators?.find(item=>item.name===block.indicatorName); if(indicator) { for(let n=0;n<block.amount;n++) submit({type:'character.adjustIndicator',name:actor.name,generation:actor.generation,id:indicator.id,delta:-1}); indicator.value-=block.amount; undo.push({name:actor.name,resource:`indicator:${indicator.name}`,delta:block.amount}) } }
          break
        }
        case 'select_targets': {
          if (block.mode === 'self') {
            targets = [{name:actorName,actor:options.actor,defense:number(actor?.evasion),thresholdMajor:number(actor?.minorThreshold),thresholdSevere:number(actor?.majorThreshold)}]
          } else if (block.mode === 'area_around_target' && room.map && targets.length === 1 && targets[0]?.actor?.tokenId) {
            const primaryToken = room.map.tokens.find(token => token.id === targets[0].actor?.tokenId)
            if (primaryToken) {
              const collected = resolveAreaAroundTargetTokens(room.map.tokens, primaryToken, block.faction, block.aoeRadius ?? 'very_close', Math.min(MAX_TARGETS, block.maxCount ?? MAX_TARGETS))
              targets = collected.map((token, idx) => {
                if (idx === 0) return targets[0]
                const binding = token.binding
                if (binding?.kind === 'character') {
                  const char = room.characters.find(c => c.name === binding.characterName)
                  return { name: char?.name ?? token.name, actor: { kind: 'character' as const, name: char?.name ?? binding.characterName, generation: char?.generation, tokenId: token.id }, defense: number(char?.evasion) || 12, thresholdMajor: number(char?.minorThreshold) || 7, thresholdSevere: number(char?.majorThreshold) || 14 }
                }
                const enemyId = binding?.kind === 'enemy' ? binding.enemyId : `unbound:${token.id}`
                return { name: token.name, actor: { kind: 'enemy' as const, instanceId: enemyId, enemyName: token.name, tokenId: token.id }, defense: 12, thresholdMajor: 7, thresholdSevere: 14 }
              })
            } else {
              targets = targets.slice(0,Math.min(MAX_TARGETS,block.maxCount ?? MAX_TARGETS))
            }
          } else {
            targets = targets.slice(0,Math.min(MAX_TARGETS,block.maxCount ?? MAX_TARGETS))
          }
          step.text = `选择 ${targets.length} 个目标`
          break
        }
        case 'roll_action_check': {
          const advantage = block.advantage === 'auto' ? (targets.some(t => (t.statuses ?? statuses).some(s => s.actorKey === (t.actor ? toActorKey(t.actor) : `pc:${t.name}`) && s.effects?.some(e => e.kind === 'grant_advantage_against'))) ? 'advantage' : targets.some(t => (t.statuses ?? statuses).some(s => s.actorKey === (t.actor ? toActorKey(t.actor) : `pc:${t.name}`) && s.effects?.some(e => e.kind === 'impose_disadvantage_against'))) ? 'disadvantage' : 'normal') : block.advantage
          const a=roll(12), b=roll(12), bonus = advantage === 'normal' ? 0 : roll(6)*(advantage === 'advantage' ? 1 : -1)
          const trait = block.trait === 'primary_weapon' ? actor?.primaryWeaponTrait : block.trait === 'secondary_weapon' ? actor?.secondaryWeaponTrait : block.trait === 'spellcast' ? actor?.spellcastTrait : block.trait
          const traitBonus=number(trait ? actor?.attributes[trait as keyof typeof actor.attributes] : null)
          const total=a+b+bonus+traitBonus+(block.modifier ?? 0)
          const difficulty=block.difficulty === 'target_defense' ? (targets[0]?.defense ?? options.mockTarget?.defense ?? 0) : block.difficulty ?? 0
          lastRoll={total,outcome:a===b?'critical':total>=difficulty?'hit':'miss',critical:a===b,hopeOrFear:a===b?'critical':a>b?'hope':'fear'}
          step.total=total; step.outcome=lastRoll.outcome; step.text=`动作检定 ${total}，${termZh(ACTION_OUTCOME_ZH, lastRoll.outcome)}`
          const requestId=submit({type:'dice.roll',payload:{mode:'dual',source_character_name:actor?.name,modifier_mode:advantage,repeat:1,modifier:traitBonus+(block.modifier ?? 0),dice:[]}})
          if (requestId && options.sync?.subscribeEvent) {
            const result = await new Promise<{total:number;critical:boolean;outcome?:string}>((resolve,reject) => {
              const stop=options.sync!.subscribeEvent!(event => {
                if (event.type !== 'dice.rolled' || event.requestId !== requestId) return
                clearTimeout(timer); stop(); resolve(event.roll.results[0])
              })
              const timer=setTimeout(() => { stop(); reject(new Error('ACTION_ROLL_TIMEOUT')) },15000)
            })
            lastRoll={total:result.total,critical:result.critical,outcome:result.critical?'critical':result.total>=difficulty?'hit':'miss',hopeOrFear:result.outcome??'fear'}
            step.total=lastRoll.total; step.outcome=lastRoll.outcome; step.text=`动作检定 ${lastRoll.total}，${termZh(ACTION_OUTCOME_ZH, lastRoll.outcome)}`
          }
          break
        }
        case 'request_reaction_roll': {
          const target=targets[0], playerId=target ? room.characterBindings?.[target.name] : undefined
          if (target && playerId) { const id=crypto.randomUUID(); submit({type:'action.sendInteraction',interaction:{id,kind:'reaction_roll',targetPlayerId:playerId,targetCharacterName:target.name,trait:block.trait,difficulty:block.difficulty === 'last_roll_total' ? lastRoll.total : block.difficulty,actionName:script.name,attackerName:actorName,runId:script.id}}); if(options.mode==='live' && options.awaitInteraction) { const response=await options.awaitInteraction(id); lastRoll={...lastRoll,outcome:response.outcome==='success'?'reaction_success':'reaction_fail',total:response.rollTotal??0} } }
          step.text=`请求${termZh(ACTION_TRAIT_ZH, block.trait)}反应掷骰`; break
        }
        case 'deal_damage': {
          const f=parseFormula(block.useWeapon === 'primary' ? actor?.primaryWeaponDamage ?? block.formula : block.useWeapon === 'secondary' ? actor?.secondaryWeaponDamage ?? block.formula : block.formula)
          const count=f.count*(block.scaleByProficiency ? actor?.proficiency ?? 1 : 1)
          let total=f.modifier+Array.from({length:count},()=>roll(f.sides)).reduce((a,b)=>a+b,0)
          if (lastRoll.critical && f.sides) total+=f.sides
          if (block.halfDamage) total=Math.floor(total/2)
          if (targets.some(t => (t.statuses ?? statuses).some(s => s.actorKey === (t.actor ? toActorKey(t.actor) : `pc:${t.name}`) && s.effects?.some(e => e.kind === (block.damageType === 'physical' ? 'resistance_physical' : 'resistance_magic'))))) total=Math.floor(total/2)
          step.total=total; step.text=`造成 ${total} 点${termZh(ACTION_DAMAGE_TYPE_ZH, block.damageType)}伤害`
          for (const target of targets) if (block.mode === 'direct_hp_marks') applyTrack(target.name,'hp',Math.max(0,total),true)
          else if (options.mode === 'live') { const character=room.characters.find(item=>item.name===target.name); const playerId=room.characterBindings?.[target.name]; if (character && playerId) submit({type:'combat.sendDamagePrompt',prompt:{id:crypto.randomUUID(),targetCharacterName:target.name,targetCharacterGeneration:character.generation,targetPlayerId:playerId,attackerName:actorName,hitTotal:lastRoll.total,evasion:target.defense,critical:lastRoll.critical,damageTotal:total,damageDetail:block.formula,severity:total>=target.thresholdSevere?'severe':total>=target.thresholdMajor?'major':'minor',suggestedHp:total>=target.thresholdSevere?3:total>=target.thresholdMajor?2:1}}) }
          break
        }
        case 'modify_resource': {
          const names=block.target==='self'?[actorName]:targets.map(t=>t.name)
          for(const name of names) {
            if (block.resource==='hp'||block.resource==='stress'||block.resource==='armor') applyTrack(name,block.resource,block.amount,block.mode==='mark'||block.mode==='subtract')
            else if (block.resource==='hope') { const character=room.characters.find(c=>c.name===name); if(character) for(let n=0;n<block.amount;n++) { const delta=block.mode==='heal'||block.mode==='add'?1:-1; submit({type:'character.adjustHope',name,generation:character.generation,delta}); character.resources.hope+=delta; undo.push({name,resource:'hope',delta:-delta}) } }
            else if (block.resource==='fear') { const delta=block.mode==='heal'||block.mode==='add'?1:-1; for(let n=0;n<block.amount;n++) submit({type:'room.adjustFear',delta}); room.fear.value+=delta*block.amount; undo.push({name:'room',resource:'fear',delta:-delta*block.amount}) }
            else if (block.resource==='indicator') { const character=room.characters.find(c=>c.name===name); const indicator=character?.resources.indicators?.find(item=>item.name===block.indicatorName); if(character&&indicator) { const delta=block.mode==='heal'||block.mode==='add'?1:-1; for(let n=0;n<block.amount;n++) submit({type:'character.adjustIndicator',name,generation:character.generation,id:indicator.id,delta}); indicator.value+=delta*block.amount; undo.push({name,resource:`indicator:${indicator.name}`,delta:-delta*block.amount}) } }
          }
          step.text=`${termZh(ACTION_MODE_ZH, block.mode)}${resourceLabel(block.resource, block.indicatorName)} ${block.amount}`; break
        }
        case 'apply_status': for(const target of block.target==='self'?[{name:actorName,actor:options.actor}]:targets) { const status: ActorStatus={id:crypto.randomUUID(),actorKey:target.actor?toActorKey(target.actor):`pc:${target.name}`,statusId:block.statusId,label:block.label,polarity:block.polarity,stacks:block.stacks??1,visibility:block.visibility??'public',expiresOn:block.expiresOn,effects:block.effects}; statuses.push(status); submit({type:'status.apply',status}) } step.text=`施加${block.label}状态`; break
        case 'remove_status': {
          for(const target of block.target==='self'?[{name:actorName,actor:options.actor}]:targets) { const actorKey=target.actor?toActorKey(target.actor):`pc:${target.name}` as const; submit({type:'status.remove',actorKey,statusId:block.statusId,clearPolarity:block.clearPolarity,stacks:block.stacks}); for(let i=statuses.length-1;i>=0;i--) if(statuses[i].actorKey===actorKey && (block.statusId===undefined||statuses[i].statusId===block.statusId) && (block.clearPolarity===undefined||statuses[i].polarity===block.clearPolarity)) statuses.splice(i,1) }
          const what = block.statusId ? termZh(ACTION_STATUS_ZH, block.statusId) : block.clearPolarity ? `全部${termZh(ACTION_POLARITY_ZH, block.clearPolarity)}` : ''
          step.text=`移除${what}状态`; break
        }
        case 'if_else': {
          const passed = condition(block.condition)
          step.text = `条件判断：${passed ? '满足' : '不满足'}`
          await execute(passed ? block.thenBlocks : block.elseBlocks ?? [])
          break
        }
        case 'prompt_choice': { flush(); const chosen=await options.choose?.(block.title,block.options.map(({id,label})=>({id,label}))) ?? block.options[0].id; const option=block.options.find(item=>item.id===chosen); if(!option) throw new Error('INVALID_CHOICE'); step.text=`选择：${option.label}`; await execute(option.blocks); break }
        case 'move_token': {
          const source=room.map?.tokens.find(token=>token.id===options.actor.tokenId)
          if(!source || !room.map) { step.text='未找到来源棋子'; break }
          const radius = block.target === 'area' ? ({melee:MAP_RANGES[0].radius,very_close:MAP_RANGES[1].radius,close:MAP_RANGES[2].radius,far:MAP_RANGES[3].radius} as const)[block.range as 'melee'|'very_close'|'close'|'far'] : undefined
          const centerDistance = (token: typeof source) => Math.hypot(
            token.x+mapTokenSize(token)/2-source.x-mapTokenSize(source)/2,
            token.y+mapTokenSize(token)/2-source.y-mapTokenSize(source)/2,
          )
          const moving = block.target === 'area'
            ? room.map.tokens.filter(token => token.id !== source.id && radius !== undefined && tokenTouchesRange(source,radius,token) &&
              (block.faction === undefined || block.faction === 'all' || (block.faction === 'ally' ? token.binding?.kind === 'character' : token.binding?.kind !== 'character')))
              .sort((a,b) => (block.direction === 'knockback' ? centerDistance(b)-centerDistance(a) : centerDistance(a)-centerDistance(b)) || a.id.localeCompare(b.id))
            : targets.map(target => room.map?.tokens.find(token => token.id === target.actor?.tokenId)).filter((token): token is typeof source => !!token)
          const tokenHasPreventMovement = (token: MapToken): boolean => {
            const keys = new Set<string>()
            if (token.binding?.kind === 'character') keys.add(`pc:${token.binding.characterName}`)
            else if (token.binding?.kind === 'enemy') keys.add(`enemy:${token.binding.enemyId}`)
            else {
              keys.add(`enemy:${token.id}`)
              keys.add(`enemy:unbound:${token.id}`)
            }
            const matchedTarget = targets.find(t => t.actor?.tokenId === token.id)
            if (matchedTarget?.actor) keys.add(toActorKey(matchedTarget.actor))
            const pool = matchedTarget?.statuses?.length ? [...statuses, ...matchedTarget.statuses] : statuses
            return pool.some(s => keys.has(s.actorKey) && s.effects?.some(e => e.kind === 'prevent_movement'))
          }
          for(const token of moving) {
            if(token.id === source.id) continue
            if(tokenHasPreventMovement(token)) continue
            const dx=token.x+mapTokenSize(token)/2-source.x-mapTokenSize(source)/2
            const dy=token.y+mapTokenSize(token)/2-source.y-mapTokenSize(source)/2
            const dist=Math.hypot(dx,dy)
            if(dist===0) continue
            const ux=dx/dist, uy=dy/dist
            const steps=block.target === 'area'
              ? block.direction === 'knockback' ? Math.max(1,Math.ceil(radius!+1-dist)) : Math.max(0,Math.ceil(dist-1))
              : block.direction === 'knockback' ? block.cells : Math.min(block.cells,Math.max(0,Math.floor(dist)-1))
            const sign=block.direction === 'knockback' ? 1 : -1
            const collision=block.target === 'area' ? block.collision ?? 'pass_through' : 'pass_through'
            const origin={x:token.x,y:token.y}
            let destination=origin
            let previous=origin
            for(let cell=1;cell<=steps;cell++) {
              const candidate={x:Math.round(origin.x+ux*sign*cell),y:Math.round(origin.y+uy*sign*cell)}
              if(candidate.x===previous.x && candidate.y===previous.y) continue
              previous=candidate
              const size=mapTokenSize(token)
              const mapSize=options.mapSize ?? MAP_SIZE
              if(candidate.x<0 || candidate.y<0 || candidate.x>mapSize-size || candidate.y>mapSize-size) break
              const occupied=room.map.tokens.some(other => other.id !== token.id &&
                candidate.x < other.x+mapTokenSize(other) && candidate.x+size > other.x &&
                candidate.y < other.y+mapTokenSize(other) && candidate.y+size > other.y)
              // Pulls end on the source-facing edge, even if pass-through is enabled.
              if(block.direction==='pull' && occupied &&
                candidate.x < source.x+mapTokenSize(source) && candidate.x+size > source.x &&
                candidate.y < source.y+mapTokenSize(source) && candidate.y+size > source.y) break
              if(occupied && collision==='stop') break
              if(!occupied) destination=candidate
            }
            const {x,y}=destination
            if(x===token.x && y===token.y) continue
            options.onTokenMove?.(token.id,block.direction)
            submit({type:'map.token.update',id:token.id,patch:{x,y}})
            token.x=x; token.y=y
          }
          step.text=block.target === 'area'
            ? `${termZh(ACTION_MODE_ZH, block.direction)}${termZh(ACTION_MODE_ZH, block.faction ?? 'all')}范围目标`
            : `${termZh(ACTION_MODE_ZH, block.direction)} ${block.cells} 格`
          break
        }
        case 'adjust_clock': {
          const clock=room.clocks.find(item=>item.name===block.clockName)
          if(block.mode==='create'&&!clock) {
            const created={id:crypto.randomUUID(),name:block.clockName,value:0,max:block.max??4}
            submit({type:'clock.create',id:created.id,name:created.name,max:created.max})
            room.clocks.push(created)
          } else if(clock&&block.mode==='reset') {
            submit({type:'clock.reset',id:clock.id})
            clock.value=0
          } else if(clock&&block.mode==='delete') {
            submit({type:'clock.delete',id:clock.id})
            room.clocks.splice(room.clocks.indexOf(clock),1)
          } else if(clock&&block.mode==='tick') {
            const delta=block.delta??1
            for(let n=0;n<Math.abs(delta);n++) submit({type:'clock.adjust',id:clock.id,delta:delta>0?1:-1})
            clock.value=Math.max(0,Math.min(clock.max,clock.value+delta))
          }
          step.text=`${termZh(ACTION_MODE_ZH, block.mode)}倒计时「${block.clockName}」`
          break
        }
        case 'broadcast_log': submit({type:'room.appendLog',text:block.title?`${block.title}：${block.text}`:block.text,tag:block.tag}); step.text=block.title?`${block.title}：${block.text}`:block.text; break
      }
    }
  }
  await execute(script.body)
  flush()
  return {trace,undo,statuses,targets,aborted,mapTokens:room.map?.tokens}
}
