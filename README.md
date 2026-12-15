# 代码与业务全链路追溯系统

从0到1搭建的企业级前后端分离Web应用，用于完整记录项目全生命周期的档案、接口、变更与运维信息，让接手开发和运维人员不依赖口头讲解即可理解业务、定位代码、复现变更、安全运维。

## 成功标准

- 宏观：接手人1周内独立理解业务、定位代码、复现历史变更、安全完成运维操作。
- 微观：随机抽一个接口，5分钟内能答出"干什么/关联谁/为何改/谁提谁改/有哪些坑"五问。
- 问题视角：提一个问题（如"上下文压缩为什么每轮触发"），3秒内看清它之前是否改过、最近谁改的、相关业务逻辑是什么。

## 信息架构（DeepWiki 式 wiki：左侧页面树 + 一次一页 + 右侧本页目录）

参考 DeepWiki-Open（`AsyncFuncAI/deepwiki-open`）、GitBook、Docusaurus 的文档站版式：左侧是完整的页面树（一眼看到全部主题），主区一次只渲染一个主题页，右侧是"本页目录"（滚动高亮）。

```
/                              项目列表：统一表格式列表（搜索 / 状态与来源筛选 / 规模与最近变更 / 新增项目（GitHub 地址或本地文件夹导入）/ 删除自建）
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
- **数据内容**：`src/api/mock.ts` + `src/api/rag-archive.generated.ts`，全部取自真实项目 water-kb-rag：
  - **94 个接口**（6 个人工精选带完整字段字典 + 88 个从 16 个 Controller 源码扫描生成，带源码位置 `sourceFile`）
  - **421 条变更**（5 条人工精选带 diff + 416 条从全部 421 次 git 提交自动采集，带改动文件清单 `changedFiles`，类型分布：修复 186 / 修改 81 / 新增 52 / 重构 45 / 删除 42 / 配置 10）
  - 另有 5 业务链路、4 运维手册、8 导读步、7 自测题、13 条术语、4 条 ADR、6 张数据表、8 个模块、2 条架构链路
  - 生成脚本：`python scripts/generate_rag_archive.py`（解析 Controller 注解 + git log，重新生成 `rag-archive.generated.ts`）
- **新增项目（对标 DeepWiki「Add Repo」的四种入口）**：`src/pages/ProjectList.tsx` + `src/components/features/CreateProjectDialog.tsx` + `src/lib/projectImport.ts` + `src/lib/projectStore.ts`
  - 项目列表为统一紧凑列表（项目/状态/负责人/档案规模/最近变更/操作），支持搜索、状态与来源筛选（含「GitHub 导入」「本地导入」Badge）。
  - **① GitHub 地址导入**（默认页签）：粘贴 `https://github.com/owner/repo`、`owner/repo` 或带 `/tree/...` 的地址；可选填 Token（仅本次使用不保存，用于私有仓库或提高限流额度）。调用 GitHub 公开 REST API 读取仓库信息、递归文件树、README、最近提交、Controller 源码 → 解析接口、模块、技术栈、启动步骤 → 预览确认后写入项目与档案。
  - **② 本地文件夹导入**：`webkitdirectory` 选择本地项目文件夹，浏览器本地扫描（不上传任何代码），识别 `package.json`/`pom.xml`/README、Controller 接口、模块与启动步骤。
  - **③ 手动填写**：编码、名称、负责人、状态、描述、技术栈、模块、术语、启动步骤、依赖、访问入口；编码实时校验与查重。
  - **④ 导入 JSON**：粘贴或选择 `.json`，必填 `projectCode` / `projectName`，可带 modules / glossary / setupSteps / dependencies / accessEntry / adrs / chains；内置示例模板。
  - 自建/导入项目存 `localStorage`（项目 `trace-user-projects`，档案 `trace-user-archives`：interfaces / changes / runbooks / flows），可删除（带确认弹窗），内置样例不可删；非内置项目各页均有空态兜底（`WikiEmpty`）。
- **知识助手（真实智能体，停靠式常驻面板 + 工具调用 + 页面联动）**：`src/components/features/AiAssistant.tsx` + `src/lib/agent.ts` + `src/lib/agentTools.ts` + `src/components/features/AgentSettingsDialog.tsx`
  - **形态**：不再是 Dialog 抽屉，而是布局右侧独立一列（桌面端 `lg:sticky lg:top-0 lg:h-screen`），主内容区自动让位；跳转页面时助手保持打开可继续追问（此前"抽屉 + 跳页"冲突已解决）。宽度可拖拽（380~760px，持久化 `trace-ai-width`），窄屏自动变为右侧浮层。
  - **对话体验**：对话持久化 `trace-ai-chat-v1`；消息支持 Markdown（代码块/标题/列表/行内代码/加粗，`MarkdownLite.tsx`）；工具步骤条显示"工具调用 · N 步"并可点开查看结果；回答可一键复制；头部显示当前项目/页面上下文与「可自动跳转 / 仅给链接」状态；按当前页面给出快捷问题；「新对话」与收起按钮；输入框自适应高度，Enter 发送 / Shift+Enter 换行；未打开时右下角悬浮「问助手」。
  - 右上角齿轮 → 智能体设置：服务商（DeepSeek / 通义千问 DashScope / 腾讯混元 / OpenAI / 自定义 OpenAI 兼容网关）、Base URL、模型、API Key、是否允许自动跳转页面，支持「测试连接」；配置只存本机 `localStorage`（key `trace-agent-config`）。
  - **运行时**：`runAgent` 实现 OpenAI 兼容 function-calling 循环（最多 6 轮）：system prompt → 模型返回 `tool_calls` → 前端真实执行工具 → `tool` 消息回传 → 最终回答；支持停止（`AbortController`）、错误可读提示（401/403/404/429/400）。
  - **9 个工具**：`list_projects`、`open_page`（打开指定项目指定页面，可带 `open`/`q`，受「自动跳转」开关控制，真实调用 `navigate`）、`search_knowledge`、`get_change_detail`、`get_interface_detail`、`get_runbook`、`get_project_overview`、`trace_question`、`inspect_archive`。
  - **页面联动**：自动跳转后助手面板不收起，仅 toast「已切换到…助手保持打开可继续追问」；回答里的落地页/引用按钮也可点击直达。
  - **降级模式**：未配置 API Key 时自动走本地检索（`answerQuestion` 强制附引用）+ 本地跳转意图识别 + 巡检页签，不影响任何页面功能。
  - **代理**：开发环境与生产 Nginx 统一走同源 `/llm/<provider>/...`（`vite.config.ts` 与 `frontend/nginx.conf` 均已配置），`custom` 直连 `${baseUrl}/chat/completions`。
