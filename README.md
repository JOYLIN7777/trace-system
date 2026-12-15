# 代码与业务全链路追溯系统

从0到1搭建的企业级前后端分离Web应用，用于完整记录项目全生命周期的档案、接口、变更与运维信息，让接手开发和运维人员不依赖口头讲解即可理解业务、定位代码、复现变更、安全运维。

## 成功标准

- 宏观：接手人1周内独立理解业务、定位代码、复现历史变更、安全完成运维操作。
- 微观：随机抽一个接口，5分钟内能答出"干什么/关联谁/为何改/谁提谁改/有哪些坑"五问。
- 问题视角：提一个问题（如"上下文压缩为什么每轮触发"），3秒内看清它之前是否改过、最近谁改的、相关业务逻辑是什么。

## 信息架构（DeepWiki 式 wiki：左侧页面树 + 一次一页 + 右侧本页目录）

参考 DeepWiki-Open（`AsyncFuncAI/deepwiki-open`）、GitBook、Docusaurus 的文档站版式：左侧是完整的页面树（一眼看到全部主题），主区一次只渲染一个主题页，右侧是"本页目录"（滚动高亮）。

```
/                              项目列表：统一表格式列表（搜索 / 状态与来源筛选 / 规模与最近变更 / 新建 / 导入 JSON / 删除自建）
/projects/:code                项目概览（默认页）：是什么 + 关键数字 + 核心业务链路 + 最近变更 + 从这里开始
/projects/:code/guide          8步导读：每步一张卡（编号/目标/要点/直达入口/已读勾选）
/projects/:code/glossary       术语表：逐条解释 + 一键搜相关
/projects/:code/flows          业务链路：每条链路一页块，步骤纵向编号，可点接口/变更标签
/projects/:code/interfaces     接口档案（?open=接口ID 自动打开详情抽屉）
/projects/:code/changes        变更记录（?open=变更编号 自动打开详情抽屉）
/projects/:code/architecture   系统架构：两条核心链路 / 技术分层 / 模块地图 / 数据表（右侧目录跳转）
/projects/:code/adr            架构决策：每条 ADR 的决策与原因
/projects/:code/setup          本地启动：有序步骤
/projects/:code/deps           依赖与账号
/projects/:code/selfcheck      自测验收：题目 + 答案 + 可点依据
/projects/:code/ops            运维手册（?open=手册ID 自动打开手册弹窗）
/projects/:code/search         问题搜索（?q=问题）
```

- **左侧侧栏（页面树，可折叠）**：品牌 + 项目列表入口 + 当前项目卡片（可切换）+ 6 组导航：开始（项目概览/8步导读/术语表）、业务（业务链路/接口档案/变更记录）、架构（系统架构/架构决策）、上手（本地启动/依赖与账号/自测验收）、运维（运维手册）、工具（问题搜索）+ 底部知识助手。
- **顶栏**：面包屑（项目列表 / 项目名 / 当前页）+ 常驻搜索框（回车即跳问题搜索页）+ 问助手按钮。
- **深链**：`?open=` 打开对应档案详情（关闭即清参数）；`?q=` 问题搜索；`?sec=` 兼容旧链接。

## 关键实现

- **Wiki 版式外壳**：`src/components/wiki/WikiPage.tsx`（标题区 + 内容区 + 右侧"本页目录"滚动高亮 + `WikiSection` 小节锚点）。
- **布局与路由**：`src/App.tsx`、`src/components/layout/{AppShell,Sidebar,ProjectHeader}.tsx`；页面：`pages/Project{List,Overview,Guide,Glossary,Flows,Interfaces,Changes,Architecture,Adr,Setup,Deps,Selfcheck,Ops,Search}.tsx`。
- **数据范围与派生**：`src/lib/project.ts`（`getProjectScope` 返回 project/interfaces/changes/runbooks/flows/guideSteps/selfChecks/tables）。
- **统一知识检索**：`src/lib/knowledge.ts`
  - 覆盖项目/接口/变更/业务链路/术语/模块/ADR/运维/字段 9 类知识单元，中文 bigram + 英文/编号切分、字段加权 + IDF、命中高亮片段、按 `projectCode` 过滤。
  - `searchKnowledge`（搜索）、`traceQuestion`（问题追溯：verdict + 分组）、`answerQuestion`（本地检索增强问答，强制附引用）、`runInspection`（规则巡检）。
