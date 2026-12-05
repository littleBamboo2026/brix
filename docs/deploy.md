# brix 部署架构决策：→ Cloudflare

日期：2026-12-05 · 状态：已确认

## 1. 现状（已核实）

- 运行时：浏览器端 ES Modules + Three.js r160；**没有服务端代码**。
- 依赖：仅 three.js（本地 vendored）与开发期 jsdom（不进部署产物）。
- 状态存储：作品在浏览器内存 + `localStorage` 草稿；作品文件存到**用户自己的 GitHub 仓库**。
- 长任务 / 原生依赖：无。

## 2. 运行时需求 vs Cloudflare 能力

| 需求 | 现状 | Cloudflare 能否满足 | 依据 |
|---|---|---|---|
| 静态资源分发 | HTML / CSS / JS / 一个约 0.7 MB 的库 | 能 | Pages 静态托管 |
| 3D 渲染 | 浏览器 WebGL | 能（客户端） | 与平台无关 |
| 作品持久化 | GitHub Contents API | 能（浏览器直连） | `api.github.com` 支持 CORS |
| 用户凭据 | 用户自己的细粒度 token | 不需要平台托管 | 存在浏览器本地 |
| 服务端校验 / 数据库 | 不需要 | — | 校验在客户端完成 |

## 3. 目标选型

**Cloudflare Pages（纯静态）**，产物目录 `public/`：

```bash
npx wrangler pages project create brix --production-branch=main
npx wrangler pages deploy ./public --project-name=brix
```

放弃的方案：

- **Workers + D1/KV**：作品存到用户自己的 GitHub 已经满足需求；再引入平台侧存储会出现两份数据与同步问题。
- **Workers 代理 GitHub API**：可以把 token 藏在服务端，但那样就需要平台侧保存用户 token，
  反而扩大了凭据面；静态直连让 token 只留在用户自己的浏览器里。
- **cloudflared 隧道**：要求机器常开，不适合公开站点。

## 4. 改造点

1. 作品以 JSON 文件形式通过 GitHub Contents API 提交，路径 `{dir}/{slug}.json`。
2. token 只存 `localStorage`，提供"清除 token"按钮；导出文件与仓库中永不出现 token。
3. `_headers` 的 CSP：`default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self' https://api.github.com; object-src 'none'; base-uri 'none'; frame-ancestors 'self'`。
4. 页面资源全部相对路径；无内联脚本；Three.js 本地 vendored。
5. 自带 `404.html`，避免 Pages 把未知路径静默回落到首页。

## 5. 风险与限制

- **token 存在浏览器本地**：XSS 会威胁它。缓解手段是严格 CSP、无第三方脚本；建议用只授权单个仓库的细粒度 token。
- **无服务端校验**：导入校验全在客户端，恶意文件只能影响用户自己的作品。
- **GitHub 速率限制**：未认证 60 次/小时，认证后更高；作品较大时注意体积。
- **WebGL 不可用时没有 3D 画面**，只有数据面板。

## 6. 部署与验证

```bash
export CLOUDFLARE_API_TOKEN=...     # 最小权限：Account > Cloudflare Pages: Edit
export CLOUDFLARE_ACCOUNT_ID=...
npx wrangler pages project create brix --production-branch=main
npx wrangler pages deploy ./public --project-name=brix
```

部署后逐项用部署域名实测：`/` 200、页面引用的每个资源 200、`_headers` 的 CSP 生效且包含
`api.github.com`、未知路径 404。

## 7. 未验证项

（部署后回填）
