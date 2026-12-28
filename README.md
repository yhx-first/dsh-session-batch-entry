# dsh-session-batch-entry

中文 | [English](README.en.md)

为 DeepSeek Harness 的左侧边栏加一个 **「会话批量管理」** 入口按钮。点一下，会在 DSH 内置浏览器打开本地管理页：搜索、筛选、勾选（支持 Shift 连选），批量归档、恢复、删除会话或导出 CSV，并与左侧会话树的筛选状态双向联动。

> 不是再开一个外置窗口：管理页就在当前会话的右侧边栏浏览器标签里。

## 功能

- **左侧边栏入口**：安装后，左侧全局面板列表会多出一个「会话批量管理」按钮（在「自动化任务」下方）。
- **会话栏刷新按钮**：左侧「会话」标题栏会多出一个刷新按钮；重载后自动恢复右侧管理页并让列表每 10 秒自动刷新。
- **以会话批量管理为准同步左侧**：管理页「全部 / 在侧边栏 / 已归档」与左侧「视图选项 → 全部对话（显示已归档）/ 隐藏已归档 / 仅显示已归档」双向联动；「全部」显示所有有标题会话（含已归档），无标题/未命名会话不显示、不计入统计。
- **新会话默认工作区**：未显式指定工作区时，优先选中名为 `dsh-test` 的已注册工作区（在 `client.js` 顶部修改 `DEFAULT_WORKSPACE_NAME` 可改）。
- **会话总览**：读取 DSH 的会话目录和 `storages/workspace.json`，显示全部 / 在侧边栏 / 已归档 / 重复标题 / 7 天前 / 小于 10 KB / 无标题等视图。
- **搜索与排序**：按标题、目录或 ID 搜索；按最近更新、创建时间、体积或标题排序。
- **多选**：逐条勾选、Shift 连选、全选当前、反选、清空。
- **批量操作**：
  - **批量归档**：写入 DSH 的 `archivedSessionIds` 并从侧边栏移除，可随时恢复。
  - **恢复归档**：移回原工作区和侧边栏。
  - **删除选中（回收站）**：文件夹移到备份目录的回收站，可恢复。
  - **彻底删除**：二次确认后永久移除会话文件夹。
  - **导出 CSV**：导出当前列表或所选会话的清单。
- **自动备份**：每次改动 `workspace.json` 前，都会先复制一份到备份目录的 `workspace-backups/`。

## 安装

### 在 DSH 里安装

打开 **插件 → 添加插件**，输入仓库地址：

```
https://github.com/yhx-first/dsh-session-batch-entry
```

安装并启用后，左侧边栏就会出现「会话批量管理」按钮。

### 命令行安装

```sh
dsh plugin --profile desktop add github:yhx-first/dsh-session-batch-entry
```

## 使用

1. 点击左侧边栏的 **会话批量管理**。
2. DSH 会回到当前对话，并在右侧边栏的内置浏览器中打开 `http://127.0.0.1:18765/`。
3. 搜索或筛选 → 勾选会话 → 点「批量归档」「删除选中（回收站）」「彻底删除」等按钮并确认。
4. 管理页筛选与左侧「视图选项」同步：全部 ↔ 全部对话（显示已归档），在侧边栏 ↔ 隐藏已归档，已归档 ↔ 仅显示已归档。

如果 DSH 主窗口还没刷新侧边栏列表，重启或在会话间切换一下即可让归档/删除结果生效。

## 数据与安全

- 管理页是一个仅监听 `127.0.0.1:18765` 的本地 HTTP 服务（由插件 Host 端自动启动，随插件卸载关闭）。
- 数据只在本机读写，不发任何网络请求。
- 默认备份目录：`~/.dsh/session-batch-manager-backups/`
  - `workspace-backups/`：每次操作前的 `workspace.json` 副本
  - `回收站/`：通过「删除选中（回收站）」移走的会话文件夹
  - `operations.jsonl`：操作记录
  - `restore-map.json`：恢复映射
- 「彻底删除」会直接删除会话文件夹，无法恢复会话内容；请确认勾选无误。
- 使用前请先备份你的 DSH 数据目录。

## 配置（可选）

| 环境变量 | 默认值 | 说明 |
| --- | --- | --- |
| `DSH_SESSION_BATCH_PORT` | `18765` | 本地服务端口。改动后需同步修改 `client.js` 的 `MANAGER_URL`。 |
| `DSH_SESSION_BATCH_HOME` | `~/.dsh` | DSH 数据目录（用多个 DSH home 时可指定）。 |
| `DSH_SESSION_BATCH_BACKUP` | `~/.dsh/session-batch-manager-backups` | 备份与回收站根目录。 |

## 兼容性

- 已在 Windows 上的 DeepSeek Harness 0.4.0-rc.1 Desktop + 内置侧边栏浏览器测试。
- 依赖 DSH 的 `workspace.json` / 会话目录结构；DSH 大版本更新后如结构变化可能需要适配。
- 需要 DSH Desktop 的右侧边栏 Browser 插件（默认启用）。

## 开发

仓库结构：

```
index.js          Host：随插件加载启动 127.0.0.1:18765 本地管理服务
client.js         Client：左侧边栏入口按钮与内置浏览器打开逻辑
server.cjs        本地管理服务（会话列表 / 归档 / 恢复 / 删除 / 导出）
index.html        会话批量管理页面
cordis.patch.yml  DSH bundle patch
```

需要 Node.js 20+ 与 DSH 0.4.x。本地调试时在仓库根目录运行：

```sh
node -e "require('./server.cjs').startServer().then(h => console.log('listening', h.port))"
```

## License

[MIT](./LICENSE)
