# 🐦 鸬鹚 Cormorant

> 像鸬鹚捕鱼一样：一声令下，反复潜入 [chatgpt.com](https://chatgpt.com) 出图，再把成果一网收回。

一个 Chrome 扩展（MV3），给 ChatGPT 加两件事：

- **批量出图** —— 按一个提示词模板逐行填入变量，循环新建对话触发出图。
- **导出对话** —— 一键把全部对话导出为 markdown 压缩包（图片打包进 `assets/`）。

面板悬浮在 chatgpt.com 右下角，两个 tab 切换，配色跟随 ChatGPT 明暗主题。

## 批量出图

适合「一个模板 + 一个动态变量 + 一批变量值」的场景。

1. 模板里用占位符 `{{var}}` 代表动态变量，例如 `生成一张图片：{{var}}`。
2. 变量框每行一个值（一行 = 一次调用）。
3. 点「开始」后循环：新建对话 → 填入当前变量 → 回车触发出图 → 随机等待
   10–15 秒 → 下一条，直到全部完成。

特性：

- 只负责**触发**生成，不等真正出图完成、也不下载图片。
- 运行状态持久化在浏览器本地，**刷新或页面崩溃后自动从上次进度续跑**；靠整页导航重载推进下一条，对 ChatGPT 这种单页应用很健壮。
- **触发出图限流时自动暂停**，解析重置时间后到点自动续跑、重试当前这一条（面板显示倒计时）。长等待期间需保持 chatgpt.com 标签页开着。

> ⚠️ 长等待靠内容脚本计时，没有后台 alarm，关掉标签页会中断续跑。

## 导出对话

点「导出全部对话(.zip)」即可。走 ChatGPT 后端 API 列出并抓取全部对话，转成
markdown（每个对话一个文件），图片二进制经后台 service worker 抓取后打包进
zip 的 `assets/<id>/`。下载用 Blob URL，无需额外下载权限。

## 技术栈

Plasmo + React 18 + TypeScript（对齐 monorepo 目标栈）。单个内容脚本注入悬浮面板，
挂在 Shadow DOM 内、用内联样式与页面完全隔离，**不触碰 ChatGPT 自身的侧边栏 DOM**。

```
src/
  background.ts        # service worker：跨域抓取图片二进制（返回 base64）
  contents/
    panel.tsx          # 唯一内容脚本：引导引擎 + 悬浮面板（批量出图 / 导出对话 两个 tab）
  lib/
    types.ts           # 共享类型
    core.ts            # 纯逻辑：变量解析 / 模板渲染 / 随机等待 / 校验 / 限流检测（28 单测）
    core.test.ts
    storage.ts         # @plasmohq/storage 运行状态读写 + 订阅
    chatgpt-dom.ts     # 页面 DOM：等待编辑器 / 填词 / 提交 / 跳新对话 / 解除限流
    engine.ts          # 引擎：每次页面加载推进一条（含限流暂停/续跑）
    controls.ts        # 开始 / 停止 / 重置
    generate-tab.tsx   # 「批量出图」tab
    export-tab.tsx     # 「导出对话」tab
    export-zip.ts      # 导出编排：拉全部 → 取全文 → 转 md → 下图 → JSZip 打包
    chatgpt-api.ts     # ChatGPT 后端 API 封装（session token / 列对话 / 取全文 / 图片 URL）
    conversation-md.ts # 把对话 mapping 树线性化成 markdown（16 单测）
    conversation-md.test.ts
    theme.ts           # 探测 ChatGPT 明暗主题 + 设计令牌
    panel-styles.ts    # 面板内联样式工厂 makeStyles(tokens)
scripts/
  generate-icon.mjs    # 零依赖生成 assets/icon.png
```

## 命令

```bash
pnpm install
pnpm dev          # 开发构建 + HMR → build/chrome-mv3-dev
pnpm build        # 生产构建 → build/chrome-mv3-prod
pnpm package      # 打包 zip
pnpm test         # 单元测试（vitest，44 个）
```

加载：`chrome://extensions/` → 开启「开发者模式」→「加载已解压的扩展程序」→
选 `build/chrome-mv3-dev`（或 `build/chrome-mv3-prod`）。

## 使用步骤

1. 在 chatgpt.com 登录后，右下角出现「🐦 鸬鹚 Cormorant」面板。
2. **批量出图** tab：填模板（含 `{{var}}`）→ 粘贴变量（每行一个）→ 按需调最短/最长等待秒数（默认 10–15）→ 点「开始」。进度实时显示 `已完成 / 总数`，可随时「停止」。
3. **导出对话** tab：点「导出全部对话(.zip)」，等进度跑完自动下载。

## 已知约束

- 依赖 ChatGPT 当前 DOM 结构（编辑器 `#prompt-textarea`、发送按钮、限流「重设」按钮等）。官方改版后若定位失败，更新 `src/lib/chatgpt-dom.ts` 里的选择器数组即可。
- 未登录或编辑器长时间未出现时，引擎会停在原地不推进，可手动「停止」。
- 导出依赖 ChatGPT 后端 API 与图片签名域名；官方调整端点/域名时需更新 `chatgpt-api.ts`、`export-zip.ts` 与 `manifest.host_permissions`。

## 为什么叫鸬鹚

鸬鹚是被渔人驯化的捕鱼鸟：一声令下便反复潜水，把鱼一条条叼回船上。这个插件做的正是同一件事——反复向 ChatGPT 下指令出图，再把成果导出收回。
