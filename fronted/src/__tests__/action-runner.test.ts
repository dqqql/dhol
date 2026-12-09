import { describe, expect, it } from 'vitest'
import { PLAYER_ACTION_PRESETS, type CharacterSummary, type RoomV2Model } from '@dhgc/shared/desktop'
import { runActionScript } from '../desktop/actions/action-runner'
import { applyRoomEvent } from '../desktop/state/room-store'

const character: CharacterSummary = {name:'Hero',ruleSetId:'daggerheart',generation:1,position:0,resources:{hope:3,hopeMax:6,hp:[false,false,false],stress:[false,false],armor:[false]},level:'1',profession:'Blade',evasion:'10',armorValue:'0',minorThreshold:'5',majorThreshold:'10',attributes:{agility:'2',strength:'1',finesse:'1',instinct:'0',presence:'0',knowledge:'0'},primaryWeaponName:'Sword',primaryWeaponTrait:'agility',primaryWeaponRange:'melee',primaryWeaponDamage:'1d8',secondaryWeaponName:null,secondaryWeaponTrait:null,secondaryWeaponRange:null,secondaryWeaponDamage:null,proficiency:1,spellcastTrait:'knowledge'}
const room = (): RoomV2Model => ({protocolVersion:2,roomId:'room',name:'Room',inviteCode:'CODE',expiresAt:'',seq:1,members:[],characters:[structuredClone(character)],fear:{value:0,max:12},clocks:[],dice:[],xCard:{active:false,updatedAt:null},characterBindings:{Hero:'player'}})
const target = {name:'Hero',defense:10,thresholdMajor:5,thresholdSevere:10}
describe('action runner', () => {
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
  it('submits live commands', async () => {
    const commands: unknown[]=[]
    await runActionScript({mode:'live',script:PLAYER_ACTION_PRESETS[1],actor:{kind:'character',name:'Hero'},room:room(),mockTarget:target,roll:()=>6,sync:{submit(command){commands.push(command);return 'id'}}})
    expect(commands).toEqual(expect.arrayContaining([expect.objectContaining({type:'room.batch',commands:expect.arrayContaining([expect.objectContaining({type:'character.adjustHope'})])}),expect.objectContaining({type:'dice.roll'})]))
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
})
