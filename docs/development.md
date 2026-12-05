# brix 开发文档

版本：v1.0 · 依据：`docs/design.md`

## 1. 开发环境

| 项 | 要求 | 本机实测 |
|---|---|---|
| Node | 20+（ES Modules） | 26.12.1 |
| npm | 10+ | 12.2.2 |
| 浏览器 | 支持 WebGL 最佳 | 本机无浏览器（见 `docs/testing.md`） |

无运行时依赖。`jsdom` 仅作为 devDependency 用于 DOM 级检查，不进入部署产物。
若 npm 镜像拒绝远程包（`EALLOWREMOTE`），使用
`npm install --registry=https://registry.npmjs.org/`。

## 2. 目录结构

```
brix/
├── public/                    ← 部署到 Cloudflare Pages 的全部内容
│   ├── index.html · 404.html · _headers
│   ├── css/app.css
│   ├── js/{errors.js, app.js, view3d.js, scene.js, model.js, catalog.js, github.js, storage.js}
│   └── vendor/three.module.min.js
├── scripts/serve.mjs          本地静态预览（零依赖）
├── tests/
│   ├── check_model.mjs        模型、放置规则、历史、导入校验
│   ├── check_github.mjs       GitHub 客户端（注入 mock fetch）
│   ├── check_scene.mjs        3D 场景图（Node，无 GPU）
│   ├── check_site.mjs         部署形态（相对路径、CSP、404 页面）
│   ├── check_serve.mjs        预览服务器按浏览器方式请求
│   └── check_dom.mjs          jsdom 驱动真实页面
├── docs/{design.md, development.md, deploy.md, testing.md}
├── wrangler.toml              Pages 配置（pages_build_output_dir = "./public"）
├── package.json · .gitignore · README.md
```

## 3. 分阶段实施（每阶段一次提交并推送）

| 阶段 | 内容 | 提交信息 |
|---|---|---|
| 1 | 设计、开发、测试计划、部署架构文档 | `docs: 项目设计与 Cloudflare 部署架构` |
| 2 | 纯逻辑层：目录、模型、GitHub 客户端、本地存储 + 检查 | `feat: 作品模型与 GitHub 存储层` |
| 3 | 前端页面、3D 视图、交互 + 检查 | `feat: 3D 搭建界面与作品面板` |
| 4 | 部署到 Cloudflare、回填测试结果、README | `docs: 部署结果与 README` |

## 4. 模块实现要点

### 4.1 `catalog.js`
零件类型（id、宽、深、板高、是否有凸点）与颜色表，纯数据。

### 4.2 `model.js`（纯函数）
- `createBuild(name)`、`addBrick`、`removeBrick`、`clearBuild`、`brickAABB`、`bricksOverlap`。
- `targetFromHit(hit, type, rot, build)`：把射线命中换算成目标格，并做自动抬升。
- `canPlace(build, brick)`：边界、高度、数量、重叠。
- `serialize(build)` / `parseBuild(input)`：导出与**严格**导入校验（失败返回错误列表，不抛异常）。
- `createHistory(limit)`：`push`、`undo`、`redo`、`canUndo`、`canRedo`。

### 4.3 `scene.js`（纯函数，THREE 作为参数）
- `buildScene(THREE, build)`：每块积木一个盒体 Mesh；全部凸点合成一个 `InstancedMesh`。
- 返回 `{ root, brickMeshes, studMesh }`，盒体带 `userData.brickId` 供拾取。
- `applyHighlight(THREE, scene, brickId)`：悬停 / 选中高亮。

### 4.4 `view3d.js`
渲染器、相机、右键拖拽轨道、滚轮缩放、raycast 拾取、幽灵预览。
`createView3D` 失败（无 WebGL）时抛错，由 `app.js` 捕获并降级为数据界面。

### 4.5 `github.js`
`createGitHubClient({ fetch, token, owner, repo, branch })`：`listBuilds(dir)`、`loadBuild(path)`、
`saveBuild(path, build, message, sha)`、`getFileSha(path)`。base64 编解码用 `TextEncoder`/`btoa`，
保证中文文件名与内容正确。

### 4.6 `storage.js`
`createStorage(store)`：草稿与设置读写，token 单独存取并可一键清除。`store` 可注入，便于测试。

### 4.7 `app.js`
状态与界面绑定；3D 不可用时保留导出/导入/GitHub/草稿功能；暴露 `window.__brix` 供检查使用。

## 5. 约定

- 资源全部相对路径；禁止内联脚本；禁止 CDN（`api.github.com` 仅作为 `connect-src` 目标）。
- 提交信息用 Conventional Commits；每阶段一次提交并推送。
- token 只存 `localStorage`，绝不写入导出文件、日志或仓库。

## 6. 调试与常见问题

| 现象 | 排查 |
|---|---|
| 页面空白、报模块错误 | 用 `npm start` 走 HTTP 访问，`file://` 下 ES Module 会被拦截 |
| 3D 区域空白 | 看横幅是否提示 WebGL 不可用；数据功能仍可用 |
| GitHub 保存 401/403 | token 作用域不足或已过期；需要该仓库的 Contents 读写 |
| GitHub 保存 409 | `sha` 过期，客户端会自动重取一次；仍失败说明远端被他人改动 |
| 导入被拒绝 | 看提示里的错误列表，逐条对应 `docs/design.md` §4.3 |
