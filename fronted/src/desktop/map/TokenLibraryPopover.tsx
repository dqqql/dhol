import { useState } from 'react'
import {
  BUILTIN_PROFESSIONS,
  MAP_CLASS_IMAGES,
  MAP_MONSTER_IMAGES,
  MAX_ROOM_TOKEN_ASSETS,
  type CharacterSummary,
  type RoomTokenAsset,
  type TokenAssetCategory,
} from '@dhgc/shared/desktop'
import AvatarUpload from './AvatarUpload'
import TokenIcon from './token-icons'

const CATEGORY_LABELS: Record<TokenAssetCategory, string> = {
  player: '玩家',
  enemy: '敌人',
  npc: 'NPC',
}

const BUILTIN_LABELS: Record<string, string> = {
  ...(BUILTIN_PROFESSIONS as Record<string, string>),
  dragon: '巨龙',
  golem: '魔像',
  ghost: '幽灵',
  'dark-mage': '黑暗法师',
  demon: '恶魔',
}

export default function TokenLibraryPopover({
  isGm,
  connected,
  assets,
  characters,
  onUploadAsset,
  onDeleteAsset,
  onPlaceAsset,
  onPlaceCharacterPortrait,
  onPlaceBuiltin,
  onClose,
}: {
  isGm: boolean
  connected: boolean
  assets: readonly RoomTokenAsset[]
  characters: readonly CharacterSummary[]
  onUploadAsset: (draft: Omit<RoomTokenAsset, 'createdAt' | 'createdBy'>) => boolean
  onDeleteAsset: (id: string) => void
  onPlaceAsset: (asset: RoomTokenAsset) => void
  onPlaceCharacterPortrait: (character: CharacterSummary) => void
  onPlaceBuiltin: (spriteId: string, label: string, category: TokenAssetCategory) => void
  onClose: () => void
}) {
  const [tab, setTab] = useState<TokenAssetCategory>('player')
  const [uploadName, setUploadName] = useState('')
  const [uploadOpen, setUploadOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [showBuiltins, setShowBuiltins] = useState(false)

  const activeTab: TokenAssetCategory = isGm ? tab : 'player'
  const visibleAssets = assets.filter(item => item.category === activeTab)
  const portraitCharacters = activeTab === 'player' ? characters.filter(item => Boolean(item.avatar)) : []
  const atLimit = assets.length >= MAX_ROOM_TOKEN_ASSETS
  const builtinList = activeTab === 'enemy' ? MAP_MONSTER_IMAGES : MAP_CLASS_IMAGES

  return (
    <div id="room-map-token-library" className="room-map-token-library" role="dialog" aria-label="Token 素材库">
      <div className="room-map-token-library-header">
        <div className="room-map-token-library-tabs" role="tablist" aria-label="Token 素材分类">
          {(isGm ? (['player', 'enemy', 'npc'] as const) : (['player'] as const)).map(category => (
            <button
              key={category}
              type="button"
              role="tab"
              aria-selected={activeTab === category}
              className={`room-map-token-library-tab ${activeTab === category ? 'is-active' : ''}`}
              onClick={() => { setTab(category); setError(null) }}
            >
              {CATEGORY_LABELS[category]}
            </button>
          ))}
        </div>
        <button type="button" className="room-map-token-library-close" aria-label="关闭 Token 库" onClick={onClose}>×</button>
      </div>

      <div className="room-map-token-library-upload">
        <input
          type="text"
          className="room-map-token-library-name-input"
          placeholder={`上传到「${CATEGORY_LABELS[activeTab]}」的名称（可选）`}
          maxLength={48}
          value={uploadName}
          onChange={event => setUploadName(event.target.value)}
        />
        <button
          type="button"
          className={`room-map-btn-sm ${uploadOpen ? '' : 'button--primary'}`}
          aria-expanded={uploadOpen}
          disabled={!connected || atLimit}
          onClick={() => {
            setError(null)
            setUploadOpen(open => !open)
          }}
          title={atLimit ? `已达上限（${MAX_ROOM_TOKEN_ASSETS} 张）` : '上传并裁剪 Token 图片'}
        >
          {uploadOpen ? '收起裁剪' : '上传图片'}
        </button>
      </div>
      {uploadOpen && !atLimit && (
        <div className="room-map-token-library-cropper">
          <AvatarUpload
            buttonLabel="点击或拖入图片进行裁剪"
            confirmLabel="确认上传"
            onFileSelected={fileName => {
              const clean = fileName.replace(/\.[^.]+$/, '').trim().slice(0, 48)
              if (clean) setUploadName(prev => prev.trim() ? prev : clean)
            }}
            onConfirm={croppedImage => {
              const finalName = uploadName.trim().slice(0, 48) || '未命名素材'
              const ok = onUploadAsset({
                id: crypto.randomUUID(),
                name: finalName,
                category: activeTab,
                image: croppedImage,
              })
              if (ok) {
                setUploadName('')
                setUploadOpen(false)
              }
              return ok
            }}
          />
        </div>
      )}
      {error && <p className="room-map-token-library-error" role="alert">{error}</p>}

      <div className="room-map-token-library-grid" role="list" aria-label={`${CATEGORY_LABELS[activeTab]}素材列表`}>
        {portraitCharacters.map(character => (
          <div key={`portrait-${character.name}`} className="room-map-token-asset-card is-virtual" role="listitem">
            <div className="room-map-token-asset-thumb">
              <TokenIcon image={character.avatar!} size={44} />
              <button
                type="button"
                className="room-map-token-asset-add"
                aria-label={`放置 ${character.name}`}
                title={`将 ${character.name} 放到地图`}
                disabled={!connected}
                onClick={() => onPlaceCharacterPortrait(character)}
              >
                +
              </button>
            </div>
            <span className="room-map-token-asset-name" title={character.name}>{character.name}</span>
            <span className="room-map-token-asset-badge">角色头像</span>
          </div>
        ))}

        {visibleAssets.map(asset => (
          <div key={asset.id} className="room-map-token-asset-card" role="listitem">
            <div className="room-map-token-asset-thumb">
              <TokenIcon image={asset.image} size={44} />
              <button
                type="button"
                className="room-map-token-asset-add"
                aria-label={`放置 ${asset.name}`}
                title={`放置 ${asset.name} 到地图`}
                disabled={!connected}
                onClick={() => onPlaceAsset(asset)}
              >
                +
              </button>
              <button
                type="button"
                className="room-map-token-asset-del"
                aria-label={`删除素材 ${asset.name}`}
                title="从素材库删除"
                disabled={!connected}
                onClick={() => onDeleteAsset(asset.id)}
              >
                ×
              </button>
            </div>
            <span className="room-map-token-asset-name" title={asset.name}>{asset.name}</span>
          </div>
        ))}

        {portraitCharacters.length === 0 && visibleAssets.length === 0 && (
          <p className="room-map-token-library-empty">
            暂无「{CATEGORY_LABELS[activeTab]}」素材，可点击上方上传图片或使用下方内置图标。
          </p>
        )}
      </div>

      <div className="room-map-token-library-builtins">
        <button
          type="button"
          className="room-map-token-library-builtin-toggle"
          aria-expanded={showBuiltins}
          onClick={() => setShowBuiltins(open => !open)}
        >
          <span>{showBuiltins ? '收起内置图标 ▴' : '展开内置图标 ▾'}</span>
        </button>
        {showBuiltins && (
          <div className="room-map-token-library-grid is-compact">
            {builtinList.map(spriteId => {
              const label = BUILTIN_LABELS[spriteId] ?? spriteId
              return (
                <div key={spriteId} className="room-map-token-asset-card is-builtin">
                  <div className="room-map-token-asset-thumb">
                    <TokenIcon image={spriteId} size={36} />
                    <button
                      type="button"
                      className="room-map-token-asset-add"
                      aria-label={`放置内置图标 ${label}`}
                      title={`放置 ${label} 到地图`}
                      disabled={!connected}
                      onClick={() => onPlaceBuiltin(spriteId, label, activeTab)}
                    >
                      +
                    </button>
                  </div>
                  <span className="room-map-token-asset-name" title={label}>{label}</span>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
