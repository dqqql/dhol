import { routeCharacterIngest } from './character-ingest'
import { routeEnemyIngest } from './enemy-ingest'
import { routeRoomV2 } from './room-v2-http'
import { routeAdminHub } from './admin-hub-http'
import { routeAppRelease } from './app-release-http'
import { routeTable } from './table-dashboard'
import type { RoomV2Env } from './room-v2'

export { RoomV2DurableObject } from './room-v2'
export { AdminHubDurableObject } from './admin-hub'

export { TableDashboardDurableObject } from './table-dashboard'

export type Env = RoomV2Env & { TABLE_DASHBOARDS?: DurableObjectNamespace }

function legacyRoomsRetired(): Response {
  return Response.json({
    code: 'LEGACY_ROOMS_RETIRED',
    message: '旧版房间已下线，请创建新房间',
    action: 'CREATE_NEW_ROOM',
  }, { status: 410 })
}

export default {
  async fetch(request: Request, env: Env, context?: ExecutionContext): Promise<Response> {
    const table = routeTable(request, env)
    if (table) return table
    const release = await routeAppRelease(request, env, context)
    if (release) return release
    const admin = await routeAdminHub(request, env)
    if (admin) return admin
    const ingestion = await routeCharacterIngest(request, env)
    if (ingestion) return ingestion
    const enemyIngestion = await routeEnemyIngest(request, env)
    if (enemyIngestion) return enemyIngestion
    const v2 = await routeRoomV2(request, env)
    if (v2) return v2
    const pathname = new URL(request.url).pathname
    if (pathname === '/api/rooms' || pathname.startsWith('/api/rooms/')) return legacyRoomsRetired()
    return Response.json({ code: 'NOT_FOUND' }, { status: 404 })
  },
}
