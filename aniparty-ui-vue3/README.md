# aniparty-ui-vue3

AniParty 前端：Vue 3 + TypeScript + Vite + pnpm + Tailwind CSS v4 + shadcn-vue（Nova 风格，深色主题）+ Pinia。

```cmd
pnpm install
pnpm dev          :: 开发服务器，代理 /api /ws /data /file 到 127.0.0.1:61225
pnpm build        :: 类型检查 + 构建，产物输出到 ../aniparty-server-go/ap_public_dist
pnpm type-check
```

约定：

- 不引用任何外部 CDN / 在线字体，全部本地打包。
- 访问口令：`index.html` 的 `window.__AP_ACCESS_HASH__`（SHA-256 小写十六进制，留空即关闭），仅前端门帘。
- 与后端 / 数据文件对应的类型在 `src/types.ts`，改协议时同步修改 `aniparty-server-go/` 与 `docs/plan/README.md`。
- 仅桌面端，不做移动端适配。
