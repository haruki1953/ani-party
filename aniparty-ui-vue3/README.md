# aniparty-ui-vue3

AniParty 前端：Vue 3 + TypeScript + Vite + pnpm + Tailwind CSS v4 + shadcn-vue（Nova 风格，默认深色、支持明暗切换）+ Pinia。

```cmd
pnpm install
pnpm dev          :: 开发服务器（Vite 5173），代理 /api /ws /data /file 到 127.0.0.1:61225
pnpm build        :: vue-tsc -b && vite build，产物输出到 ../aniparty-server-go/ap_public_dist
pnpm type-check   :: vue-tsc -b
```

## 模块速览

- `src/MainApp.vue`：整体布局（左侧顶栏 + 主区域，右侧在线用户 + 聊天室）、presence 上报、连接与设置初始化
- `src/App.vue` + `components/AccessGate.vue`：前端访问口令门
- `src/composables/useSocket.ts`：WebSocket 连接 / 指数退避重连 / 消息分发 / 顶号（4001 不重连）
- `src/stores/`：`user`（UUID / 昵称）、`library`、`player`（选择 / 跳转 / 播放意图 / 播完行为）、`chat`（chat + presence）、`settings`（纯前端设置）、`cache`（本地视频缓存）
- `src/lib/`：`format`、`identity`、`theme`（明暗主题）、`notify`（提示音 / 桌面通知 / 标题未读）、`utils`（cn）
- `src/components/`：`AppHeader`、`LibraryGrid`、`PlayerArea`、`PlaylistInfo`、`EpisodeList`、`OnlineUsers`、`ChatPanel`、`SettingsDialog`、`NicknameDialog`、`AccessGate`、`ui/`（shadcn-vue 组件）

## 约定

- 不引用任何外部 CDN / 在线字体，全部本地打包。
- 访问口令：`index.html` 的 `window.__AP_ACCESS_HASH__`（SHA-256 小写十六进制，留空即关闭）与 `window.__AP_ACCESS_NOTE__`（口令页底部的一句话，纯文本可换行，留空不显示），仅前端门帘；同文件里的主题初始化内联脚本也不要删。
- 与后端 / 数据文件对应的类型在 `src/types.ts`，改协议时同步修改 `aniparty-server-go/` 与 `docs/plan/README.md`。
- `main.ts` 必须保留 `import 'vue-sonner/style.css'`；`style.css` 顶部的 `@custom-variant data-*` 不能删（原因见根目录 `AGENTS.md`）。
- 未播放不预加载：`PlayerArea.loadCurrent` 只在 `player.pendingPlay` 为真时才设置视频源；本地缓存命中时用 blob URL 播放。
- 系统通知与本地视频缓存需要 HTTPS 或 localhost（局域网 HTTP 下浏览器不提供对应 API）。
- 仅桌面端，不做移动端适配。
