import { useRef, useState } from 'react'
import {
  BUILTIN_PROFESSIONS,
  MAP_CLASS_IMAGES,
  MAP_MONSTER_IMAGES,
  MAX_ROOM_TOKEN_ASSETS,
  TOKEN_ASSET_IMAGE_MAX_LENGTH,
  type CharacterSummary,
  type RoomTokenAsset,
  type TokenAssetCategory,
} from '@dhgc/shared/desktop'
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

async function compressTokenImageToWebp(file: File): Promise<string> {
  const bitmap = await new Promise<HTMLImageElement>((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => { URL.revokeObjectURL(url); resolve(img) }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('无法读取该图片')) }
    img.src = url
  })
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('浏览器不支持图片压缩')

  for (const dim of [256, 192, 128]) {
    canvas.width = dim
    canvas.height = dim
    const side = Math.min(bitmap.naturalWidth, bitmap.naturalHeight)
    const sx = (bitmap.naturalWidth - side) / 2
    const sy = (bitmap.naturalHeight - side) / 2
    ctx.clearRect(0, 0, dim, dim)
    ctx.drawImage(bitmap, sx, sy, side, side, 0, 0, dim, dim)
    for (const quality of [0.82, 0.68, 0.52]) {
      const encoded = `avatar-circle:${canvas.toDataURL('image/webp', quality)}`
      if (encoded.length <= TOKEN_ASSET_IMAGE_MAX_LENGTH) return encoded
    }
  }
  const fallback = `avatar-circle:${canvas.toDataURL('image/jpeg', 0.65)}`
  if (fallback.length <= TOKEN_ASSET_IMAGE_MAX_LENGTH) return fallback
  throw new Error('图片压缩后仍超出大小限制，请换用更小的图片')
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
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [showBuiltins, setShowBuiltins] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const activeTab: TokenAssetCategory = isGm ? tab : 'player'
  const visibleAssets = assets.filter(item => item.category === activeTab)
  const portraitCharacters = activeTab === 'player' ? characters.filter(item => Boolean(item.avatar)) : []
  const atLimit = assets.length >= MAX_ROOM_TOKEN_ASSETS
  const builtinList = activeTab === 'enemy' ? MAP_MONSTER_IMAGES : MAP_CLASS_IMAGES

  async function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setError(null)
    if (atLimit) {
      setError(`素材库已达上限（最多 ${MAX_ROOM_TOKEN_ASSETS} 张）`)
      return
    }
    setUploading(true)
    try {
      const image = await compressTokenImageToWebp(file)
      const fallbackName = file.name.replace(/\.[^.]+$/, '').trim().slice(0, 48) || '未命名素材'
      const finalName = uploadName.trim().slice(0, 48) || fallbackName
      const ok = onUploadAsset({
        id: crypto.randomUUID(),
        name: finalName,
        category: activeTab,
        image,
      })
      if (ok) setUploadName('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '上传图片失败')
    } finally {
      setUploading(false)
    }
  }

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
        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          aria-label="上传 Token 图片"
          hidden
          onChange={event => void handleFileChange(event)}
        />
        <button
          type="button"
          className="room-map-btn-sm button--primary"
          disabled={!connected || uploading || atLimit}
          onClick={() => fileInputRef.current?.click()}
          title={atLimit ? `已达上限（${MAX_ROOM_TOKEN_ASSETS} 张）` : '上传图片并自动压缩为 WebP'}
        >
          {uploading ? '压缩中…' : '上传图片'}
        </button>
      </div>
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
