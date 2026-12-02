# dsh-todo-panel

English | [中文](#中文)

A [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) bundle that adds a **Todos** panel to the Web UI sidebar.

- Record todo items in a composer; each item can carry an optional due time.
- Mark items done (and restore them); done items are kept until deleted.
- Live time hints: items past their due time are shown in the error color with an "Overdue by …" label, items due within a day in the warning color, today/tomorrow items with their clock time.
- Right-click any todo (also the ContextMenu key or Shift+F10) and choose **Execute in workspace**: pick a workspace and a new conversation opens there with that todo — deadline included — as a ready-to-send prompt.
- Filters: All / Active / Done.
- AI integration: the agent can read and update the same list through a `todo` tool (list / add / update / remove); items it creates are marked "Added by AI". Top-level conversations also receive a bounded pending-todos summary in their system prompt. Both are on by default; configure `tools`, `prompt`, `promptMaxItems`, `promptMaxChars`, `promptIncludeDone`, `promptInSubagents`, `promptOrder` and `promptLanguage` in the plugin's config to tune or disable them.
- Items are stored on this machine in a JSON file under the DSH home directory — `.dsh/dsh-todo-panel/items.json` (atomic writes; reads are sanitized and capped). The Host half serves it over a same-origin API, so the list follows the app across restarts and changing local ports, in any browser that opens the GUI. The panel itself sends no model requests; with the prompt section enabled, the summary (item texts, due times) becomes part of the conversation context delivered to your model provider — turn `prompt` off to keep todos strictly local.

The panel is registered through the `sidebar.panellist` slot (the sidebar icon) and the keyed `main` slot (the page), so it appears beside the shipped panels and follows the host theme and language (zh / en).

## vs. the built-in todo_write tool

DeepSeek Harness also ships a first-party `todo_write` tool: a **session-scoped** plan that the owning agent rewrites wholesale and that lives in the session log. This plugin is the other half of the picture: a **machine-level** list the user curates in a panel, shared by every conversation and persistent across restarts. `todo_write` plans one session's work; `todo` reads and updates what the user actually has open. The two can coexist — their names differ.

## Install

Once the package is on npm:

```bash
dsh plugin --profile web add @guoyle/dsh-todo-panel
```

While in development, install the local directory through **Plugins → Add plugin** in the app.

A local-directory install links the checkout: run `npm install` inside the package first, so its dependencies resolve when the Host imports the entry at startup.

## 中文

为 DeepSeek Harness 提供**待办事项**侧栏面板的插件。

- 在输入区记录待办事项，可为每一条设置截止时间。
- 勾选标注已办，也可以恢复为未办；已办事项保留在列表中，删除才移除。
- 实时时间提示：已逾期的事项用错误色标注「已逾期 …」，一天内到期的用警告色，今天/明天到期的事项显示具体钟点。
- 右击任意待办（键盘：ContextMenu 键或 Shift+F10）选择**在工作空间中执行**：从子菜单挑一个工作区，即在该工作区新建会话，并把该待办（含截止时间）作为待发送的提示词。
- 提供全部 / 未办 / 已办筛选。
- AI 集成：模型可通过 `todo` 工具读写同一份列表（list / add / update / remove），由 AI 创建的条目会标注「AI 添加」；顶层会话的系统提示中会注入有界的未办摘要。两项默认开启，可在插件配置中调整或关闭：`tools`、`prompt`、`promptMaxItems`、`promptMaxChars`、`promptIncludeDone`、`promptInSubagents`、`promptOrder`、`promptLanguage`。
- 数据以 JSON 文件保存在本机的 DSH 目录 `.dsh/dsh-todo-panel/items.json`（原子写入；读取有清洗和条数上限）。Host 半通过同源 API 提供读写，因此重启应用、更换本地端口后列表依然保留，任何打开界面的浏览器看到的都是同一份数据。面板本身不发起模型请求；但开启提示注入后，摘要（待办文本与截止时间）会随会话上下文提交给模型服务商——关闭 `prompt` 可让待办完全只在本地。

面板通过 `sidebar.panellist` 插槽（侧栏图标）和 `main` 键控插槽（页面）注册，与内置面板并列显示，并跟随宿主主题与语言（zh / en）。
