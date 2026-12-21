# Seat system delivery

Branch: `dqqql/seat-system`. Local commit only; no push, deployment or persistent development server.

Implemented explicit `seatProtocol: 1` opt-in, HTTP seat discovery, signed seat selection, atomic WebSocket acquisition, automatic GM/character permissions, eviction with durable duplicate receipts, disconnect release, last-seat selection memory and simplified in-room controls. Stable clients retain the original no-seat handshake, owner recovery, permissions and identity commands. Mixed-version rooms show existing stable GM/character ownership as occupied; while modern seat connections exist, identity changes must use seat selection so legacy commands cannot override an occupied modern seat.

Validation:

- `npm run check`: passed (desktop boundaries, frontend production build, realtime typecheck).
- `npm run fronted:lint`: passed.
- `npm --workspace packages/shared test`: 121 passed.
- `npm --workspace apps/realtime test`: 83 passed.
- `npm --workspace fronted test`: 280 passed.
- Additional `npm --workspace apps/realtime run test:workerd`: 38 passed, including real seat acquisition/eviction/release and the existing stable integration suite.
- `git diff --check`: passed.

The workerd runner reports its existing compatibility-date fallback and Windows temporary SQLite cleanup warnings; its tests and process exit successfully. Browser visual review was not run because no persistent development server was started.

Changed files:

- `apps/realtime/src/__tests__/room-seats.test.ts`
- `apps/realtime/src/__tests__/room-v2-workerd.test.ts`
- `apps/realtime/src/room-v2-commands.ts`
- `apps/realtime/src/room-v2-http.ts`
- `apps/realtime/src/room-v2-session.ts`
- `apps/realtime/src/room-v2.ts`
- `docs/room-seats.md`
- `fronted/src/__tests__/permissions-dialog.test.tsx`
- `fronted/src/__tests__/room-entry-transition.test.tsx`
- `fronted/src/__tests__/room-toolbar.test.tsx`
- `fronted/src/__tests__/room-v2-automation.test.ts`
- `fronted/src/__tests__/seat-picker.test.tsx`
- `fronted/src/desktop/DesktopApp.tsx`
- `fronted/src/desktop/DesktopLanding.tsx`
- `fronted/src/desktop/DesktopRoom.tsx`
- `fronted/src/desktop/SeatPickerView.tsx`
- `fronted/src/desktop/actions/ActionEditorDialog.tsx`
- `fronted/src/desktop/components/AutomationDialog.tsx`
- `fronted/src/desktop/components/PermissionsDialog.tsx`
- `fronted/src/desktop/components/RoomToolbar.tsx`
- `fronted/src/desktop/components/character-panel/CharacterPanelBoard.tsx`
- `fronted/src/desktop/components/character-panel/CharacterSummaryCard.tsx`
- `fronted/src/desktop/desktop-api.ts`
- `fronted/src/desktop/map/MapTokenEditor.tsx`
- `fronted/src/desktop/seat-picker.css`
- `fronted/src/desktop/sync/room-client.ts`
- `packages/shared/src/__tests__/room-seats.test.ts`
- `packages/shared/src/desktop.ts`
- `packages/shared/src/room-seats.ts`
- `packages/shared/src/room-v2-protocol.ts`
- `docs/seat-system-delivery.md`