- **问题追溯**：`pages/ProjectSearch.tsx`，输入问题 → 结论卡（之前改过/未找到、最近一次变更+查看按钮）→ 分组结果（变更/接口/链路/术语/模块/ADR/运维/字段），点结果跳到对应页面并自动打开详情。
- **数据内容**：`src/api/mock.ts` 全部取自真实项目 water-kb-rag：1 项目、6 接口（每个接口带字段字典）、5 变更、5 业务链路、4 运维手册、8 导读步、7 自测题、13 条术语、4 条 ADR、6 张数据表、8 个模块、2 条架构链路。
- **项目管理（新增项目）**：`src/pages/ProjectList.tsx` + `src/components/features/CreateProjectDialog.tsx` + `src/lib/projectStore.ts`
  - 项目列表改为统一紧凑列表（桌面端表头 + 每行：项目/状态/负责人/档案规模/最近变更/操作），支持关键词搜索（名称/编码/负责人/技术栈）、状态与"自建项目"筛选、空结果一键清除筛选；项目再多也是同一套行结构。
  - 右上角「新建项目」：表单填写编码、名称、负责人、状态、描述、技术栈、模块（`模块名 | 说明`）、术语（`术语 | 含义`）、启动步骤、依赖、访问入口；编码实时校验（小写字母/数字/短横线，2-40位，查重）。
  - 「导入 JSON」：粘贴或选择 `.json` 文件，必填 `projectCode` / `projectName`，可带 modules / glossary / setupSteps / dependencies / accessEntry / adrs / chains；内置示例模板。
  - 自建/导入项目存 `localStorage`（key `trace-user-projects`），可删除（带确认弹窗），内置样例不可删；非内置项目由 `getProjectScope` 自动生成通用 8 步导读，各页面均有空状态兜底（`WikiEmpty`）。
- **知识助手（真实智能体，支持工具调用 + 页面联动）**：`src/components/features/AiAssistant.tsx` + `src/lib/agent.ts` + `src/lib/agentTools.ts` + `src/components/features/AgentSettingsDialog.tsx`
  - 入口在侧栏底部与顶栏「问助手」。右上角齿轮 → 智能体设置：服务商（DeepSeek / 通义千问 DashScope / 腾讯混元 / OpenAI / 自定义 OpenAI 兼容网关）、Base URL、模型、API Key、是否允许自动跳转页面，支持「测试连接」；配置只存本机 `localStorage`（key `trace-agent-config`）。
  - **运行时**：`runAgent` 实现 OpenAI 兼容 function-calling 循环（最多 6 轮）：system prompt → 模型返回 `tool_calls` → 前端真实执行工具 → `tool` 消息回传 → 最终回答；支持停止（`AbortController`）、错误可读提示（401/403/404/429/400）。
  - **9 个工具**：`list_projects`（列项目）、`open_page`（打开指定项目指定页面，可带 `open`/`q`，受「自动跳转」开关控制，会真实调用路由 `navigate`）、`search_knowledge`、`get_change_detail`、`get_interface_detail`、`get_runbook`、`get_project_overview`、`trace_question`、`inspect_archive`。
  - **页面联动**：用户说"打开/带我去 XX 页面"或模型判断某页面能更好展示答案时调用 `open_page` 直接跳转；本轮结束若发生了跳转则自动收起抽屉让用户直接看页面（对话保留，重新打开可回看），并弹 toast；回答里的落地页/引用按钮也可点击直达。
  - **降级模式**：未配置 API Key 时自动走本地检索（`answerQuestion` 强制附引用）+ 本地跳转意图识别（"打开/带我去 XX 页面"关键词规则直达对应页面）+ 巡检页签；不影响任何页面功能。
  - **跨域处理**：开发环境通过 `vite.config.ts` 的 `/llm/deepseek|dashscope|hunyuan|openai` 代理转发（`/llm/<provider>/...` → 服务商真实地址）；`custom` 或生产环境直连 `${baseUrl}/chat/completions`。生产部署建议改为后端代理，避免密钥暴露在浏览器。
- **代码对比**：`src/components/features/CodeDiff.tsx` 基于 CodeMirror 6 官方 MergeView，`React.lazy` 按需加载（586KB 独立 chunk）。

## 四大记录对象

1. **项目级档案**：技术栈、架构、模块地图、本地启动、术语表、外部依赖、账号权限入口、ADR。
2. **接口与页面档案**：业务说明、关联关系（调用了谁/被谁调用/数据表/权限）、字段字典、变更历史。
3. **变更记录（核心）**：变更编号、原因背景、需求提出人、改动人、commit/分支/MR锚点、代码diff、影响范围、破坏性标识、注意事项。
4. **运维档案**：部署发布、启停命令、配置清单、日志、监控告警、健康检查、runbook、备份恢复与回滚。

## 工程结构

| 目录/文件 | 说明 | 技术栈 |
|---|---|---|
| `frontend/` | React前端应用 | React 18 + TypeScript + Vite + Tailwind + shadcn/ui(Radix) + Zustand + TanStack Query + Motion + dnd-kit + react-resizable-panels + CodeMirror 6 |
| `backend/` | Spring Boot后端 | Spring Boot 3.4.5 + Java 17 + MyBatis-Plus + PostgreSQL + Flyway |
| `代码与业务全链路追溯系统-方案设计-v2.xlsx` | 方案设计（11个sheet） | 目录结构、4类字段表、样例、代码规范、前端UI规范、生产与消费机制 |
| `追溯系统-架构增强方案.xlsx` | 架构增强方案（5个sheet） | 项目引用方式、自动记录vs手动、智能化与智能体、GitHub同类项目调研、落地路线 |
| `智能化与智能体融合方案.xlsx` | 本次交付（9个sheet） | 现状诊断与差距、有序导读设计、统一检索设计、AI能力地图、智能体运行时架构、工具清单、GitHub对标、落地路线与验收、风险与边界 |

