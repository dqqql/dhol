# 房间席位协议

新版桌面在创建、恢复和加入请求中发送 `seatProtocol: 1`。创建/恢复直接返回携带 `seat: 'gm'` 的会话；普通加入先获取房间身份，再展示选座页。选座后的加入请求携带 `seat: 'gm' | 'character:<角色名>'`，服务端把协议标记和席位写入签名会话。

`GET /api/v2/rooms/:inviteCode/seats` 返回房间名称、房间 ID、邀请码和在线占用情况，不需要先建立 WebSocket。HTTP 加入时检查席位存在及占用情况，WebSocket 握手时再次原子检查。竞争失败通过关闭码 `4004` 和 `SEAT_OCCUPIED` / `SEAT_NOT_FOUND` 中文原因返回客户端，浏览器回到选座页。

占用数据来自 Durable Object 的 WebSocket attachments，支持 hibernation。权限和角色归属从在线席位同步到既有 `gmId` / `characterBindings` 数据结构，沿用房间 PL 权限设置。角色更新保留席位；删除角色、连接关闭或连接错误释放席位。

`room.evictSeat` 仅允许当前 GM 席位调用，可空出角色席位。目标收到 `seat.evicted` 和关闭码 `4003 / SEAT_EVICTED`；客户端停止重连并显示选座提示。命令持久化回执，重复请求不会踢走后来入座的人。

## stable / beta 兼容

stable 与 beta 共用 Worker 和 DO，不能按前端发布通道假定后端协议版本。未声明席位协议的旧请求、旧签名会话、旧 WS 连接和旧绑定/GM 命令继续走原流程；新版协议连接拒绝局内手动绑定与 GM 转让。已有 stable 在线 GM 和已有角色归属也会在新版席位列表中显示为占用，避免滚动升级时重复入座。原角色投递、房间存储和备份格式保留。

浏览器按 `dhol:seat:<roomId>` 保存上次选择，刷新页面只预选身份，不自动复用已连接会话。顶栏「切换身份」卸载房间连接并返回选座；Token 与角色卡/怪物手牌的地图关联功能保留。
