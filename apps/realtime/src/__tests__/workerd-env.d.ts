import type { RoomV2DurableObject } from '../room-v2'
import type { AdminHubDurableObject } from '../admin-hub'

declare module 'cloudflare:test' {
  interface ProvidedEnv {
    ROOMS_V2: DurableObjectNamespace<RoomV2DurableObject>
    ADMIN_HUB: DurableObjectNamespace<AdminHubDurableObject>
    ADMIN_SECRET: string
    SESSION_SECRET: string
  }
}