- **档案详情与列表打磨**：`InterfaceDetail.tsx` 重写为 4 页签（业务说明 / 关联关系 / 字段字典 / 关联变更），支持源码位置与关联变更直达；`ChangeDetail.tsx` 增加 git 自动采集标识、改动文件清单、受影响接口可点击，无精选 diff 时提示 `git show <hash>`；接口列表默认 40 条、变更列表默认 30 条分页加载（加载更多 / 全部展开）。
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
| `docker-compose.yml` / `.env.example` | Docker Desktop 一键部署 | trace-db(PostgreSQL 16) + trace-backend + trace-frontend(Nginx) |
| `scripts/generate_rag_archive.py` | RAG 档案生成脚本 | 解析 16 个 Controller + 421 条 git 提交 → `rag-archive.generated.ts` |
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

## Docker Desktop 一键部署

前置：本机已安装并启动 Docker Desktop。项目根目录已提供 `docker-compose.yml` 与 `.env.example`。

```bash
# 1. 复制环境变量（默认使用国内镜像源；海外网络可删掉 .env 直接用 Docker Hub）
cp .env.example .env

# 2. 构建并启动（首次会拉取基础镜像 + 构建前后端，约数分钟）
docker compose up -d --build

# 3. 查看状态与日志
docker compose ps
docker compose logs -f trace-backend
```

| 服务 | 容器 | 端口 | 说明 |
|---|---|---|---|
| `trace-db` | postgres:16-alpine | 仅内网 5432 | 库 `trace_system`，账号 postgres/postgres，数据卷 `trace_pgdata` |
| `trace-backend` | eclipse-temurin:17-jre | 8080 | Spring Boot（`prod` profile），启动时 Flyway 自动建表 |
| `trace-frontend` | nginx:1.27-alpine | 8088 | 静态站点 + SPA 回退 + `/api/` 反代后端 + `/llm/*` 大模型代理 |

访问：前端 http://localhost:8088 ，后端接口文档 http://localhost:8080/swagger-ui.html

- 停止：`docker compose down`（保留数据）；清空数据：`docker compose down -v`
- 修改镜像源：编辑 `.env` 里的 `NODE_IMAGE / NGINX_IMAGE / MAVEN_IMAGE / JRE_IMAGE / POSTGRES_IMAGE / NPM_REGISTRY`（`.env.example` 提供了 `docker.m.daocloud.io` 与 `docker.1ms.run` 两套国内镜像写法）
- 前端 Docker 构建使用 `npm ci`，依赖锁在 `frontend/package-lock.json`；后端构建在容器内执行 `mvn package`

## 如何提交到 GitHub

仓库地址：https://github.com/JOYLIN7777/trace-system （私有仓库，默认分支 `main`，已完成首次推送）

**首次提交（新克隆的机器）**

```bash
git clone https://github.com/JOYLIN7777/trace-system.git
cd trace-system
# 改代码…
git add -A
git commit -m "feat: 说明这次改了什么"
git push
```

**日常提交（本机已初始化）**

```bash
cd D:/WorkBuddy/2026-12-15-16-15-15
git status                 # 看改了哪些文件
git add -A
git commit -m "fix: 修复 xxx"
git push
```

- 首次推送需要 GitHub 身份认证：本机已由 Git Credential Manager 托管凭据，直接 `git push` 即可；换机器时会弹浏览器登录或要求填 Personal Access Token（scope 勾 `repo`）。
- `.gitignore` 已排除 `node_modules/`、`dist/`、`target/`、`.env`、`*.log`、`.workbuddy*`、`*.tsbuildinfo`，不要把这些提交上去。
- 建议分支流程：`git checkout -b feature/xxx` → 提交 → `git push -u origin feature/xxx` → 在 GitHub 开 Pull Request → 合并回 `main`。
- 提交前自检：`cd frontend && npm run build`、`cd backend && mvn -DskipTests compile`。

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
- 多源导入（`projectImport.ts`）：19 项全部通过；真实调用 GitHub API 导入 water-kb-rag 得到 61 接口 / 100 提交 / 7 模块 / 技术栈 Java+React+TypeScript+Docker+Vite+Spring Boot / 启动步骤 2。

## 智能体使用说明

1. 点任意项目页顶栏「问助手」或侧栏底部「知识助手」，右侧停靠面板打开（跳页不收起，可拖左边缘调宽）。
2. 点面板右上角齿轮 → 选服务商 → 填 API Key（服务商预设会自动带出 Base URL 与模型，可改）→「测试连接」→「保存并启用」。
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
