# 鸬鹚 Cormorant

一个用于 ChatGPT 的 Chrome 扩展。

主要功能：

- 批量出图：按模板和变量列表，自动逐条新建对话并触发生成。
- 导出对话：把 ChatGPT 对话导出为 Markdown 压缩包，图片会一并打包。
- 清理对话：同步对话列表，按标题筛选并批量删除。

扩展会在 `chatgpt.com` 右下角显示悬浮面板。面板支持最小化、任务进度显示、每日 banner 切换和基础状态恢复。

## 安装使用

```bash
pnpm install
pnpm build
```

然后在 Chrome 中加载扩展：

1. 打开 `chrome://extensions/`
2. 开启「开发者模式」
3. 点击「加载已解压的扩展程序」
4. 选择 `build/chrome-mv3-prod`
5. 打开并登录 `https://chatgpt.com`

开发模式：

```bash
pnpm dev
```

加载目录改为 `build/chrome-mv3-dev`。

## 批量出图

适合「一个提示词模板 + 多个变量」的场景。

1. 打开 ChatGPT 页面右下角的鸬鹚面板。
2. 进入「批量出图」。
3. 在模板中使用 `{{var}}` 作为变量占位符。
4. 在变量框中每行输入一个变量。
5. 设置最短/最长等待秒数。
6. 点击「开始批量出图」。

运行逻辑：

- 自动新建对话
- 自动填入当前提示词
- 自动提交
- 等待指定随机秒数
- 继续下一条

如果触发限流，面板会暂停并显示倒计时；到时间后会尝试继续。

## 导出对话

进入「导出对话」后选择导出方式：

- 全部对话一个压缩包
- 每个对话一个压缩包

点击「继续导出」后，扩展会通过 ChatGPT 后端接口获取对话内容，并生成 Markdown 文件。对话中的图片会下载到压缩包内的 `assets/` 目录。

如果部分对话下载失败，可以点击「修复失败下载」重试失败项。

## 清理对话

进入「清理对话」：

1. 点击「获取对话」同步列表。
2. 使用标题关键字筛选。
3. 点击「选择筛选结果」。
4. 点击「删除选中」。
5. 在确认弹层中确认删除。

「清空所有选择」只会清除当前选择，不会删除对话。

## UI

- 顶部 banner 来自 `assets/banner/`。
- banner 按星期自动切换：周一到周日对应 `1.jpg` 到 `7.jpg`。
- 最小化状态默认只显示图标；有任务进度时显示百分比。
- 主配色参考黑绿白色系：`#0F0F0F`、`#202020`、`#5DD62C`、`#337418`、`#F8F8F8`。

## 常用命令

```bash
pnpm build      # 生产构建
pnpm dev        # 开发构建
pnpm package    # 打包扩展
pnpm test       # 运行测试
```

## 项目结构

```text
assets/
  banner/              # 每日 banner 图片
src/
  background.ts        # service worker
  contents/panel.tsx   # ChatGPT 页面悬浮面板
  lib/
    generate-tab.tsx   # 批量出图
    export-tab.tsx     # 导出对话
    cleanup-tab.tsx    # 清理对话
    chatgpt-api.ts     # ChatGPT API 封装
    chatgpt-dom.ts     # ChatGPT 页面 DOM 操作
    export-zip.ts      # 导出 zip
    storage.ts         # 本地状态
    ui-icons.tsx       # 内置图标
```

## 注意

- 需要先在浏览器中登录 ChatGPT。
- 批量出图运行期间不要关闭 ChatGPT 标签页。
- ChatGPT 页面结构变化可能导致自动填入、提交或删除失效。
- 删除对话会调用 ChatGPT 后端接口，请谨慎操作。