## 本地启动

### 后端

```bash
cd backend
mvn spring-boot:run
```

接口文档：http://localhost:8080/swagger-ui.html
数据库初始化见 `backend/README.md`（Flyway脚本在 `src/main/resources/db/migration/`）。

### 前端

```bash
cd frontend
npm install
npm run dev
```

访问 http://localhost:5173 ，API请求通过Vite代理转发到后端8080端口。

## 示例数据来源

前端展示的示例数据取自真实项目 `water-kb-rag`（水利知识库智能问答系统），路径：
`C:/Users/JOYLIN/WorkBuddy/2026-11-19-10-15-49/water-kb-rag`。数据均来自该仓库真实内容：

| 数据类型 | 来源 |
|---|---|
| 项目档案 | README.md（技术栈、模块、功能清单） |
| 接口档案 | `src/main/java/**/*Controller.java`（16个Controller真实接口） |
| 变更记录 | `git log` 真实提交（hash/日期/原因/改动人），如9cb8b8f权限治理、80a1fcc上下文压缩、ffbd3b7 TipTap改造 |
| 运维手册 | README.md 快速启动、测试、可观测性章节 |
| 业务链路/自测题 | 从上述真实档案与接口规则归纳 |

追溯系统仅读取该项目作为展示样例，不修改源项目。Schema与后端DTO对齐，便于替换为真实API。

## 前后端联调切换点

前端数据层集中在 `frontend/src/api/client.ts` 与 `frontend/src/lib/project.ts`，当前基于种子数据（`mock.ts`）模拟异步请求。
后端就绪后：把 `client.ts` 各 hook 的 `queryFn` 换成真实 HTTP 请求，把 `getProjectScope` 的项目过滤换成按 `projectCode` 查询即可（页面组件、深链协议、知识索引均无需改动）。

## 工程规范

- **代码规范**：见方案设计Excel的"⑨工程基座规范"sheet（分层、命名、注释、异常、日志、数据库、事务、安全、提交、评审、CI卡点）。
- **前端UI规范**：见"⑩前端UI与UX规范"sheet（设计Token、组件策略、依赖选型、三态、响应式）。
- **生产机制**：见"⑪生产与消费机制"sheet（写在哪/何时/谁写/强制卡点/单一数据源/新人onboarding）。
- 规范靠机器执行：能进lint/CI的绝不靠人自觉。

## 构建验证

```bash
cd frontend && npm run build     # tsc类型检查 + vite生产构建，已通过
cd backend && mvn -DskipTests compile   # 已通过
```

工具层与智能体循环已用 Node 冒烟测试验证（esbuild 打包后在 Node 运行，mock `fetch` 与 `localStorage`）：
- 项目仓库 + 9 个工具：23 项全部通过（新建/导入校验、通用 8 步导读、open_page 自动跳转与关闭开关、检索/追溯/详情/巡检等）。
- `runAgent` function-calling 循环：15 项全部通过（工具调用→结果回传→最终回答、事件顺序、非法参数不崩、401 提示、轮次上限）。

## 智能体使用说明

1. 点开任意项目页顶栏「问助手」或侧栏底部「知识助手」。
2. 点抽屉右上角齿轮 → 选服务商 → 填 API Key（服务商预设会自动带出 Base URL 与模型，可改）→「测试连接」→「保存并启用」。
3. 直接问，例如：
   - "打开流式问答的接口档案"（模型调用 `open_page`，页面自动跳到 `/interfaces?open=API-CHAT-001`）
   - "带我去看最近一次变更"
   - "上下文压缩为什么改？"（模型调用 `search_knowledge` / `get_change_detail` 后回答并附落地页）
   - "巡检一下档案缺口"
4. 不想自动跳转可在设置里关掉「允许智能体自动跳转页面」，此时只在回答里给出链接按钮。

## 已清理的旧文件

当前架构为"项目列表 + 左侧页面树侧栏 + 13 个独立主题页 + 右侧本页目录"。历次重构中删除的旧文件：
- 第一版"侧栏 + 7子页"：`pages/Dashboard.tsx`、`ProjectHome.tsx`、`ProjectSearch.tsx`、`BusinessMap.tsx`、`Onboarding.tsx`、`Changes.tsx`、`Interfaces.tsx`、`Ops.tsx`、`Projects.tsx`、`components/layout/Sidebar.tsx`、`Header.tsx`、`components/features/ProjectDetail.tsx`、`components/common/GlobalSearch.tsx`
- 第二版"单页工作区 + 5页签"：`pages/ProjectWorkspace.tsx`、`components/workspace/{OverviewTab,SearchTab,InterfacesTab,ChangesTab,OpsTab}.tsx`
- 第三版"侧栏 + 5页（导读8区块合并长页）"：`pages/ProjectOverview.tsx` 的旧长页版本已被重写为概览页
