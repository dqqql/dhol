import { lazy, Suspense, useState } from 'react'
import type { ActionScript, ActorStatus, CharacterSummary, RoomStatusDef, TrackResource } from '@dhgc/shared/desktop'
import CharacterSummaryCard from './CharacterSummaryCard'
import NotesLoadingDialog from './NotesLoadingDialog'
import { charactersOnPage, pageCount } from './pagination'

const CharacterNotesDialog = lazy(() => import('./CharacterNotesDialog'))

export default function CharacterPanelBoard({ roomId, characters, page, ready, targetingActive = false, selectedTargetKey = null, onSelectTarget, onPage, onHope, onMark, onDetail, onActions, onDelete, onAddIndicator, onAdjustIndicator, onQuickRollStat, bindingEnabled = false, bindings = {}, playerId = '', isGm = false, canOperateUnbound = true, memberNames = {}, onBindOwner, actionEditorEnabled = false, statusAutomationEnabled = false, statusDefs = [], characterActions = {}, statuses = [], onApplyStatus, onRemoveStatus }: {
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
  bindingEnabled?: boolean
  bindings?: Record<string, string>
  playerId?: string
  isGm?: boolean
  canOperateUnbound?: boolean
  memberNames?: Record<string, string>
  onBindOwner?: (character: CharacterSummary, playerId: string | null) => void
  actionEditorEnabled?: boolean
  statusAutomationEnabled?: boolean
  statusDefs?: readonly RoomStatusDef[]
  characterActions?: Record<string, ActionScript[]>
  statuses?: ActorStatus[]
  onApplyStatus?: (status: Omit<ActorStatus, 'createdAt'>) => void
  onRemoveStatus?: (status: ActorStatus) => void
}) {
  const [deleteTarget, setDeleteTarget] = useState<CharacterSummary | null>(null)
  const [notesTarget, setNotesTarget] = useState<CharacterSummary | null>(null)
  const pages = pageCount(characters.length)
  const safePage = Math.min(page, pages - 1)
  const myBoundName = Object.entries(bindings).find(([, owner]) => owner === playerId)?.[0]

  if (!characters.length) return <section className="empty-state"><h2>暂无角色</h2></section>

  return <section aria-label="玩家" className="players-section">
    <div className="section-head">
      <h2 className="section-title">玩家</h2>
    </div>
    <div className="character-grid">
      {charactersOnPage(characters, safePage).map(character => {
        const key = `${character.name}:${character.generation}`
        const owner = bindings[character.name]
        const canOperate = isGm || owner === playerId || canOperateUnbound
        const binding = !bindingEnabled || !onBindOwner ? undefined : owner === playerId
          ? { label: '已绑定', title: '点击解绑', disabled: false, own: true, onClick: () => onBindOwner(character, null) }
          : owner ? isGm
            ? { label: `解绑 (${memberNames[owner] ?? '玩家'})`, title: '主持人解绑角色', disabled: false, own: false, onClick: () => onBindOwner(character, null) }
            : { label: '已被占用', title: '该角色卡已被其他玩家绑定', disabled: true, own: false, onClick: () => undefined }
          : { label: '绑定', title: myBoundName ? '每个账号仅可绑定一张角色卡' : '绑定此角色卡', disabled: Boolean(myBoundName), own: false, onClick: () => onBindOwner(character, playerId) }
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
            binding={binding}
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
