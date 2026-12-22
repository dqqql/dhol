import { lazy, Suspense, useState } from 'react'
import { characterTierFromLevel, type ActionScript, type ActorStatus, type CharacterRestAction, type CharacterSummary, type RoomRestMode, type RoomStatusDef, type TrackResource } from '@dhgc/shared/desktop'
import CharacterSummaryCard from './CharacterSummaryCard'
import NotesLoadingDialog from './NotesLoadingDialog'
import { charactersOnPage, pageCount } from './pagination'

const CharacterNotesDialog = lazy(() => import('./CharacterNotesDialog'))

export default function CharacterPanelBoard({ roomId, characters, page, ready, targetingActive = false, selectedTargetKey = null, onSelectTarget, onPage, onHope, onMark, onDetail, onActions, onDelete, onAddIndicator, onAdjustIndicator, onQuickRollStat, bindings = {}, playerId = '', isGm = false, canOperateUnbound = true, actionEditorEnabled = false, statusAutomationEnabled = false, statusDefs = [], characterActions = {}, statuses = [], onApplyStatus, onRemoveStatus, activeRest = null, myBoundCharacterName, onSetRest, onRestAction }: {
  roomId: string
  characters: CharacterSummary[]
  page: number
  ready: boolean
  targetingActive?: boolean
  selectedTargetKey?: string | null
  onSelectTarget?: (character: CharacterSummary) => void
  onPage: (page: number) => void
  onHope: (character: CharacterSummary, delta: 1 | -1) => void
  onMark: (character: CharacterSummary, resource: TrackResource, index: number, marked: boolean) => void
  onDetail: (character: CharacterSummary) => void
  onActions?: (character: CharacterSummary) => void
  onDelete: (character: CharacterSummary) => void
  onAddIndicator: (character: CharacterSummary, name: string, value: number) => void
  onAdjustIndicator: (character: CharacterSummary, id: string, delta: 1 | -1) => void
  onQuickRollStat: (character: CharacterSummary, statName: string, statVal: string) => void
  bindings?: Record<string, string>
  playerId?: string
  isGm?: boolean
  canOperateUnbound?: boolean
  actionEditorEnabled?: boolean
  statusAutomationEnabled?: boolean
  statusDefs?: readonly RoomStatusDef[]
  characterActions?: Record<string, ActionScript[]>
  statuses?: ActorStatus[]
  onApplyStatus?: (status: Omit<ActorStatus, 'createdAt'>) => void
  onRemoveStatus?: (status: ActorStatus) => void
  activeRest?: RoomRestMode | null
  myBoundCharacterName?: string
  onSetRest?: (rest: RoomRestMode | null) => void
  onRestAction?: (character: CharacterSummary, action: CharacterRestAction) => void
}) {
  const [deleteTarget, setDeleteTarget] = useState<CharacterSummary | null>(null)
  const [notesTarget, setNotesTarget] = useState<CharacterSummary | null>(null)
  const pages = pageCount(characters.length)
  const safePage = Math.min(page, pages - 1)
  const myCharacter = myBoundCharacterName
    ? characters.find(character => character.name === myBoundCharacterName)
    : undefined
  const myTier = myCharacter ? characterTierFromLevel(myCharacter.level) : 1

  const restBar = isGm && onSetRest ? (
    <div className="rest-controls" role="group" aria-label="休整控制">
      <button
        type="button"
        className={`rest-btn${activeRest === 'short' ? ' is-active' : ''}`}
        aria-pressed={activeRest === 'short'}
        disabled={!ready || activeRest === 'long'}
        onClick={() => onSetRest(activeRest === 'short' ? null : 'short')}
      >
        {activeRest === 'short' ? '结束短休' : '开始短休'}
      </button>
      <button
        type="button"
        className={`rest-btn${activeRest === 'long' ? ' is-active' : ''}`}
        aria-pressed={activeRest === 'long'}
        disabled={!ready || activeRest === 'short'}
        onClick={() => onSetRest(activeRest === 'long' ? null : 'long')}
      >
        {activeRest === 'long' ? '结束长休' : '开始长休'}
      </button>
    </div>
  ) : !isGm && activeRest && myCharacter && onRestAction ? (
    <div className="rest-controls rest-controls--player" role="group" aria-label={activeRest === 'short' ? '短休动作' : '长休动作'}>
      <button
        type="button"
        className="rest-btn"
        disabled={!ready}
        title={activeRest === 'short' ? `恢复生命（1d4+${myTier}）` : '清除全部已标记生命'}
        onClick={() => onRestAction(myCharacter, 'heal_hp')}
      >
        {activeRest === 'short' ? '恢复生命' : '回满生命'}
      </button>
      <button
        type="button"
        className="rest-btn"
        disabled={!ready}
        title={activeRest === 'short' ? `缓解压力（1d4+${myTier}）` : '清除全部已标记压力'}
        onClick={() => onRestAction(myCharacter, 'clear_stress')}
      >
        {activeRest === 'short' ? '缓解压力' : '清零压力'}
      </button>
      <button
        type="button"
        className="rest-btn"
        disabled={!ready}
        title={activeRest === 'short' ? `修理护甲（1d4+${myTier}）` : '清除全部已标记护甲'}
        onClick={() => onRestAction(myCharacter, 'repair_armor')}
      >
        {activeRest === 'short' ? '修理护甲' : '修满护甲'}
      </button>
      <button
        type="button"
        className="rest-btn"
        disabled={!ready}
        title="希望点 +1（封顶 6）"
        onClick={() => onRestAction(myCharacter, 'gain_hope_1')}
      >
        +1 希望
      </button>
      <button
        type="button"
        className="rest-btn"
        disabled={!ready}
        title="希望点 +2（封顶 6）"
        onClick={() => onRestAction(myCharacter, 'gain_hope_2')}
      >
        +2 希望
      </button>
    </div>
  ) : null

  return <section aria-label="玩家" className="players-section">
    <div className="section-head">
      <div className="section-head__main">
        <h2 className="section-title">玩家</h2>
        {restBar}
      </div>
    </div>
    {!characters.length ? (
      <div className="empty-state"><h2>暂无角色</h2></div>
    ) : (
    <>
    <div className="character-grid">
      {charactersOnPage(characters, safePage).map(character => {
        const key = `${character.name}:${character.generation}`
        const owner = bindings[character.name]
        const canOperate = isGm || owner === playerId || canOperateUnbound
        return (
          <CharacterSummaryCard
            key={key}
            character={character}
            ready={ready}
            canOperate={canOperate}
            targetingActive={targetingActive}
            isSelectedTarget={selectedTargetKey === key}
            onSelectTarget={onSelectTarget ? () => onSelectTarget(character) : undefined}
            onHope={delta => onHope(character, delta)}
            onMark={(resource, index, marked) => onMark(character, resource, index, marked)}
            onDetail={() => onDetail(character)}
            onActions={onActions && canOperate ? () => onActions(character) : undefined}
            onNotes={() => setNotesTarget(character)}
            onDelete={() => setDeleteTarget(character)}
            onAddIndicator={(name, value) => onAddIndicator(character, name, value)}
            onAdjustIndicator={(id, delta) => onAdjustIndicator(character, id, delta)}
            onQuickRollStat={onQuickRollStat}
            actionEditorEnabled={actionEditorEnabled}
            statusAutomationEnabled={statusAutomationEnabled}
            statusDefs={statusDefs}
            equippedActionCount={(characterActions[character.name] ?? []).filter(action => action.equipped).length}
            statuses={statuses.filter(status => status.actorKey === `pc:${character.name}`)}
            onApplyStatus={canOperate ? onApplyStatus : undefined}
            onRemoveStatus={canOperate ? onRemoveStatus : undefined}
          />
        )
      })}
    </div>
    {notesTarget && <Suspense fallback={<NotesLoadingDialog name={notesTarget.name} onClose={() => setNotesTarget(null)} />}><CharacterNotesDialog key={`${roomId}:${notesTarget.name}`} storageKey={`dhol-notes-${roomId}-${encodeURIComponent(notesTarget.name)}`} name={notesTarget.name} onClose={() => setNotesTarget(null)} /></Suspense>}
    {pages > 1 && (
      <nav className="pagination" aria-label="角色分页">
        <button type="button" disabled={safePage === 0} onClick={() => onPage(safePage - 1)}>上一页</button>
        <span>第 {safePage + 1} / {pages} 页</span>
        <button type="button" disabled={safePage === pages - 1} onClick={() => onPage(safePage + 1)}>下一页</button>
      </nav>
    )}
    </>
    )}

    {/* 移除角色确认弹窗 */}
    {deleteTarget && (
      <div className="modal-overlay show">
        <div className="modal-box modal-box--sm">
          <div className="modal-bar">
            <h2>移除角色</h2>
            <button type="button" onClick={() => setDeleteTarget(null)}>关闭</button>
          </div>
          <div className="modal-content">
            <p style={{ fontSize: '16px', fontWeight: 700 }}>
              确定移除角色【<span style={{ color: 'var(--red)' }}>{deleteTarget.name}</span>】？此操作将清空其席位。
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button type="button" onClick={() => setDeleteTarget(null)}>取消</button>
              <button type="button" className="btn-alert-confirm" onClick={() => { onDelete(deleteTarget); setDeleteTarget(null) }}>移除</button>
            </div>
          </div>
        </div>
      </div>
    )}
  </section>
}
