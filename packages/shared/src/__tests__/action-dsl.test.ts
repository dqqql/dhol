import { describe, expect, it } from 'vitest'
import { PLAYER_ACTION_PRESETS, renderActionSummaryZh, validateActionPackJson, validateActionScript } from '../action-dsl'
import { parseMutationCommand } from '../room-v2-protocol'
import { summaryFromSheet, resourcesFromSheet, type CharacterSheetJson } from '../character-panel'

describe('player action contract', () => {
  it('validates all presets and renders every step', () => {
    expect(PLAYER_ACTION_PRESETS).toHaveLength(6)
    for (const preset of PLAYER_ACTION_PRESETS) {
      expect(validateActionScript(preset)).toBe(preset)
      expect(renderActionSummaryZh(preset).length).toBeGreaterThan(0)
    }
  })
  it('rejects invalid dice formulas and excessive nesting', () => {
    const preset = PLAYER_ACTION_PRESETS[0]
    expect(() => validateActionScript({...preset, body:[{kind:'deal_damage',id:'bad',formula:'process.exit()',damageType:'magic'}]})).toThrow()
    expect(() => validateActionPackJson(Array.from({length:25},()=>preset))).toThrow()
  })
  it('validates new commands and strips batch envelopes', () => {
    const base={protocolVersion:2,requestId:'request'}
    expect(parseMutationCommand({...base,type:'character.saveActions',name:'Hero',generation:1,actions:PLAYER_ACTION_PRESETS})).toMatchObject({type:'character.saveActions'})
    expect(() => parseMutationCommand({...base,type:'character.saveActions',name:'Hero',generation:1,actions:PLAYER_ACTION_PRESETS.map(item=>({...item,equipped:true}))})).not.toThrow()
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
})
