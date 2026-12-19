# 代码与业务全链路追溯系统

从0到1搭建的企业级前后端分离Web应用，用于完整记录项目全生命周期的档案、接口、变更与运维信息，让接手开发和运维人员不依赖口头讲解即可理解业务、定位代码、复现变更、安全运维。

## 成功标准

- 宏观：接手人1周内独立理解业务、定位代码、复现历史变更、安全完成运维操作。
- 微观：随机抽一个接口，5分钟内能答出"干什么/关联谁/为何改/谁提谁改/有哪些坑"五问。
- 问题视角：提一个问题（如"上下文压缩为什么每轮触发"），3秒内看清它之前是否改过、最近谁改的、相关业务逻辑是什么。

## 信息架构（DeepWiki 式 wiki：左侧页面树 + 一次一页 + 右侧本页目录）

参考 DeepWiki-Open（`AsyncFuncAI/deepwiki-open`）、GitBook、Docusaurus 的文档站版式：左侧是完整的页面树（一眼看到全部主题），主区一次只渲染一个主题页，右侧是"本页目录"（滚动高亮）。

```
/                              项目列表：统一表格式列表（搜索 / 状态与来源筛选 / 规模与最近变更 / 新增项目（GitHub 地址或本地文件夹导入）/ 全部项目可删除，内置示例可恢复）
/projects/:code                项目概览（默认页）：是什么 + 关键数字 + 核心业务链路 + 最近变更 + 从这里开始
/projects/:code/guide          8步导读：每步一张卡（编号/目标/要点/直达入口/已读勾选）+ 自测验收
/projects/:code/glossary       术语表：逐条解释 + 一键问助手查相关
/projects/:code/flows          业务链路：每条链路一页块，步骤纵向编号，可点接口/变更标签
/projects/:code/interfaces     接口档案（?open=接口ID 自动打开详情抽屉）
/projects/:code/changes        变更记录（?open=变更编号 自动打开详情抽屉）
/projects/:code/architecture   系统架构：核心链路 / 技术分层 / 架构决策 / 前端页面（前后端关联）/ 模块地图 / 数据表
/projects/:code/setup          本地启动：启动步骤 / 外部依赖 / 访问入口与账号
/projects/:code/ops            运维手册（?open=手册ID 自动打开手册弹窗）
/projects/:code/inspect        档案巡检：体检缺口（按分类）+ 去处理 + 管理员一键补齐（写入档案并落库回读）
```

- **左侧侧栏（页面树，可折叠）**：品牌 + 项目列表入口 + 当前项目卡片（可切换）+ 5 组导航：开始（项目概览/8步导读/术语表）、业务（业务链路/接口档案/变更记录）、架构（系统架构）、上手（本地启动）、运维（运维手册/档案巡检）。侧栏底部不再有重复的「知识助手」入口（顶栏已有「问助手」）。
- **顶栏**：面包屑（项目列表 / 项目名 / 当前页）+ 常驻搜索框（回车把问题交给知识助手自动发送）+ 问助手按钮。
- **深链**：`?open=` 打开对应档案详情（关闭即清参数）；`?sec=` 兼容旧链接。

## 关键实现

- **Wiki 版式外壳**：`src/components/wiki/WikiPage.tsx`（标题区 + 内容区 + 右侧"本页目录"滚动高亮 + `WikiSection` 小节锚点）。
- **布局与路由**：`src/App.tsx`、`src/components/layout/{AppShell,Sidebar,ProjectHeader}.tsx`；页面：`pages/Project{List,Overview,Guide,Glossary,Flows,Interfaces,Changes,Architecture,Setup,Ops}.tsx`（原 ADR / 依赖与账号 / 自测验收 / 问题搜索 4 页已分别并入系统架构、本地启动、8步导读，问题搜索改为交给助手问答）。
- **数据范围与派生**：`src/lib/project.ts`（`getProjectScope` 返回 project/interfaces/changes/runbooks/flows/guideSteps/selfChecks/tables）。
- **动态多项目知识索引**：`src/lib/knowledge.ts`
  - 基于 localStorage 签名缓存，实时索引**全部项目**（内置样例 + 本地/GitHub 导入）：项目/术语/模块/架构决策/接口/字段/变更/运维手册/业务链路/前端页面 10 类知识单元；项目导入/删除/智能体补全后自动失效重建。
  - `searchKnowledge` 支持接口路径精确命中（`/engineerScheduleRecord/list` 这类路径模板变量归一化）、驼峰分词（`engineerScheduleRecord` → engineer/schedule/record）、字段加权 + IDF；`answerQuestion(query, projectCode?)` / `traceQuestion` 当前项目优先、无结果跨项目兜底；`runInspection(projectCode?)` 按项目巡检并聚合；`knowledgeStats(projectCode?)`。
- **问题追溯（入口已并入助手）**：`traceQuestion` 保留在 `knowledge.ts`；术语表「问助手」、项目概览「问助手」、顶栏搜索框都会把问题排队给助手自动发送（`stores/ui.ts` 的 `askAssistant` / `pendingQuestion`）。
- **数据内容**：`src/api/mock.ts` + `src/api/rag-archive.generated.ts`，全部取自真实项目 water-kb-rag：
  - **94 个接口**（6 个人工精选带完整字段字典 + 88 个从 16 个 Controller 源码扫描生成，带源码位置 `sourceFile`）
  - **421 条变更**（5 条人工精选带 diff + 416 条从全部 421 次 git 提交自动采集，带改动文件清单 `changedFiles`，类型分布：修复 186 / 修改 81 / 新增 52 / 重构 45 / 删除 42 / 配置 10）
  - 另有 5 业务链路、4 运维手册、8 导读步、7 自测题、13 条术语、4 条 ADR、6 张数据表、8 个模块、2 条架构链路
  - 生成脚本：`python scripts/generate_rag_archive.py`（解析 Controller 注解 + git log，重新生成 `rag-archive.generated.ts`）
- **新增项目（对标 DeepWiki「Add Repo」的四种入口）**：`src/pages/ProjectList.tsx` + `src/components/features/CreateProjectDialog.tsx` + `src/lib/projectImport.ts` + `src/lib/archiveEnrich.ts` + `src/lib/projectStore.ts`
  - 项目列表为统一紧凑列表（项目/状态/负责人/档案规模/最近变更/操作），支持搜索、状态与来源筛选（含「GitHub 导入」「本地导入」Badge）；**全部项目均可删除**：内置示例删除后可从「恢复示例项目」找回，自建/导入项目删除后不可恢复。
  - **① GitHub 地址导入**（默认页签）：粘贴 `https://github.com/owner/repo`、`owner/repo` 或带 `/tree/...` 的地址；可选填 Token（仅本次使用不保存，用于私有仓库或提高限流额度）。公开仓库优先走 `raw.githubusercontent.com` 读取源码（不占 API 限流），带 Token 时走 contents API。
  - **② 本地文件夹导入**：`webkitdirectory` 选择本地项目文件夹，浏览器本地扫描（不上传任何代码），识别 `package.json`/`pom.xml`/`application.yml`/`vite.config`/README。
  - **③ 手动填写**：编码、名称、负责人、状态、描述、技术栈、模块、术语、启动步骤、依赖、访问入口；编码实时校验与查重。
  - **④ 导入 JSON**：粘贴或选择 `.json`，必填 `projectCode` / `projectName`，可带 modules / glossary / setupSteps / dependencies / accessEntry / adrs / chains；内置示例模板。
  - **前后端一起解析**：后端解析 Spring Controller 接口（路径/方法/摘要）+ DTO 字段字典（展开 `@RequestBody` 参数）；前端解析 React/Vue 页面路由（`<Route path>`、路由配置、Next.js 约定、**Vue 路由辅助函数 `route("/path", "Name", () => import("@/views/x.vue"), "标题")`**、**常量路径 `path: LOGIN_URL`**）并建立「路由 → 组件文件」映射；API 调用支持 axios/request/fetch/url+method 对象以及 **`http.post<T>(defaultPort + \`/auth/login\`, ...)` 这类常量拼接模板字符串**（括号配对扫描，支持嵌套泛型与多行参数），沿 import 递归收集 API 封装文件（深度 3）；`matchInterface` 把前端调用关联到后端接口（填充 `calledBy` 与 `FrontendApiCall.interfaceId`），未匹配的前端调用单独登记为 `FE-001…` 接口。解析前会剔除注释，避免注释掉的示例代码误判；支持选择同时包含前端与后端的上级目录（如 `Project-SZ-ww/前端/...` + `后端/...`）；预览卡在缺少前端或后端源码时给出明确提示。
  - **自动补全项目档案**：`deriveSetupSteps / deriveAccessEntry / deriveAdrs / deriveArchitecture / deriveChains / deriveFlows / deriveRunbooks / extractGlossary` 从 README/源码/配置自动生成启动步骤、访问入口、依赖、架构说明、架构决策、业务链路、运维手册与术语。
  - **AI 分析补全（自动填入）**：预览卡片下方「AI 分析补全档案」调用已配置大模型（`archiveEnrich.ts` 的 `analyzeProjectWithAgent`），单轮 JSON 输出描述/术语/依赖/启动步骤/访问入口/架构/ADR/业务链路/运维手册，`sanitize` 校验 interfaceId 必须真实存在、枚举兜底、数量上限，严格不编造；未配置大模型时提示去助手设置里接入。
  - 自建/导入项目存 `localStorage`（项目 `trace-user-projects`，档案 `trace-user-archives`：interfaces / changes / runbooks / flows，被删除的内置项目记录在 `trace-deleted-projects`）。
- **知识助手（真实智能体，可拖拽浮动窗口 + 工具调用 + 页面联动）**：`src/components/features/AiAssistant.tsx` + `src/lib/agent.ts` + `src/lib/agentTools.ts` + `src/components/features/AgentSettingsDialog.tsx`
  - **形态**：可任意拖拽移动的浮动窗口（`fixed` 定位不挤压布局，按住顶部空白处拖动、右下角手柄调宽高，位置与大小持久化 `trace-ai-window`，自动限制在视口内）；默认停在右上角；跳转页面时窗口保持打开可继续追问；底部不再有冗余状态栏与重复的「设置」按钮（设置统一在头部齿轮）；输入框提示语精简为「问业务、接口或变更…」；示例问题只在欢迎语下方以卡片列表展示，不再常驻占位。
  - **对话体验**：对话按项目分桶持久化 `trace-ai-chat-v1:<projectCode>`（项目列表页为 `:global`），切换项目自动加载该项目的对话记录，欢迎语按项目生成，「新对话」只清空当前项目记录；消息支持 Markdown（`MarkdownLite.tsx`）；工具步骤条显示「工具调用 · N 步」；回答可一键复制；头部显示当前项目/页面上下文、向量 RAG 启用状态与「可自动跳转 / 仅给链接」；「新对话」与收起按钮；输入框自适应高度，Enter 发送 / Shift+Enter 换行；未打开时右下角悬浮「问助手」。
  - **层级**：助手浮动窗口 `z-[60]`，右侧详情抽屉（接口/变更）改为非模态（`modal={false}`、不渲染全屏遮罩、`z-50`），抽屉打开时助手始终可见可交互；居中弹窗（设置/新增项目/删除确认）保持模态并提升到 `z-[70]`。
  - 右上角齿轮 → 智能体设置：服务商（DeepSeek / 通义千问 DashScope / 腾讯混元 / OpenAI / 自定义 OpenAI 兼容网关）、Base URL、模型、API Key、是否允许自动跳转页面，支持「测试连接」；下方「向量检索（RAG）」区块可单独配置 Embedding 服务商/Key/模型，测试向量模型、同步当前项目/全部项目的向量索引并查看分块统计。配置保存在服务端同步存储（`trace-agent-config` / `trace-rag-config`）。
  - **运行时**：`runAgent` 实现 OpenAI 兼容 function-calling 循环（最多 8 轮）：system prompt（通用 Agent 工作方法：判断项目→查接口/变更→打开页面→分析补全→不编造）→ 模型返回 `tool_calls` → 前端真实执行工具 → `tool` 消息回传 → 最终回答；支持停止（`AbortController`）、错误可读提示（401/403/404/429/400）。
  - **11 个工具**：`list_projects`、`open_page`（9 个页面 + 旧 key 别名兼容）、`search_knowledge`（当前项目无结果自动跨项目）、`list_interfaces`（按模块/关键词列出接口）、`get_interface_detail`（支持编号/路径/名称匹配，返回字段与「被谁调用」）、`get_change_detail`（支持编号/commit/关键词）、`get_runbook`（支持关键词）、`get_project_overview`、`trace_question`、`inspect_archive`（按项目巡检）、`save_project_analysis`（把分析结果写回项目字段与档案：flows/runbooks 替换；内置样例只读）。
  - **页面联动**：自动跳转后助手窗口不收起，仅 toast「已切换到…助手窗口保持打开可继续追问」；回答里的落地页/引用按钮也可点击直达。
  - **降级模式**：未配置 API Key 时自动走本地检索（`answerQuestionRag(q, projectCode)`：关键词抽取式回答 + 向量语义召回，强制附引用、当前项目优先跨项目兜底）+ 本地跳转意图识别 + 巡检页签，不影响任何页面功能。
  - **档案巡检说明**：`runInspection` 是确定性的档案缺口检查（接口无变更记录、变更缺评审人/注意事项、字段字典覆盖不足、缺业务链路/运维手册等），类似 lint / 健康检查，不是行业强制标准；定位为可选的档案完善辅助，保留在助手「档案巡检」页签与 `inspect_archive` 工具中，不依赖大模型。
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

# 2. 构建并启动（首次会拉取基础镜像 + 构建前后端，约 1~2 分钟；之后改源码增量重建只需几十秒）
docker compose up -d --build

# 3. 查看状态与日志
docker compose ps
docker compose logs -f trace-backend
```

| 服务 | 容器 | 端口 | 说明 |
|---|---|---|---|
| `trace-db` | pgvector/pgvector:pg16 | 仅内网 5432 | 库 `trace_system`，账号 postgres/postgres，数据卷 `trace_pgdata`；Flyway V1 档案表 / V2 同步表 / V3 pgvector 向量表 / V4 用户表 / V5 智能体会话与模型表 / V6 会话分支、消息出处与附件、用量项目维度 |
| `trace-backend` | eclipse-temurin:17-jre | 宿主机 `18088` → 容器 `8080` | Spring Boot（`prod` profile），启动时 Flyway 自动建表；`EMBEDDING_API_KEY / EMBEDDING_BASE_URL / EMBEDDING_MODEL / EMBEDDING_DIMENSIONS` 可选配置默认向量模型；`AGENT_SECRET` 为模型 API Key 加密密钥；镜像内含 `svn` 客户端用于 SVN 地址导入。宿主机 8080 常被本机其它 Java 服务占用，故默认映射 18088，可用 `.env` 的 `TRACE_BACKEND_PORT` 覆盖 |
| `trace-frontend` | nginx:1.27-alpine | 8088 | 静态站点 + SPA 回退 + `/api/` 反代后端（关闭缓冲，支持 SSE 流式）+ 旧版 `/llm/*` 兼容代理 |

访问：前端 http://localhost:8088 ，后端接口文档 http://localhost:18088/swagger-ui.html（本地开发直接 `mvn spring-boot:run` 时仍是 8080）

- 停止：`docker compose down`（保留数据）；清空数据：`docker compose down -v`
- 修改镜像源：编辑 `.env` 里的 `NODE_IMAGE / NGINX_IMAGE / MAVEN_IMAGE / JRE_IMAGE / POSTGRES_IMAGE / NPM_REGISTRY`（`.env.example` 提供了 `docker.m.daocloud.io` 与 `docker.1ms.run` 两套国内镜像写法）
- 前端 Docker 构建使用 `npm ci`，依赖锁在 `frontend/package-lock.json`；后端构建在容器内执行 `mvn -B -Dmaven.test.skip=true package`，Maven 走阿里云镜像（`backend/docker/settings.xml`），依赖目录 `/root/.m2/repository` 与前端 npm 缓存 `/root/.npm` 通过 BuildKit 缓存挂载跨构建复用（Docker Desktop 默认开启 BuildKit）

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
- 最新一轮（动态索引 + 前后端导入解析 + 智能体工具）：**30 项全部通过** —— 本地文件夹导入（后端接口 / DTO 字段、前端路由与 API 调用、`../` 相对 import 折叠与前后端关联、术语/链路/运维/ADR/启动步骤/依赖自动补全、README 标题作项目名、文件夹名作项目编码）、动态索引按路径 `/api/orders/list` 命中、本地问答能查到导入项目接口、`list_interfaces / get_interface_detail / search_knowledge / save_project_analysis` 工具、内置样例只读保护、项目删除与恢复、项目字段更新。
- 本轮（Vue 路由/常量拼接 API 解析 + 向量 RAG 接入）：**35 项全部通过**（新增 5 项：Vue `route()` 辅助函数路由与组件映射、常量 `path: LOGIN_URL`、注释掉的 route() 不误判、`defaultPort + \`/auth/login\`` 等常量拼接模板 API 调用、注释里的 API 调用不误判）。
- 真实项目 digitwater（`D:/Project/Project-SZ-ww`：Vue2 `shenzhen-h5` + Spring Boot `digitwater-msa-hlzhxp`）解析验证：后端 30 个 Controller → 134 个接口，前端 132 条路由 / 60 个页面档案（35 个带 API 调用）/ 211 处 API 调用，前后端关联命中 94 个接口，自动生成 11 条业务链路（原 8 条）/ 3 篇运维手册 / 3 条 ADR / 181 条源码线索（国密 37、加密与签名 40、鉴权与安全 40、外部集成 40、数据与中间件 24）/ 6 张数据表。
- 本轮（第九轮：登录鉴权 + 固定助手 + 源码线索 + 架构图）：**14 项全部通过**（前端路由页面 60 / 接口 134 / 业务链路 ≥ 8 / 国密主题命中含 SM2·SM4·sm-crypto·bouncycastle / `search_code` 检索国密与 SM4 并返回 `/code?topic=` 跳转 / `get_project_overview` 带 `codeEvidenceSummary` / 知识索引生成 `code` 单元 5 个）；原工具层 23 项与 `runAgent` 15 项回归全部通过。
- 本轮（第十轮：真实 diff + SVN/Git 本地历史 + 上下文摘要 + 向量增量分片）：**26 项全部通过**（真实 `.svn/wc.db` 解析出 100 条版本变更且带改动文件清单、git reflog 解析出提交/作者/分支、统一 diff 解析增删行数与文件名、字段说明无「请求体（@RequestBody） DTO.field：」冗余前缀、`runAgent` 带 `contextSummary` 时插入 system 摘要且保留最近一轮原文、`syncProjectRag` 550 个分块按 120/批分 5 批提交且仅最后一批 `prune=true` + `keepKeys`）；原工具层 23 项、`runAgent` 15 项、真实项目导入 14 项回归全部通过。
- 本轮（第十一轮：DTO 字段展开 + 数据库读取数据表 + 链接与交互修复）：**19 项全部通过**（YAML/properties 扁平化、`${VAR:default}` 展开、profile 优先级、dynamic-datasource 取 primary、非 PG/MySQL 数据源忽略、URL 密码脱敏；record DTO 字段展开、DTO 继承父类字段合并、`@Schema` 字段注释、Controller 内嵌 record 展开、缺失 DTO 类标注为对象；数据库不可达时回退源码实体推断并标注 `dbNote`）；原工具层 23 项、`runAgent` 15 项、真实项目导入 14 项、第十轮 26 项回归全部通过。Docker 内实测 `POST /api/v1/db/inspect`：连接 `jdbc:postgresql://localhost:5432/waterkb`（自动回退 `host.docker.internal`）读取 `waterkb.public` 19 张真实表；错误密码 / 非支持协议 / MySQL 驱动路径均返回 `ok=false` 与可读错误，未登录返回 401。

- 本轮（第十二轮：页签返回定位 + 导入即时落库 + 交互规范）：**10 项全部通过**（`flushNow` 成功批量写入 `/api/v1/user-data/batch` 且只同步 `trace-*` 业务键、写入同步元数据并标记 `online`；无本地值不发请求；失败返回 `ok=false` 标记 `offline` 并自动重试，重试成功后恢复 `online`）；原工具层 23 项、`runAgent` 15 项、真实项目导入 14 项、第十轮 26 项、第十一轮 19 项回归全部通过。Docker 实测 `/api/v1/user-data` 共 13 行，含 `trace-user-projects`（345923B）、`trace-user-archives`（289453B）、`trace-agent-config`、`trace-ai-chat-v1:*` 等。

- 本轮（第十三轮：SSE 流式回答 + 推荐追问 + 上下文隔离）：**14 项全部通过**（mock SSE 分片按 37 字节切块验证流式片段实时到达、流式和最终文本一致、流式下 tool_calls 参数分片仍能拼装并真实执行、工具轮次在回答之前、请求体 `stream=true`；提示词含“禁止把上一轮的项目/模块/接口/变更编号带入回答”和“不得把最近一次变更当成所有接口共同结论”；`isFollowUpQuestion` 独立问句/指代问句判定；`suggestFollowUps` 优先带回答里的 CHG 编号、无编号回退页面通用问题）；原工具层 23、智能体 15、导入 14、第十轮 26、第十一轮 19、第十二轮 10 项回归全部通过。Docker 重建前端后 `/login` 200，bundle 含“推荐追问 / 粘贴 diff / SVN 工作副本 / 全部模块”。

## 智能体使用说明

1. 点任意项目页顶栏「问助手」或项目概览「问助手」打开右侧固定助手面板（原右下角重复的悬浮按钮已移除）；打开时左侧导航自动收起、主内容区自动让位，关闭助手后恢复原折叠状态。助手面板固定在右侧，跳转页面时保持打开，可一边看页面一边追问。
2. 点面板右上角齿轮 → 选服务商 → 填 API Key（服务商预设会自动带出 Base URL 与模型，可改）→「测试连接」→「保存并启用」。
3. 直接问，例如：
   - "打开流式问答的接口档案"（模型调用 `open_page`，页面自动跳到 `/interfaces?open=API-CHAT-001`）
   - "带我去看最近一次变更"
   - "上下文压缩为什么改？"（模型调用 `search_knowledge` / `get_change_detail` 后回答并附落地页）
   - "巡检一下档案缺口"
   - "分析并补全当前项目的档案"（模型调用 `list_interfaces` / `get_project_overview` 后用 `save_project_analysis` 写回；导入项目可在导入预览里点「AI 分析补全档案」）
4. 不想自动跳转可在设置里关掉「允许智能体自动跳转页面」，此时只在回答里给出链接按钮。
5. 顶栏搜索框输入问题回车 → 助手面板自动打开并发送该问题；未配置大模型时走本地检索 + 本地跳转意图识别。
6. 详情（接口档案、变更记录）与设置改为居中弹框：点遮罩或按 Esc 即可关闭；弹框内容区、助手消息区、主内容区各自独立滚动（`overscroll-contain`），鼠标在哪个区域滚轮就只滚哪个区域。
7. 查“项目是否涉及国密 / 加密 / 某中间件”类问题：智能体必须先同时调用 `search_knowledge`（档案）与 `search_code`（源码线索）再下结论，禁止只看概览就断言“没有”。
8. 第二十轮起：回答里引用源码时用「文件路径:行号」标注，命中的出处渲染成可点击链接，点开跳到源码线索页对应行并高亮（回答下方同时有「源码出处」标签）；输入框左侧可附带图片提问（最多 4 张，自动压缩）；首屏示例问题可点「换一批」；历史会话面板与回答操作行支持「分支」（复制全部或到某条消息为止到新会话）；管理员可在「用户菜单 → 用量统计」按项目、按模型查看 token 消耗；工具按角色限制（写入工具仅管理员，且仍需二次确认）。

## 向量 RAG 与数据同步（本轮新增）

### 向量 RAG（pgvector + 混合检索）
- **数据库**：Flyway `V3__rag_knowledge_chunk.sql` 启用 `vector` 扩展并建 `knowledge_chunk` 表（`embedding vector(1024)` + HNSW 余弦索引 + 项目/类型索引），唯一键 `(project_code, source_type, source_id, chunk_index)`。
- **后端**：`EmbeddingService`（OpenAI 兼容 `/embeddings`，默认 DashScope `text-embedding-v3`，请求级配置可覆盖服务端 env；批量 10 条/次，强制 1024 维并校验返回维度）、`RagService`（`JdbcTemplate` 读写 pgvector：先删后插按项目重建、`<=>` 余弦相似度 topK 检索、统计、删除）、`RagController`：
  - `POST /api/v1/rag/ingest` 写入/重建项目向量索引（body：`projectCode` + `chunks[]` + 可选 `embedding`；第十轮起为**增量写入**：按分块键对比内容哈希，未变化分块复用已有向量、只对新增/改动分块调用 Embedding；分批提交时后续批次传 `append=true`，最后一批传 `prune=true` + `keepKeys[]` 清理旧分块；不传 `append` 仍为整体替换语义）
  - `POST /api/v1/rag/search` 语义检索（`query` / `projectCode` / `sourceTypes` / `topK` / 可选 `embedding`）
  - `GET /api/v1/rag/stats?projectCode=` 索引统计；`DELETE /api/v1/rag/project/{code}` 删除项目索引；`POST /api/v1/rag/test` 测试向量模型连通性
- **前端**：`src/lib/rag.ts`
  - 分块：把知识单元（项目/接口/变更/业务链路/术语/ADR/运维/前端页面/模块，字段已含在接口正文中不单独分块）转成 chunk（`sourceId = KnowledgeItem.key`，便于命中后回查本地档案）；内置样例 water-kb-rag 共 550 个分块。
  - `syncProjectRag / syncAllRag`：调用 ingest 重建索引（第十轮起每 120 个分块一批提交、每批后让出主线程，进度回调显示“分块 x/y（复用 a，新向量化 b）”），状态记录在 `trace-rag-status`；项目导入成功后若已配置 Embedding 自动后台同步，删除项目时同步删除其向量。
  - `hybridSearch`：关键词检索 + 向量语义检索融合（关键词分数 + 语义相似度加分），供智能体 `search_knowledge` 工具使用。
  - `answerQuestionRag`：本地模式问答，关键词未命中时用语义 Top1 生成带出处回答；关键词命中时把语义相关条目补充为额外出处/要点；未配置或调用失败自动降级为纯关键词检索。
  - Embedding 配置：优先 `trace-rag-config` 独立配置；留空则复用智能体模型服务商（DashScope / OpenAI / 混元支持 `/embeddings`，DeepSeek 不支持需单独配置）。
- **配置方式**：① 页面内：助手右上角齿轮 →「向量检索（RAG）」填服务商/Key/模型 →「测试向量模型」→「同步当前项目 / 同步全部项目」；② 环境变量：`.env` 配置 `EMBEDDING_API_KEY`（可选 `EMBEDDING_BASE_URL / EMBEDDING_MODEL / EMBEDDING_DIMENSIONS`），`docker-compose.yml` 已透传到后端容器。

### 跨端口数据同步（解决 5173 与 8088 数据不一致 / 模型配置丢失）
- **原因**：项目、档案、模型配置、助手对话此前全部存在浏览器 `localStorage`，而 `localhost:5173`（Vite 开发）与 `localhost:8088`（Docker Nginx）是两个不同 origin，localStorage 互不相通。
- **方案**：后端新增 `V2__user_data_store.sql` 表 `user_data_store(store_key, payload, update_time)` 与 `/api/v1/user-data`（`GET` 拉全部、`PUT /{key}` 保存、`POST /batch` 批量、`DELETE /{key}`）；前端 `src/lib/sync.ts` 在 `main.tsx` 渲染前执行 `hydrateFromServer()`：
  - 启动时拉取服务端数据：服务端较新则覆盖本地，本地独有（如 5173 原有的模型配置/项目/对话）则批量推送到服务端完成首次迁移；
  - 运行期间拦截 `localStorage.setItem/removeItem`，对 `trace-*` 键防抖（350ms）推送到服务端；
  - 后端不可用时静默降级为纯本地模式，不影响任何功能。
- 效果：在 5173 配置的模型、导入的项目、对话记录，打开 8088 自动可见；反之亦然（两者都代理到同一个后端 8080）。

## 第九轮新增：登录鉴权、源码线索、架构图与交互重构

### 登录鉴权与维护设置
- **数据库**：Flyway `V4__sys_user.sql` 建 `sys_user` 表（用户名唯一、`role` 为 `admin`/`user`、`status` 为启用/停用）。
- **密码与令牌**：密码用 PBKDF2-HMAC-SHA256 加盐哈希（12 万次迭代、16 字节盐，格式 `pbkdf2$迭代次数$盐$哈希`）；登录后签发无状态 HMAC-SHA256 令牌（`base64url(payload).base64url(sig)`，payload 含 `uid/username/role/exp`，默认 72 小时）。
- **后端**：`AuthInterceptor` 拦截 `/api/**`（仅放行 `/api/v1/auth/login`、`/api/v1/auth/status`），未登录返回 HTTP 401 + `Result(code=401)`；令牌校验时回查数据库，停用/删除用户立即失效；`AuthInitializer` 在用户表为空时自动创建 `admin / admin123`（可用 `AUTH_DEFAULT_ADMIN_PASSWORD` 覆盖）；`AuthController`（`/api/v1/auth`：`status/login/me/password/logout`）与 `UserAdminController`（`/api/v1/users`：列表/新增/修改/删除，仅 admin，至少保留一个启用管理员、不能删除自己）。
- **前端**：`src/lib/auth.ts`（令牌存 `trace-auth-token`，`apiRequest` 自动带 `Authorization: Bearer`，401 自动清登录态并广播 `trace-auth-expired`）；`pages/Login.tsx` 登录页；`App.tsx` 的 `RequireAuth` 路由守卫；顶栏 `UserMenu`（修改密码、用户管理、智能体设置、系统维护、退出登录）；`MaintenanceDialog` 页签：账号安全（修改密码，所有人可见）、用户管理 / 智能体设置 / 系统状态（仅管理员可见；系统状态含数据同步、RAG 统计、同步全部项目向量）。
- **配置**：`.env` 可设 `AUTH_SECRET`（生产务必替换）、`AUTH_TOKEN_TTL_HOURS`、`AUTH_DEFAULT_ADMIN_PASSWORD`；`docker-compose.yml` 已透传。

### 源码线索（解决“项目有国密却检索不到”）
- **根因**：此前导入解析只提取接口 / 路由 / API / 提交 / README，档案里没有“源码里用了什么技术”的记录，助手只能回答档案里写了的，于是把“档案没写”误判成“项目没有”。
- **解析**：`projectImport.ts` 新增 `scanCodeEvidence`：按主题（国密 / 加密与签名 / 鉴权与安全 / 数据与中间件 / 外部集成）扫描源码关键词（SM2/SM3/SM4/国密/bcprov/sm-crypto/CCSP、JWT/BCrypt/Spring Security、Redis/Kafka/RabbitMQ/ES/MinIO、WebSocket/Feign/OSS 等），记录 `主题/命中词/文件/行号/片段`（每主题 ≤ 40 条、每文件 ≤ 6 条、总计 ≤ 180 条）；同时 `scanDataTables` 从 `@TableName`、Entity 类名、`CREATE TABLE` 识别数据表，`deriveModulesFromData` 从接口模块聚合模块，`deriveFlows` 改为按前端路由分组生成业务域链路（最多 10 条）+ 调用量最大的 4 个单页链路 + 不足 6 条时按后端模块补足（上限 14 条）。
- **展示**：新增 `/projects/:code/code` 源码线索页（按主题分组、文件:行号 + 命中词 + 代码片段、支持 `?topic=` 筛选，并展示识别出的数据表）；侧栏“源码线索”入口；系统架构页新增“架构图”（前端页面 → API 调用 → 后端接口按模块 → 数据表的分层调用图）与“源码线索”摘要。
- **检索与智能体**：知识索引新增 `code` 类型单元（项目级正文含源码线索摘要）；RAG 分块类型加入 `code`；新增工具 `search_code`（按 query/topic/projectCode 检索源码线索，返回命中与 `/code?topic=` 跳转链接）；`get_project_overview` 返回 `codeEvidenceSummary`；系统提示词强制“查是否涉及某技术时必须同时查档案与源码线索”。
- **注意**：源码线索在**导入项目时**扫描生成，之前导入的项目需重新导入一次才会出现源码线索与新的业务链路。

### 交互与渲染修复
- **右侧抽屉改为居中弹框**：`InterfaceDetail`、`ChangeDetail` 等改用 `Dialog` 居中模态，点遮罩 / Esc 关闭；`ProjectOps`、`AgentSettingsDialog`、`CreateProjectDialog`、`MaintenanceDialog` 统一 `max-h-[88vh]` + 内部滚动。
- **助手固定右侧**：移除拖拽 / 缩放 / 右下角悬浮按钮；打开助手自动收起左栏、关闭恢复；`AppShell` 固定 `h-screen`，主内容区、助手消息区、弹框内容区各自独立滚动并加 `overscroll-contain`。
- **Markdown 渲染重写**（`MarkdownLite.tsx`）：标题、段落保留换行与 `<br>`、粗体/斜体/删除线/行内代码/链接、代码块、可嵌套引用、按缩进嵌套的有序/无序列表（修复“1. 2. 3. 挤在一起”）、GFM 表格（支持转义与代码内 `|`）、分割线；`RunbookContent` 含 Markdown 语法时直接走通用渲染。
- **项目列表统一**：项目列表页改用 `WikiPage` 版式（eyebrow/标题/lead/meta + 右侧目录），搜索筛选行末尾放“本地文件夹导入 / 新增项目”按钮；项目列表页左侧栏列出全部项目。
- **AI 补全合并**：导入预览“AI 分析补全档案”改为合并（保留自动生成的术语与链路再追加 AI 的、按名称去重），不再整体覆盖导致链路变少。

## 第十轮新增：真实代码对比、本地 VCS 历史、上下文记忆与向量增量同步

### 真实代码对比（变更详情「代码对比」不再是空文件清单）
- **数据**：`ChangeRecord.diff` 新增统一 diff 文本字段（`types/index.ts`）。
- **来源**：
  - 内置样例 water-kb-rag：`scripts/generate_rag_archive.py` 新增 `commit_diff()`，用 `git show --format= --no-color --unified=2` 生成最近 25 条提交的 diff（过滤 lock 文件 / `.min.js` / `dist/` / `target/`，单条截断 8000 字），输出 `curatedCommitDiffs`；`mock.ts` 合并到变更记录。
  - GitHub 导入：`importFromGitHub` 对最近 10 条提交拉取 `/commits/{sha}`，把 `files[].patch` 拼成 `diff --git a/x b/y` 格式写入 `diff`（>24000 字截断），同时写入 `changedFiles`。
  - 本地导入：见下方“本地 Git / SVN 历史同步”。
- **展示**：新增 `UnifiedDiffView.tsx`（`parseUnifiedDiff` 按文件拆分，逐行红绿高亮 `+/-/@@`，文件头显示增删行数、可折叠，单文件最多 500 行并提示截断）。`ChangeDetail` 代码对比页签优先级：人工精选 diff（CodeMirror 并排）→ `record.diff`（UnifiedDiffView）→ 文件清单兜底。

### 本地 Git / SVN 历史同步（本地文件夹导入自动带出变更记录）
- **SVN**：新增 `lib/sqliteLite.ts`（纯前端只读 SQLite 解析器：B-tree 遍历、溢出页、varint、记录解码、UTF-8/16 文本；3MB `wc.db` 约 40ms / 2498 行）；`projectImport.ts` 读取 `.svn/wc.db` 的 `NODES` 表，按 `changed_revision` 聚合（`op_depth=0, kind='file'`），生成 `CHG-r<rev>`、`commitHash=r<rev>`、作者、时间（`changed_date` 微秒换算）、改动文件清单（≤40），最多 100 条。
- **Git**：读取 `.git/logs/HEAD`（reflog）+ `.git/HEAD`，提取 `commit:` 记录生成 `CHG-<sha7>`、作者、时间、提交说明、分支，最多 100 条。
- 导入预览通过 `preview.vcsType / vcsNote` 明确提示“检测到 SVN 工作副本，已同步 N 个版本变更记录”。SVN 工作副本不保存提交说明与逐行 diff，变更原因里已注明可在服务器/TortoiseSVN 查看。

### 助手不中断 + 上下文提示词（参考 water-kb-rag）
- **不中断**：`AiAssistant` 收起时由“卸载”改为 `hidden` 隐藏（`AppShell` 始终渲染），最小化再打开仍在继续回答、历史不丢。
- **上下文压缩**：`AiAssistant.buildAgentContext` 把最近 4 轮对话原文作为 `history`（单条截 1200 字），更早轮次压缩成 `summary`（最近 12 条各截 120 字），作为第二条 `system` 消息传给 `runAgent`；系统提示词新增“多轮指代/追问沿用上文，摘要仅作辅助，以工具结果为准”。
- 本地检索模式：追问（`isFollowUpQuestion`）时把上一轮用户问题并入检索词，提升“那它呢？”这类追问的命中率。

### 智能体设置归管理员
- `AgentSettingsDialog.tsx` 拆出可复用 `AgentSettingsForm`；`MaintenanceDialog` 新增「智能体设置」页签（仅管理员可见，与用户管理、系统状态一起仅 admin 可访问），`UserMenu` 管理员菜单直达；助手内齿轮设置按钮与“检查智能体设置”提示仅管理员可见，普通用户看到“模型配置由管理员统一维护”。

### 向量同步卡顿优化（增量 + 连接复用 + 分片）
- **根因**：每次同步都对项目全量分块调用 Embedding（550 分块 = 55 次串行 HTTP），且 `EmbeddingService` 每次调用都新建 `RestClient` + 请求工厂；前端一次 POST 全部 chunks 并逐项目全量重建，长时间占用主线程。
- **后端**：`RagService.ingest` 改为增量——查询已有 `(source_type, source_id, chunk_index)` 的 `content_hash` 与 `embedding::text`，哈希一致（兼容旧版正文哈希）直接复用已有向量、只更新元数据不重写向量；仅新增/变化分块调用 Embedding 并 `ON CONFLICT ... DO UPDATE` upsert；支持 `append / prune / keepKeys` 分批协议；`EmbeddingService` 复用静态 `RestClient` 让 keep-alive 连接池生效；`RagIngestResp` 新增 `reused / embedded` 统计。
- **前端**：`syncProjectRag` 每批 120 个分块提交（首批到末批均 `append=true`，末批 `prune=true` + `keepKeys`），每批后 `setTimeout(0)` 让出主线程并回报进度“分块 x/y（复用 a，新向量化 b）”；`syncAllRag` 项目之间也让出主线程。

### 交互细节修复
- **用户菜单被遮挡**：`UserMenu` 下拉改用 `createPortal(..., document.body)` + `fixed` 定位（按按钮 `getBoundingClientRect` 计算，`z-index: 200`，监听 resize 与捕获阶段滚动跟随，点外部/Esc 关闭），不再被顶栏层叠上下文或主内容面板裁切。
- **返回上一层按钮**：`InterfaceDetail` 关联变更 → `ChangeDetail` 带 `state.backLabel`（“返回接口 API-xxx”）；`ChangeDetail` 受影响接口 → `InterfaceDetail` 带 `state.backLabel`（“返回变更 CHG-xxx”）；详情弹框头部显示带箭头的返回按钮，点击 `navigate(-1)` 回到上一层并保持原详情打开。
- **业务链路右侧快速跳转**：`ProjectFlows` 把每条链路作为 `WikiPage` 的 `toc`（`flow-<id>` 锚点 + `scroll-mt-24`），右侧 sticky 目录列出“序号 + 链路名”，滚动高亮、点击平滑定位。
- **字段说明去冗余**：`parseParams` 展开 DTO 字段时说明只保留字段自身含义（去掉「请求体（@RequestBody） DTO.field：」前缀，非 DTO 参数去掉注解名）；`InterfaceDetail.cleanFieldDesc()` 兼容清理历史数据。
- **助手打开时布局收紧**：`AppShell` 主内容容器在 `aiOpen` 时改为 `max-w-none px-4 py-5 sm:px-5`；`WikiPage` 在 `aiOpen` 时 `gap-4`、右侧目录 `w-32`、字号 `12px`、小节间距收紧，避免右侧大片空白同时保证内容显示完整。

## 第十一轮新增：链接与跳转修复、助手交互、DTO 字段展开与数据库读取数据表

### 链接与跳转定位修复
- **助手回答 / 运维手册里的站内链接可点击**：`MarkdownLite` 原来只识别 `https?://` 外链，改为识别任意 `[文字](非空白)`；新增 `MdLink`（外链 `target="_blank"`，`/` 开头的站内路径走 `useNavigate()` 应用内跳转并保留 ctrl/meta 新开），链接文字支持嵌套 inline（加粗等）。
- **架构页跳转数据与点击项一致**：
  - `ProjectInterfaces` 支持 `?module=`（`useState(() => searchParams.get('module') ?? 'all')` + `useEffect` 同步 + 函数式 `setSearchParams` 保留 `open/module` 参数），架构图模块筛选跳转后只显示对应模块接口。
  - `ProjectArchitecture` 支持 `?open=ADR-xxx` 与 `?open=PAGE-<urlencoded path>`：延迟 150ms 滚动到对应 ADR / 前端页面卡片并短暂高亮 `ring-2 ring-primary/40`（2.8 秒后清除）。
- **运维手册列表预览格式化**：`ProjectOps` 卡片内容改用 `MarkdownLite` 渲染，`max-h-[76px]` 裁切 + 底部渐隐，不再露出 `###`、`**` 等原始语法。

### 交互与助手面板
- **切换项目不再挤压导航**：`Sidebar` 当前项目卡片改为 `relative`，项目列表以 `absolute left-full top-0 z-[90] ml-2 w-60` 在右侧弹出浮层（标题“切换项目（N）”、项目名 + `projectCode · N 接口`、`max-h-[60vh]` 可滚动）；点外部 / Esc / 切换项目自动关闭。
- **问助手按钮可收起**：`ProjectOverview` 的 Hero 按钮与“从这里开始”卡片改为 toggle（文案在“问助手 / 收起助手”间切换），与顶栏按钮一致。
- **助手面板可拖动调宽**：`AiAssistant` 左侧加 2px 拖柄（hover 高亮、`cursor-col-resize`），宽度范围 320–860（不超过视口 72%），松手写入 `localStorage(trace-ai-width)`，双击拖柄恢复默认 420。
- **助手滚动位置记忆**：按项目 + 页签记录 `{top, atBottom}`（`trace-ai-scroll`，滚动防抖 180ms 保存）；默认停在最新消息位置；若用户上翻查看历史，再次打开助手 / 切回项目时恢复上次位置；新提问与新会话重置为跟随底部。

### DTO 字段展开识别
- **前端解析**（`lib/projectImport.ts`）：`parseJavaClass` 支持普通 class 字段与 `record` 构造参数、提取 `extends` 父类；`analyzeSource` 先读全部 Controller 收集参数引用的自定义类型，按类名索引优先读取被引用 DTO 文件（`limits.dtos` 默认 240，GitHub 导入 15→240），递归合并父类字段（父类在前、子类覆盖同名），并纳入 Controller 内嵌 `record`（如 `MemorySaveDTO`）；泛型含空格（`Map<String, String>`）参数类型解析修复；找不到类定义的 DTO 明确标注为「请求体对象 XxxDTO（未在源码中找到该类字段定义）」，不再伪装成普通字段。
- **内置样例生成脚本**（`scripts/generate_rag_archive.py`）：新增 `extract_type_slices / parse_java_class / collect_dto_classes / expand_dto_fields`，扫描 `src/main/java` 全部类（含 Controller 内嵌 record）展开 DTO 字段，重跑生成 `frontend/src/api/rag-archive.generated.ts`（88 个扫描接口 0 个未展开 DTO，`RolePermissionSaveDTO` 展开为 `permissions` + `roleName`）。

### 数据表改为连接代码数据库读取
- **后端**：新增 `POST /api/v1/db/inspect`（`DbInspectController` / `DbInspectService`，需登录）——仅接受 `jdbc:postgresql:` / `jdbc:mysql:`，拒绝含本地文件读取/反序列化危险参数的连接串；只执行只读元数据查询（PostgreSQL 查 `pg_class + obj_description`，MySQL 查 `information_schema.TABLES`），返回 `{ ok, dbType, dbName, host, tables[{name, comment, columns}], error, latencyMs }`，总超时 15 秒，不记录密码；Docker 部署下连接串为 `localhost/127.0.0.1` 时自动回退尝试 `host.docker.internal`；`pom.xml` 新增 `mysql-connector-j`（MySQL 8 自动带 `allowPublicKeyRetrieval=true`）。
- **前端**：新增 `lib/dbInspect.ts`——解析 `application*.yml / yaml / properties`（含 `bootstrap*`、`spring.datasource.*`、`druid`、`master` 与 `dynamic-datasource` 取 `primary`）的 `spring.datasource`，展开 `${VAR:default}` 占位符默认值，按 profile 优先级（激活 profile > dev/local > 其他 > 默认）合并，只接受 PostgreSQL/MySQL；导入时（本地文件夹 / GitHub）先调 `/api/v1/db/inspect`，成功则用真实表清单与表注释生成数据表档案（`source: 'db'` + 字段数），失败或无配置回退 `scanDataTables`（`source: 'entity' | 'sql'`），并在导入预览显示 `dbNote`（成功绿色 / 回退灰色）。
- **架构页“从数据库同步”**：数据表区块右上角新增按钮，弹框可确认/修改 JDBC 连接串、用户名、密码、schema，连接成功写回 `dataTables` 与 `dbConfig`（含最近同步说明与时间），保留已有表的模块/负责人；内置样例项目通过 `trace-builtin-overrides` 本地覆盖写入，不改 mock 源数据。
- **内置样例数据表更新**：`mock.ts` 的 `dataTables` 更新为 water-kb-rag 真实数据库 `waterkb.public` 的 19 张表（含 `sql_datasource`、`sql_tool`、`user_memory`、`vector_store` 等，字段数来自真实元数据）。

## 第十二轮新增：详情页签返回定位、导入即时落库、下拉框统一、设置入口收敛与弹框固定头部

### 详情页签与返回定位
- **接口详情 / 变更详情的当前页签写入 URL**：`InterfaceDetail`（`business/relation/fields/changes`）与 `ChangeDetail`（`trace/diff/impact`）的 `Tabs` 由非受控 `defaultValue` 改为受控 `value/onValueChange`，非默认页签写入 `?tab=`（默认值不写，保持地址干净），用函数式 `setSearchParams` + `replace: true`。
- **返回时回到原页签**：`ProjectInterfaces` / `ProjectChanges` 打开条目时 `next.set('open', ...)` 并 `next.delete('tab')`，关闭时同时删除 `open` 与 `tab`。从接口详情「关联变更」跳到变更详情后点「返回接口 xxx」走 `navigate(-1)`，回到带 `?tab=changes` 的历史地址，自动恢复原页签（变更详情跳受影响接口同理恢复 `?tab=impact`）。

### 导入/创建即时写入服务端数据库
- **`flushNow(keys?)`**（`lib/sync.ts`）：立即读取 localStorage 中指定键（默认全部待推送键）批量 `POST /api/v1/user-data/batch` 并等待结果；成功写 `trace-sync-meta` 并标记 `online`；失败重新入队并按 `RETRY_DELAYS = [2000, 5000, 15000, 30000]` 自动重试（`retryCount` 计数），同时返回 `{ ok, synced, failed, error }`。
- **单条推送失败也会重试**：`pushItem` 统一处理 PUT（成功标记 `online`、清重试计数；失败标记 `offline`），`flushKey` 失败后调用 `scheduleRetry`。
- **`CreateProjectDialog`**：导入（GitHub / 本地文件夹）、创建、导入 JSON 三条路径改为 `async` + `saving` 防重复提交，写入后 `await flushNow([...])`；成功 toast 明确提示「已保存到服务端数据库」，失败提示「已存本机缓存，服务端数据库待同步（原因），稍后自动重试」；预览文案改为“导入后会保存到服务端数据库（user_data_store 表，登录同一账号的不同端口/浏览器自动同步），本机浏览器仅作离线缓存”。
- **文案统一**：`ProjectList`（删除说明/确认）、`ProjectArchitecture`（数据库连接信息）、`agentTools.ts`（档案写入结果）、`MaintenanceDialog`（系统状态与维护提示）、`AgentSettingsDialog` 均改为说明保存在服务端数据库 `user_data_store` 表、本机浏览器仅作离线缓存。

### 交互规范
- **统一下拉框组件**：新增 `components/ui/select.tsx`（原生 `<select>` + `appearance-none` + 右侧 `ChevronDown`，`forwardRef`，`className` 可覆盖高度）；`AgentSettingsForm` 的「模型服务商」「向量服务商」由平铺按钮组改为下拉框（向量服务商切换时重置 `baseUrl/model`）。
- **智能体设置入口收敛**：`AiAssistant` 移除头部齿轮按钮、`AgentSettingsDialog` 渲染、`adminUser/isAdmin` 与「检查智能体设置」按钮；错误提示与欢迎语改为引导至「系统维护 → 智能体设置」（`AgentSettingsDialog` 保留为兼容独立弹窗，主入口为系统维护弹框的 `agent` 页签）。
- **弹框固定头部、仅内容区滚动**：`CreateProjectDialog`、`MaintenanceDialog`、`AgentSettingsDialog`、`ProjectArchitecture`（从数据库同步）等统一为 `DialogContent` `flex max-h-[88vh] flex-col gap-0 overflow-hidden p-0` + `DialogHeader shrink-0 border-b` + 内容区 `min-h-0 flex-1 overflow-y-auto overscroll-contain`；右上角关闭按钮随 `DialogContent` 固定，不再随内容滚走。

## 第十三轮新增：流式回答、推荐追问、上下文隔离、SVN diff 补录与模块下拉

### 流式回答
- `runAgent` 统一走 `requestChatCompletion`：请求体改为 `stream: true`；若响应 `Content-Type: text/event-stream`，用 `ReadableStream.getReader()` 逐块读取 SSE，实时回调 `assistant_delta(text)`，并按 `index` 拼装分多片到达的 `tool_calls.function.arguments`，function-calling 循环不受影响；非流式响应（代理降级 / mock / 兼容网关）仍走原 JSON 解析。
- `AiAssistant` 收到 `assistant_delta` 后直接追加到当前助手消息，显示闪烁光标；整段输出期间跳过 localStorage 持久化（避免逐字写盘和服务端同步），结束时写入完整文本；中断/失败会清掉流式标记。Nginx 各 `/llm/*` location 原本已配置 `proxy_buffering off`，Docker 部署可直接流式输出。

### 推荐追问与上下文隔离
- 新增 `lib/followUps.ts`：`suggestFollowUps` 根据回答中真实出现的档案编号（`CHG-/API-/ADR-/FE-`）、本轮调用过的工具和当前页面生成 3 条可点击追问；本地检索与智能体回答结束时都能显示，点击直接发送。纯规则生成，不增加模型请求与延迟。
- 收紧 `isFollowUpQuestion`：只有句首出现明确指代（`它/这个/该模块/上面/继续/接着…`）才算追问；原来的“长度 ≤14”“任意位置出现 它/该”“为什么/怎么/影响/关联 开头”等宽松规则全部移除。
- `AiAssistant.ask()` 只在明确追问时才调用 `buildAgentContext` 注入最近 4 轮原文与更早摘要；独立问题以空历史发送。系统提示词第 10/10.1 条要求：独立问题禁止带入上一轮项目/模块/接口/变更编号，按模块统计必须用工具重新查证，不得把“最近一次变更”当成所有接口的共同结论，回答只答所问。

### SVN 代码对比与模块筛选
- `ChangeDetail`「代码对比」对 SVN 记录给出真实原因说明：`.svn/wc.db` 只保存改动文件清单和当前基线，不含上一版本正文，本地导入无法离线还原 `svn diff -c rN`；提供可复制命令、diff 粘贴框，保存时校验 unified diff 格式，写入 `trace-user-archives.changes[].diff` 并 `flushNow` 落服务端数据库，之后可像 git 一样逐行查看；`ProjectChanges` 通过 `onDiffSaved` 回调刷新档案。
- `ProjectInterfaces` 模块筛选从 31 个平铺小胶囊改为带接口数的可搜索下拉（`Select`，按接口数降序），旁边保留搜索框和“清除”按钮；URL `?module=` 行为不变。

## 第十四轮新增：前端档案识别、项目强隔离、写入安全闸门与回答区降噪

### water-kb-rag 前端识别
- **根因**：内置样例档案由 `scripts/generate_rag_archive.py` 生成，原脚本只扫 Java Controller 与 git 历史，不解析 `frontend-react/src/App.tsx`；通用导入器 `projectImport.ts` 本来就能解析 React Router `<Route path>`，只是内置样例没有前端页面数据，所以系统误判成“无前端”。
- **修复**：生成脚本新增 `scan_frontend_pages()`，解析 React Router 路由（含 `WithShell` 包裹层内的真实页面组件）、`api/index.ts` / `api/auth.ts` 的 `http.get/post/put/delete` 与 `fetch()`，按 `/api/chat`、`/api/auth`、`/api/docs`、`/api/search`、`/api/admin` 等前缀把接口挂到对应页面并回填 `interfaceId`。重跑生成 19 个前端页面（`frontendPages=19`），`mock.ts` 挂载 `scannedFrontendPages`，架构页/问答现在能识别到前端。

### 项目强隔离（不允许自动跨项目）
- `agentTools.ts` 的 `resolveProject()` 只认显式 `projectCode` 或 `ctx.currentProjectCode`；删除 `DEFAULT_PROJECT_CODE` 兜底，`findAcrossProjects()` 改为 `findInProject()`。`search_knowledge`、`search_code`、`inspect_archive`、接口/变更/运维手册详情未指定项目时直接返回拒绝信息，不再回退到默认项目或全部项目。
- `knowledge.ts` 的 `answerQuestion()` / `traceQuestion()` 与 `rag.ts` 的 `answerQuestionRag()` 删除“当前项目无结果再查全部项目”的兜底与“跨项目命中”提示前缀；答不出就明说没有，不借用其它项目内容。
- 系统提示词第 1、8 条改为“默认且只允许查询当前项目，只有用户明确点名另一个项目才可指定 `projectCode`”，并删除“系统共有 N 个项目”的枚举，避免模型自行带入其它项目名。

### 写入安全闸门
- `ToolContext` 新增 `allowWrite`。`save_project_analysis` 依次检查：本轮 `allowWrite`（用户已二次确认）→ `isAdmin()` 管理员权限 → 内置样例项目只读。任一不满足直接返回失败并给出具体原因。
- `AiAssistant.ask(text, { allowWrite })` 检测“补全档案/写入档案/修改档案”等写意图：非管理员直接提示无权限并把问题放回输入框；管理员弹确认框，说明将修改哪些内容，点「确认允许本轮写入」后才带 `allowWrite: true` 调用智能体。取消则原样放回输入框，不发请求。

### 工具调用与回答区降噪
- 默认工具轮次上限从 8 提到 12，超限提示改为“已连续调用 12 轮工具后主动停止”，工具步骤区展示“上限 12 轮”。
- 工具调用详情（推理/执行过程）默认折叠，点「展开工具调用（N 步）」才显示，不再刷屏。
- 落地页链接按 `to|label` 去重并最多显示 4 个；推荐追问去掉蓝色底框改为虚线轻边框，欢迎语/引导式回答不再叠加推荐追问，解决“推荐追问重复、回答下面一大堆不好看”的问题。

### 验证
- 新增 `smoke14.ts`（16 项）验证前端档案、项目隔离、写入权限、追问去重与提示词隔离；全量 9 个冒烟脚本共 156 项全部通过。Docker 重建前端后 8088 `/login` 返回 200，产物含本轮新文案。

## 第十五轮新增：列表降噪、去掉内置样例与业务链路改为流程图

### 列表与显示细节
- `InterfaceDetail`「关联变更」页签只保留编号 / 状态 / 时间 / 标题，移除整段 `reason` 正文，详情点进去再看。
- `Badge` 的 `warning` 变体原来用 `text-warning-foreground`（白字）配 `bg-warning/10`（浅橙底），几乎看不清；改为 `border-warning/25 bg-warning/10 text-warning`，所有琥珀色徽标（含「关联数据表」）恢复可读。
- `Sidebar` 切换项目浮层列表高度由 `max-h-[60vh]` 改为 `max-h-[260px]`（约 6 条），项目再多也只在浮层内滚动，不会撑满屏幕。

### 去掉所有内置样例
- `projectStore.ts` / `project.ts` 不再读取 `api/mock.ts`：项目列表只返回用户本地 / GitHub 导入或手工创建的项目；`getProjectScope` 统一从 `trace-user-archives` 读取档案并生成通用 8 步导读。
- 兼容函数 `builtinProjectCodes` / `isBuiltinProject` / `getDeletedBuiltinProjects` / `restoreBuiltinProjects` 保留为空实现，`ProjectList` 移除「恢复示例项目」入口与相关文案；`ProjectArchitecture` 的技术分层、`ProjectGuide` 的自测题提示、`agentTools` / `agent.ts` / `AiAssistant` 中的「内置项目只读」说明全部去掉。
- 服务端 `user_data_store` 里的真实项目（当前为 `sz-h5-vue2`）不受影响；前端 bundle 从 1.4MB 降到 587KB（样例档案被 tree-shake）。
- 冒烟夹具 `seed.ts` 把原样例档案当作「用户导入的真实项目」写入档案库，保证检索 / 工具 / RAG / 隔离测试仍按真实项目路径验证。

### 业务链路改为「概览 → 流程图 → 下钻」
- `ProjectFlows` 从纵向长列表重写为三层：每条链路先显示一句话概述、入口 / 出口接口与最近变更时间；主干把环节横向排成流程节点（序号 + 阶段标签 + 标题 + 一行说明 + 关联编号），节点间箭头连接、超宽横向滚动；默认不展示详细说明，点节点才在下方展开完整 `desc` 与「查看接口档案 / 查看变更记录」按钮，点第二下收起。
- 阶段标签由环节名推断（触发 / 校验 / 检索 / 存储 / 生成 / 输出 / 处理），只作定位辅助，不改动档案数据；右侧目录仍按链路锚点快速跳转。

### 验证
- 新增 `smoke15.ts`（18 项）验证无内置样例、真实项目档案、链路数据结构与阶段推断；smoke、smoke_agent、smoke9–smoke14 全部回归通过，合计 155 项。`smoke_import` 为真实 GitHub API 用例，本轮复跑时遇到匿名访问限流（每小时 60 次）中断，与代码改动无关。
- `npm run build` 通过，Docker 重建前端并部署，8088 `/login` 200，产物含「点击上方任一环节」「只展示真实项目」，不再含「恢复示例项目」。

## 第十六轮新增：推理与答案分离、SVN 导入、GitHub 提速与业务链路去伪

### 助手回答
- `AiAssistant` 新增 `splitAssistantText()`：模型偶尔在正文前写「我需要查询…/让我使用…工具」这类过程说明时，自动拆到带「推理过程」标签的浅灰左边框小块，和正式答案明显区分；流式输出期间不拆，结束后再拆。
- 提示词新增 6.1 / 6.2：是非题（是不是/能不能/是否/对吗）第一行必须直接给「是/否/不一定」结论，再用不超过 3 句话说明依据，禁止复述问题、罗列大段档案或主动输出表格；最终回答禁止输出任何工具调用过程文字，正文直接从结论开始。

### 界面细节
- 项目列表操作列「进入」按钮去掉异常箭头；GitHub Token 输入框占位文案改为「选填：需要时粘贴 Personal Access Token」，不再像已填值。
- `InterfaceDetail` / `ChangeDetail` 新增 `backOnClose`：从业务链路等页面跳转打开详情时（location.state），关闭弹框走 `navigate(-1)` 回原页面，不再停在目标列表页。

### SVN 导入与 GitHub 提速
- 导入弹框新增「SVN 工作副本导入」页签：选择本地 SVN 工作副本目录，复用本地文件夹扫描，读取 `.svn/wc.db` 的提交历史生成变更记录；明确说明 SVN 工作副本不含上一版本正文，逐行 diff 需在仓库执行 `svn diff` 后粘贴。仓库 URL 直连需服务端 SVN 客户端，当前未开放。
- GitHub 解析慢的根因是 Controller / DTO / 前端文件逐个 `await readFile()` 串行下载；三处都改为 `mapLimit(..., 8, ...)` 并发读取，结果顺序不变。
- 提交记录不再只取最近 100 条：抽出 `fetchAllGithubCommits()` 逐页拉取（`per_page=100&page=N`，50 页保护上限），失败页保留已收集数据；最近 10 条仍拉取逐行 diff。弹框文案同步改为「全部提交记录（分页拉取，上限 5000 条）」。

### 业务链路去伪
- 根因：`deriveFlows()` 按前端路由分组，把页面清单伪装成链路（forecast 下 5 个环节都叫「预报」），环节之间没有真实业务先后关系。自动导入不再生成这类链路；已入库的 `flow-group-` / `flow-page-` / `flow-mod-` 在 `getProjectScope` 展示层过滤，不删除原始数据。
- `project.chains`（来自真实技术结构的前端→网关→服务→存储链路）转换为可信链路优先展示；无可信链路时显示空状态并说明应由人工或智能体基于档案定义。

### 验证
- 新增 `smoke16.ts`（12 项）验证推理段拆分、提示词新规、提交分页拉全（100+37）、伪链路过滤；`smoke9` 断言改为「自动导入不再伪造业务链路」。全量 10 个脚本 167 项全过。`smoke_import` 仍受 GitHub 匿名限流影响，与代码无关。
- `npm run build` 通过，Docker 重建部署，8088 `/login` 200，产物含「推理过程」「SVN 工作副本导入」「全部提交记录」「页面清单伪装成链路」。

## 第十七轮新增：项目清理、业务链路层级、页面截图、数据表字段与 MyBatis 收敛

### 删除项目后的残留清理
- `deleteProject()` 除了项目、档案外，同步清理 `trace-ai-chat-v1:<code>` 助手对话、`trace-ai-scroll` 中该项目的滚动位置、`trace-page-shots` 中该项目的页面截图；同编码以另一种方式重新导入时不会串到旧聊天记录。其他项目的数据不受影响。

### 业务链路改为「阶段 → 环节」层级树
- 用户反馈“业务链路不应该是一条线，是有层级关系的”，不再用抽象选项反复确认，直接改出效果：`ProjectFlows` 主干由横向节点改为阶段分组的层级树——阶段节点带竖线脉络，每个阶段下面是该阶段的环节卡片（保留原始序号，点卡片在下方展开详细说明与接口/变更跳转）。
- 新增 `inferStage()` / `groupByStage()`：按「触发 → 校验 → 检索 → 处理 → 存储 → 生成 → 输出」固定顺序归组，环节仍按原始 `index` 展示，右侧目录增加「页面截图」锚点。

### 业务功能页面截图（自动抓取）
- 用户选择截图来源「自动抓取」：新增 `lib/pageShots.ts`，进入项目内任一页面 1.2 秒后自动抓取主内容区，压缩到 960px 宽、JPEG 0.72 后按「项目 + 路由」存入 `trace-page-shots`，经 `flushNow` 同步服务端；同一路由 7 天内不重复抓取。
- 带 `data-shot-ignore` 的节点自动排除；新增 `PageShotGallery` 组件（缩略图/大图预览/重新抓取/删除），挂在「系统架构 → 页面截图」和「业务链路 → 业务功能页面截图」两处。截图失败静默跳过，不影响业务页面。

### 数据表字段与编辑
- 后端 `DbInspectService` 连库巡检时增加 PostgreSQL / MySQL 字段明细查询（字段名、类型、注释、主键、可空），`DbTableInfo.fields` → 前端 `TableFieldArchive[]`。
- 系统架构页表名可点击打开「字段档案」弹框；管理员可新增/编辑数据表，字段按「名称|类型|描述」逐行登记，保存后 `updateProject` + `flushNow` 立即写库；非管理员只读。

### GitHub 导入的前端识别
- `frontendPriority()` 优先读取 `App.tsx` / `main.tsx` 与 router/routes/menu/nav/sidebar 入口，其次 API 封装、再普通 tsx/jsx/vue，避免 `frontend-react` 下大量页面把真正的路由文件挤出读取窗口。
- GitHub 导入前端文件上限 80 → 300，Controller 40 / DTO 240 / 代码证据 120 不变；冒烟用 320 个干扰页面 + 1 个 `frontend-react/src/App.tsx` 验证仍能识别 `/dashboard` 等路由。

### 后端 SQL 收敛到 mapper-xml
- 新建 `SystemUserMapper`、`UserDataStoreMapper`、`KnowledgeChunkMapper` 三个接口与对应 `resources/mapper/*.xml`，`AuthService`、`UserDataService`、`RagService` 全部改为 Mapper 调用，服务层不再出现 `JdbcTemplate`。
- pgvector 的向量写入/余弦检索也迁入 XML：批量 upsert 用 `<foreach>`，复用分块传 `null` 向量并在 `ON CONFLICT` 时保留原向量；`<=>` 用 XML 实体转义。
- `DbInspectService` 保留 JDBC：连接的是用户在运行时提供的数据源（导入项目的配置文件），无法绑定静态 mapper；系统自身数据表访问已全部走 mapper-xml，服务类注释中已说明。

### 验证
- 新增 `smoke17.ts`（20 项）验证删除项目清理（聊天/滚动/截图）、阶段分组、GitHub `frontend-react` 路由识别、数据表字段映射、截图归档读写、mapper-xml 存在与服务层无 JdbcTemplate；全量 12 个脚本 206 项全部通过。`npm run build` 与 `mvn -q -DskipTests package` 均通过，Docker 重建部署完成。

## 第十八轮新增：智能体后端托管与SSE代理、会话服务端持久化、多轮消解与推荐追问标记块

> 参考 water-kb-rag 项目的智能体实现（Spring AI + 水文SQL工具链）后按优先级取舍：采纳会话服务端持久化、后端代理与Key托管、熔断/超时/降级/停止落库、短句消解、推荐追问标记块、用量统计、rAF节流与防重、防编造硬约束；不照搬其Spring AI/Reactor、Text2SQL工具、ES/rerank/多租户与会话树fork（与当前前端function-calling + 档案/源码工具体系不匹配）。

### 模型配置后端托管与SSE代理
- 新增Flyway迁移`V5__agent_chat.sql`：`agent_chat_session`、`agent_chat_message`、`agent_model_config`、`agent_usage_log`四张表（含索引与COMMENT）。
- 新增`SecretCipher`（AES-256-GCM，密钥由`trace.agent.secret`/环境变量`AGENT_SECRET`派生，格式`enc:v1:<base64>`，无前缀视为历史明文）、`AgentCircuitBreaker`（按模型连续失败3次打开60秒，半开试探）。
- 新增`AgentModelService`与`AgentModelController`（`/api/v1/agent/models`）：登录用户只能读取已启用模型（不含Key，仅`hasApiKey`/`apiKeyMasked`）；新增/编辑/删除/设默认/测试连接仅管理员；所选模型熔断时自动回退到其他健康启用模型，无可用返回503。
- 新增`AgentChatService`与`AgentChatController`（`/api/v1/agent`）：`POST /chat/stream`用`StreamingResponseBody` + `java.net.http.HttpClient.sendAsync`透传上游SSE，首包60秒超时，请求带`stream_options.include_usage`（400且含该字段时去掉重试一次），尾部解析`prompt_tokens/completion_tokens/total_tokens`写入`agent_usage_log`；错误写成`data: {"error":{...}}`事件；响应头`X-Accel-Buffering: no`与`X-Agent-Model`等。
- `EmbeddingService`在无独立Key时回退复用对话模型配置（`fallbackForEmbedding`），前端不再下发复用Key。
- 前端新增`lib/agentApi.ts`：模型缓存只存非敏感字段（名称/服务商/模型名/Key掩码），选中模型与自动跳转存浏览器；旧版含明文Key的`trace-agent-config`在启动时清理、同步层排除并在服务端残留时异步删除。
- `lib/agent.ts`的`requestChatCompletion`改走后端`/api/v1/agent/chat/stream`并携带`modelId`，解析delta/tool_calls/usage/error；`runAgent`累计各轮usage返回`AgentUsage`；新增`completeChatOnce`（不带工具的单轮调用），`archiveEnrich.analyzeProjectWithAgent`改为经代理请求，前端不再直连上游模型。
- 管理端「系统维护 → 智能体设置」改为后端模型CRUD：模型列表（名称/服务商/Key掩码/启用/默认）、新增/编辑（编辑时Key留空不修改）、删除（二次确认）、设为默认、测试连接（已保存模型直接用库中Key）；`AgentSettingsDialog`同步改造。

### 会话与消息服务端持久化、多会话
- `agent_chat_session`/`agent_chat_message`按「登录用户 + 项目编码」隔离，服务端为唯一数据源；会话支持新建、重命名、删除，切换项目自动加载最近会话，删除项目时清理该项目全部会话（`deleteAgentSessionsByProject`）。
- 助手头部新增历史会话面板（列表/切换/重命名/删除/新建）与模型切换下拉（仅显示已启用模型）；每次提问与回答（含手动停止/异常时的部分回答）都会落库；旧版本地聊天缓存启动时清理。

### 多轮消解、推荐追问与体验
- 新增`lib/contextResolver.ts`：`needsContext`（≤6字或≤18字且疑问词开头）、`isEllipticalFollowUp`、`isEnumerationQuestion`、`lastUserTopic`、`augmentQuery`；本地检索时把上一轮问题并入检索词，智能体模式在短句时追加【多轮追问】提示，把上一轮议题显式告知模型。
- 提示词第11条要求模型用【推荐追问】…【推荐追问结束】标记块输出2~3条追问；`followUps.ts`新增`stripFollowUpBlock`/`parseFollowUps`，流式半成品标记实时隐藏，回答优先使用模型给出的追问、否则规则兜底；正文剥离标记块后再保存。
- 提示词第6条增强防编造硬约束（档案与源码工具均未查到证据时明确说明，严禁凭通用常识推测项目实现、编造字段/接口/配置/依赖）。
- 流式增量用`requestAnimationFrame`节流刷新；1.5秒内重复提问防抖；问题超过2000字拦截；消息底部显示耗时与token用量。
- `nginx.conf`的`/api/`增加`proxy_buffering off`、`proxy_http_version 1.1`与`proxy_read_timeout 300s`，保证SSE流式逐块下发。

### 验证
- 新增`smoke18.ts`（56项）：推荐追问标记块剥离/解析与流式半成品隐藏、短句消解、模型缓存与配置加载（不含明文Key、旧配置清理）、会话/消息接口路径与参数、提示词防编造与推荐追问要求、对话请求走后端SSE代理（modelId/tools/usage/错误事件）、单轮补全与档案补全不带tools、V5迁移/SecretCipher/代理实现/Nginx关闭缓冲、mapper-xml驼峰别名双引号等检查。
- 全量12个冒烟脚本（smoke、smoke_agent、smoke9~smoke18）合计243项全部通过；`npm run build`、`mvn -q -DskipTests package`通过；Docker重建后端（含svn客户端）与前端镜像并部署。
- 部署验证（8088前端 + 18088后端）：Flyway校验5个迁移并应用V5；`/login`、`/projects/water-kb-rag`、`/api/v1/rag/stats`（240分块，项目编码正常）200；创建模型返回`hasApiKey=true`与掩码`sk-****3456`、`/models/all`不含`apiKey`字段、数据库`api_key`为`enc:v1:`密文；会话新建/列表/消息保存与读取/删除均正常；`/api/v1/agent/chat/stream`返回`text/event-stream`并在上游不可达时下发`data: {"error":{"message":"模型服务连接失败：网络不可达","status":502}}`，`agent_usage_log`记入1条失败用量；测试数据已清理。
- 修复：第十七轮迁移到mapper-xml的`AgentChatMapper / AgentModelConfigMapper / SystemUserMapper / KnowledgeChunkMapper`中驼峰别名未加双引号，PostgreSQL会把`AS userId`折叠为小写`userid`，导致`resultType=map`时Java端`row.get("userId")`取不到值（会话归属校验NPE、模型Key/默认标记读不到、登录密码哈希读不到）。已全部改为双引号保留大小写，并在`smoke18`加回归检查。

## 第十九轮新增：镜像构建提速（Maven 阿里云镜像 + 依赖缓存挂载）

> 问题：每次 `docker compose build` 都很久。实测后端构建停在 `mvn dependency:go-offline` 7 分 39 秒无推进——容器内直连 Maven Central 仅约 100KB/s（阿里云镜像实测 2.88MB/s），且此前后端镜像一直用本机 jar 临时 Dockerfile 构建，多阶段 Maven 层从未进过缓存，每次全量重下。

- 新增 `backend/docker/settings.xml`：`<mirrorOf>central</mirrorOf>` 指向 `https://maven.aliyun.com/repository/public`，构建时 `COPY` 到 `/root/.m2/settings.xml`。
- `backend/Dockerfile`：删除 `mvn dependency:go-offline || true`（最慢且吞错误），改为 `RUN --mount=type=cache,target=/root/.m2/repository mvn -B -Dmaven.test.skip=true package`，依赖跨构建复用，跳过测试编译少下一批测试依赖；最终阶段 apt 源（阿里云）+ `subversion` 保持不变。
- `frontend/Dockerfile`：`npm ci` 增加 `--mount=type=cache,target=/root/.npm`，更换 `package-lock.json` 时复用已下载的 tarball。
- `frontend/.dockerignore` 补充 `*.tsbuildinfo`、`.workbuddy_tmp*`，减少无关文件进入构建上下文。
- 实测耗时（同一台机器）：后端清缓存首次 **66 秒**（Maven 步骤 64.2 秒，改前 7 分 39 秒仍未完成）；改一行 Java 后增量重建 **10 秒**（Maven 步骤 7.6 秒）；前端换缓存挂载首次 **30 秒**（`npm ci` 14.4 秒 + `npm run build` 14.6 秒），改一行源码后增量 **16 秒**；无改动全缓存 1 秒。
- 验证：重建后端镜像并 `docker compose up -d --no-build` 重启，Flyway 校验 5 个迁移通过、启动 3.8 秒；`/login`、`/projects/water-kb-rag` 200；重跑 E2E（模型 Key 加密/掩码、会话与消息 CRUD、SSE 502 错误事件、`agent_usage_log` 记失败用量、清理后模型数 0）全部通过。

## 第二十轮新增：工具权限注册表、引用归因、提示词外置、用量统计、会话分支/换一批/图片提问

### 工具权限注册表（按角色限制工具）
- 前端 `src/lib/toolPermissions.ts` 与后端 `ToolPermissionRegistry.java` 维护同名注册表（16 个工具：名称、中文名、是否写入、允许角色）；`save_project_analysis` 为唯一写入类工具，仅 `admin` 可用，其余 15 个只读工具对 `user`/`admin` 开放；未知工具默认拒绝。
- 前端 `runAgent` 只把当前角色有权限的 `tools` 发给模型（`filterToolsByRole`），工具执行前再校验一次，无权工具直接拒绝并把「工具权限不足」结果回传模型；后端 `POST /api/v1/agent/chat/stream` 代理按登录角色再过滤一次 `tools` 兜底。
- 新增 `GET /api/v1/agent/tools`（登录用户可读）返回注册表；「系统维护 → 智能体设置」新增只读「工具权限注册表」展示区；角色从 `trace-auth-user` / `AuthContext` 获取，规范化后只有 `admin` 视为管理员。

### 引用归因（结论可点回源码行）
- 新增 `src/lib/sourceRefs.ts`：`search_code` / `list_interfaces` / `get_interface_detail` / `get_project_overview` / `find_usage` / `explain_error` 等工具结果收集 `sources: SourceCitation[]`（file/line/snippet/term/route）；`runAgent` 汇总去重后随结果返回并写入消息 `sourceRefs`（JSONB）。
- 回答渲染时用 `linkifySourceRefs` 把命中的「文件路径:行号」转成 Markdown 站内链接（代码块与已有链接不改写，行内代码命中出处也可点击）；回答下方展示「源码出处」标签（file:line）。
- 链接指向 `/projects/:code/code?topic=&file=&line=`；`ProjectCode` 页支持 `?file=&line=` 定位：滚动到对应源码线索并高亮「当前定位」，找不到时给出未命中提示，可「清除定位」。

### 提示词移到配置文件
- 提示词正文全部迁移到 `src/config/agent-prompt.json`（`version`、`intro`、`toolsLine`、`roleLines.admin/user`、`methodTitle`、`rules[]`、`followUp`、`extraRules[]`），新增 `src/lib/agentPrompt.ts` 负责读取配置与替换占位符（`{{currentPath}}` / `{{projectLine}}` / `{{projectDetail}}` / `{{roleLine}}`）。
- `agent.ts` 的 `buildSystemPrompt(ctx, role?)` 保留原签名，改为委托 `renderSystemPrompt` 渲染；原提示词文本逐字保留（含推荐追问标记块、是非题直答、禁止过程说明、项目强制隔离等），新增角色说明行与第 12 条引用归因规则（允许引用工具结果中的真实文件:行号，结合图片内容回答）。

### 服务端用量统计页（按项目、按模型）
- 新增 Flyway `V6__agent_round20.sql`：`agent_usage_log` 增加 `project_code` 及项目/模型索引；`/chat/stream` 请求体新增 `projectCode`（前端自动带当前项目编码），每次代理请求落库时记录所属项目。
- 新增管理员接口 `GET /api/v1/agent/usage/stats?days=30`（`days=0` 为全部）：返回总量（请求数/成功/失败/输入输出与总 tokens/平均耗时）、`byModel`、`byProject`、`daily`、`recent`（最近 20 条，含失败原因）；普通用户访问返回业务码 403。
- 前端新增 `AgentUsagePanel`（时间范围 7/30/90/全部、总量卡片、按模型表、按项目表、按天趋势条、最近调用记录、刷新），挂在「系统维护 → 用量统计」页签（仅管理员），用户菜单新增「用量统计」入口。

### 会话分支、首屏推荐问题换一批、图片提问
- 会话分支：V6 给 `agent_chat_session` 增加 `parent_session_id`、`fork_from_message_id`；新增 `POST /api/v1/agent/sessions/{id}/fork`（可选 `title`、`upToMessageId`，复制消息并可截断到某条消息为止，默认标题「原标题（分支）」）；前端历史会话面板每项新增「分支」按钮，助手回答操作行新增「从此分支」，分支会话在列表带「分支」标记。
- 首屏推荐问题换一批：新增 `src/lib/quickQuestions.ts`，结合当前页面与项目真实档案（接口名、变更编号、业务链路、模块、源码主题、项目列表真实项目名）生成问题池，首屏展示 4 条，点「换一批」轮换下一批。
- 图片提问：输入框左侧新增图片按钮（`accept="image/*"`，最多 4 张，超过 10MB 跳过），前端压缩为长边 ≤1280 的 JPEG（尽量 ≤600KB，gif/svg 原样保留）；待发送区展示缩略图可移除；用户消息展示图片缩略图；发送模型时 user content 转为 OpenAI 多模态数组（`text` + `image_url`）；附件随消息以 `attachments`（JSONB）落库并在历史会话中还原。

### 验证
- 新增 `smoke19.ts`（75 项）：提示词配置外置与占位符/角色行/第 12 条规则、agent.ts 不再硬编码提示词、工具权限注册表与角色过滤/执行前拒绝/后端兜底、引用归因（链接生成、行内代码/代码块/不误链、工具 sources 收集）、推荐问题池与换一批、fork 接口/消息 sourceRefs 与 attachments/用量统计与工具注册表接口、V6 迁移与后端实现、mapper 驼峰别名双引号、前端界面源码检查。
- 全量 12 个冒烟脚本（`smoke`、`smoke9`~`smoke19`）合计 **303 项全部通过**（同步修正 smoke10 的 SVN 历史上限断言与 smoke16 的 GitHub 并行分页断言为当前实现语义）；`npm run build`、`mvn -q -DskipTests package` 通过。
- 部署验证（8088 前端 + 18088 后端）：重建前后端镜像并 `docker compose up -d --no-build`，Flyway 校验 6 个迁移并应用 V6；`/login`、`/`、`/projects/water-kb-rag/code?file=...&line=42` 200；`/api/v1/agent/tools` 管理员与普通用户均返回 16 项（`save_project_analysis` 仅 admin）；普通用户访问 `/api/v1/agent/usage/stats` 返回业务码 403；会话消息保存并读取 `attachments` 与 `sourceRefs`（file/line/route）；fork 全量复制 2 条消息、`upToMessageId` 截断复制 1 条，列表带 `parentSessionId`；本机 mock 上游实测 `/chat/stream`：管理员请求上游 `tools` 含 `save_project_analysis`、普通用户请求上游仅剩 `list_projects`，多模态 user content 为 2 段数组，SSE 原样透传「mock 回答」，`agent_usage_log` 记录 `project_code=water-kb-rag`、`success=true`、`total_tokens=15`，用量统计按项目/按模型聚合正确；测试模型、会话、临时用户与用量记录已清理。全程未操作浏览器。

## 第二十一轮新增（修复）：旧模型配置入库、架构图/关联变更可展开

### 旧版浏览器模型配置迁移到数据库
- 问题：早期版本把模型配置（含 API Key）保存在浏览器 `localStorage` 的 `trace-agent-config`；后来改为服务端托管（`agent_model_config`）后，`loadAgentConfig()` / `sync.ts` 启动时会直接清理该旧键，导致「数据库里没有模型 + 浏览器旧配置被删」→ 设置页显示「还没有配置模型」、助手连不上模型。
- 修复：`agentApi.ts` 新增 `readLegacyAgentConfig()` / `clearLegacyAgentConfig()`；`loadAgentConfig()` 改为**数据库已有模型缓存时才清理旧键**，数据库为空时保留旧配置。
- 「智能体设置」在模型列表为空且检测到旧配置时，展示提示条（服务商 · 模型 · 打码 Key · Base URL）与「写入数据库」按钮：一键 `POST /api/v1/agent/models` 新建并设为默认，成功后清理浏览器里的明文 Key；`sync.ts` 启动时也不再无条件删除旧配置。
- 已把本机找回的旧配置写入数据库：`通义千问 DashScope / qwen-plus`（id=7，provider=`dashscope`，baseUrl=`https://dashscope.aliyuncs.com/compatible-mode/v1`，enabled，默认模型，Key 加密存储 `sk-****vaDI`）；`POST /api/v1/agent/models/test` 返回「连接成功，模型回复：ok」，`/api/v1/agent/chat/stream` 真实流式回答返回「可用」。

### 架构图与关联变更不再「另 N 个」截断
- `ProjectArchitecture.tsx` 架构图三层（前端页面 12、后端模块 12、数据表 16）原先是不可点击的「另 N 个页面/模块/表」静态文案，现改为可点击的「展开其余 N 个页面/模块/表」与「收起」按钮（`showAllPages` / `showAllModules` / `showAllTables`）。
- 架构图标签同时可点：前端页面标签点击定位并高亮下方「前端页面」清单中的对应卡片；数据表标签点击打开字段档案弹框（原仅悬停提示）；模块卡片仍直达接口档案。
- `InterfaceDetail.tsx` 关联变更页签原「仅显示最近 20 条」改为「展开全部 N 条关联变更 / 收起，只看最近 20 条」。
- 其余页面排查：`ProjectOverview` 的核心业务链路（前 2 条）与最近变更（前 3 条）均有「全部 N 条」入口；架构页的模块地图、前端页面、数据表表格本身为全量渲染，无需展开。

### 验证
- 新增 `smoke21.ts`（18 项）：旧配置在数据库为空时不被删除、已有模型缓存时被清理、`readLegacyAgentConfig` 字段解析/非法 JSON/占位 Key/未知服务商回退 `custom`、`clearLegacyAgentConfig`、架构图三处展开按钮与可点击标签、接口详情关联变更展开、设置页一键写入数据库。
- `npm run build` 通过；重建 `trace-frontend` 镜像并重启（8088 根路径 200，新产物 `index-CQ9R2jwm.js` 200，`/projects/water-kb-rag/architecture` 200）；`/api/v1/agent/models` 返回 1 条默认模型；真实模型连通测试通过。全程未操作浏览器。

## 第二十二轮新增：助手界面清理、独立档案巡检与一键补齐、统一权限管理、源码切块与三路混合检索

### 1) 助手界面清理（AiAssistant）
- **历史会话打开时隐藏输入区**：点历史会话按钮只展示会话列表，底部输入框隐藏，避免「看历史时下面还有输入框」的割裂。
- **去掉会话分支**：历史会话列表去掉「分支」图标、徽标与「分支此会话」按钮，回答操作行去掉「从此分支」；后端 fork 接口保留兼容，不再有界面入口。
- **档案巡检移出助手面板**：助手只保留知识问答，不再有「知识问答 / 档案巡检」页签（因此页签也不需要固定）；巡检改为独立页面（见第 2 节）。未配置模型时问「巡检/缺口/待完善」会直接打开该页面。
- **回答区降噪**：原来混在一起的「出处」chips、「源码出处」chips 合并为一个可折叠的「参考出处 N」；推荐追问最多保留 2 条且改为纯文字按钮（无底色边框）；操作行只留「复制」与耗时/token，去掉模式说明文字。

### 2) 档案巡检独立页面 + 规则扩充 + 一键补齐
- 新页面 `/projects/:code/inspect`（侧栏「运维 → 档案巡检」，带缺口数量角标）：体检概览（总数/需关注/可补齐/分类统计）、待处理缺口（按分类分组，每条「去处理」直达对应页面）、一键补齐（管理员）。
- 巡检规则从 7 条扩到 16 条（`knowledge.ts` 的 `runInspection`）：接口与变更（无接口、接口无关联变更、变更缺评审人/注意事项）、字段字典、业务与运维（缺业务链路/只有架构链路缺业务链路、缺运维手册）、项目档案（缺描述/架构说明/调用链路/术语表/架构决策/前端页面/数据表）、源码线索、上手与自测（缺启动步骤、缺自测题）；每条发现带 `category` 与 `fix` 标记。
- **一键补齐**（`src/lib/inspectionFix.ts`，仅管理员）：只基于档案已有真实数据生成草稿（不编造业务事实），写入前逐项预览，确认后写入本地档案并 `flushNow` 落库回读；不会覆盖已有同类数据。可补齐项：项目描述、架构说明、术语表、启动步骤、业务链路（按后端模块把接口串成链路，草稿标注待确认业务顺序）、运维手册（部署/故障/发布三篇）、自测题（附答案与依据编号）。`ProjectArchive` 新增 `selfChecks` 字段，8 步导读页「自测验收」现在能展示补齐后的自测题。
- 已对真实项目执行补齐并写入服务端：`water-kb-rag` 补齐术语表 40 条、业务链路 10 条、自测题 4 道；`sz-h5-vue2` 补齐自测题 5 道（剩余缺口为「变更未登记受影响接口/评审人/注意事项」「字段字典未覆盖」等需人工补充的信息）。

### 3) 系统维护：页签固定 + 统一权限管理 + 提示改问号
- `MaintenanceDialog.tsx`：页签栏从滚动容器移到标题栏下方固定（不随内容滚动），新增管理员页签「权限管理」（账号安全 / 用户管理 / 智能体设置 / 权限管理 / 用量统计 / 系统状态）。
- **权限体系统一**：新增 `ToolPermissionPanel.tsx`，按「工具 × 角色」开关编辑权限矩阵，保存后立即对所有用户生效；「智能体设置」里的只读「工具权限注册表」已移除，改为提示条指向权限管理页签。
- 智能体设置与系统维护表单的括号提示（如「配置名称（显示在助手头部…）」「API Key（留空表示不修改原 Key）」「向量服务商（独立配置，可留空）」等）改为字段名旁的小问号图标（悬停显示说明），能删的提示直接删除；用户管理/密码表单的括号说明改为 placeholder。

### 4) 去掉业务功能页面截图
- 删除 `PageShotGallery.tsx`、`lib/pageShots.ts`，架构页与业务链路页的「业务功能页面截图」区块与目录项移除，`AppShell` 的自动抓取截图逻辑移除，`projectStore` 删除项目时不再清理截图。
- `sync.ts` 不再同步 `trace-page-shots`，启动时清理本地与服务端残留（服务端原 524KB 截图数据已删）。

### 5) 后端：数据库驱动的工具权限（V7 迁移 + 接口）
- `V7__role_tool_permission.sql`：新建 `role_tool_permission(role, tool_name, allowed, update_time)`，写入 16 个工具 × 2 个角色默认权限（普通用户默认禁用写入类 `save_project_analysis`）。
- `ToolPermissionService` + `RoleToolPermissionMapper`（mapper-xml）：权限矩阵以数据库为准，缺行/异常回退注册表默认值，未知工具默认拒绝；`AgentChatService` 转发上游前按数据库矩阵过滤 tools。
- 新增 `GET /api/v1/agent/tool-permissions`（管理员读）与 `PUT /api/v1/agent/tool-permissions`（管理员保存，校验工具名，保存即生效）；`GET /api/v1/agent/tools` 改为返回同一份数据库矩阵；前端 `toolPermissions.ts` 改为拉取服务端矩阵并缓存（不可用时回退内置默认值），打开助手时自动刷新。
- 新增 `GET /api/v1/user-data/{key}` 单键回读接口（供关键写操作落库校验）。

### 6) 源码切块入向量库 + 三路混合检索
- `rag.ts` 的 `buildRagChunks`：源码线索不再按主题聚合成 1 块（原 40 行/12 文件截断），改为按「主题 + 文件」切块（每个文件一块，超长按行续块、`chunkIndex` 递增），块正文带项目、主题、文件路径与 `L行号 [命中词] 片段`；`sourceId` 仍指向主题知识条目以兼容深链。
- 新增 `table` 知识类型（数据表档案进入知识索引与向量库，路由 `/architecture?open=TABLE-表名` 自动定位高亮该表）。
- `hybridSearch` 升级为三路：**结构化精确命中**（接口编号 `API-xxx`、变更编号 `CHG-xxx`、ADR 编号、接口路径 `/a/b`、文件名 `Xxx.java`、代码标识符，命中即加权且不依赖分词）+ **关键词**（中文分词/字段加权/IDF）+ **向量语义**（pgvector 相似度叠加）；`answerQuestionRag` 在关键词未命中时用结构化命中兜底。
- 已重建两个项目的向量索引：`water-kb-rag` 690 块（含源码块 48、数据表 19）、`sz-h5-vue2` 567 块（源码块 69、数据表 6），合计 1257 块（原 240 块）；语义检索实测「涉河工程上报记录新增接口」Top1 命中 `API-SHPROJECTR-003`、「JwtAuthFilter 怎么校验令牌」Top1 命中 `JwtAuthFilter.java` 源码块。

### 7) 真实问题评测集 + 备用模型 + 关键写操作落库回读 + 导读按项目打卡
- **评测集**：`.workbuddy/tmp/smoke/eval_set.ts` 基于真实档案快照写 24 道接手常见问题（接口/路径/编号/变更/架构决策/业务链路/术语/数据表/运维/源码文件），跑 `hybridSearch` 输出 Hit@1 / Hit@5 / MRR。离线基线（结构化 + 关键词两路，无 Embedding）：**Hit@1 21/24 = 87.5%，Hit@5 23/24 = 95.8%，MRR 0.906**（唯一未命中「涉河工程上报记录新增接口」由语义通道命中 Top1）。
- **备用模型**：新增 `通义千问 DashScope / qwen-max`（id=8，enabled，非默认），连接测试通过；主模型 `qwen-plus` 仍为默认（`qwen-turbo` 在该账号下 429 限流，改用 `qwen-max`）。
- **关键写操作强制落库并回读**（`sync.ts`）：`trace-user-projects` / `trace-user-archives` / `trace-rag-config` 写入后不再等 350ms 防抖，立即推送；推送成功后回读服务端比对 payload，不一致以本地最新值重推一次，仍失败则排队重试并在 `flushNow` 结果里返回 `verifyFailed`。
- **导读进度按项目隔离**（`stores/ui.ts`）：`guideDone` 改为「项目编码 → 步骤 → 是否已读」，重置只影响当前项目；旧版扁平记录自动丢弃避免串项目。

### 验证
- 前端 `npm run build` 通过；后端 `mvn -q -DskipTests compile` 通过；重建 `trace-backend` 与 `trace-frontend` 镜像并部署（Flyway 成功应用 V7；8088 返回新产物 `index-BxsLaHKU.js`）。
- 新增 `smoke22.ts`（40 项，全过）：结构化线索抽取、结构化精确命中、三路混合检索与项目隔离、源码按文件切块与 chunkIndex 唯一、巡检新规则与分类、一键补齐写入与重复执行不覆盖、权限默认值与角色规范化、关键同步键、导读按项目打卡。
- 后端接口验证 14 项全过：权限矩阵 16 项默认值正确、管理员可改且立即生效、普通用户读管理矩阵/保存被拒绝、未知工具名被拒绝、`GET /user-data/{key}` 单键回读；补齐后的项目/档案批量写入服务端并逐键回读一致；备用模型 `qwen-max` 连接测试通过。全程未操作浏览器。

## 第二十三轮新增：GitHub 重新同步入口 + 后端定时轮询
- 解决「GitHub 有新提交不会自动进系统」：原先导入只是一次性动作（前端 `importFromGitHub`），后端无 GitHub 代码、无 webhook、无轮询；本轮新增完整的增量同步链路，手动与定时共用同一套后端逻辑。
- **重新同步入口**：项目列表里 GitHub 导入项目多一个刷新按钮，打开「GitHub 重新同步」弹框（`components/features/GithubSyncDialog.tsx`）：填写 `owner/repo`、分支、可选 Token（加密存库，只回显掩码）与轮询开关，点「立即重新同步」即可。管理员可保存/删除配置，普通用户可查看状态并触发同步；弹框展示本次新增提交与最近 10 次同步历史（区分手动/定时）。
- **后端增量链路**（V8 迁移 `github_sync_config` + `github_sync_log`）：按提交 SHA 去重，遇到已入库的 SHA 立即停止翻页；每次最多翻 5 页 / 20 条新提交 / 10 条提交详情（可通过环境变量调整）。新提交转成前端 `ChangeRecord` 结构（编号 `CHG-<短SHA>`、变更类型按提交信息分类、有无 diff 与改动文件清单），追加到 `trace-user-archives` 并更新时间戳。Token 用已有 `SecretCipher`（AES-256-GCM）加密，支持服务端全局 `GITHUB_TOKEN` 兜底。
- **定时轮询**：`@EnableScheduling` + `GithubPollTask`，默认启动后 60 秒首轮、此后每 10 分钟检查所有已启用配置；单项目失败只记录失败状态与日志，不影响其他项目。可通过 `GITHUB_POLL_DELAY_MS` / `GITHUB_POLL_INITIAL_DELAY_MS` / `GITHUB_API_BASE`（测试时指向 mock）调整；Docker Compose 已透传这些环境变量。
- **各端口自动看到新档案**：新增轻量接口 `GET /api/v1/user-data/meta`（只返回 key + updatedAt）；前端 `AppShell` 每 60 秒及窗口重新获得焦点时调用 `pollServerUpdates()`，仅拉取 updatedAt 变新的键，本地有未落库写入时跳过以免覆盖用户修改。拉到新变更后广播 `trace-github-synced`，刷新列表/侧栏计数，并只对变更条数增加的项目增量重建向量索引。手动同步后立即强制拉回档案并重建对应项目向量。
- 关键接口：`GET/PUT/DELETE /api/v1/github/configs[/{projectCode}]`、`GET /api/v1/github/logs?projectCode=&limit=`、`POST /api/v1/github/sync/{projectCode}`、`POST /api/v1/github/sync-all`（管理员）。
- 验证：前端 `npm run build`、后端 `mvn -q -DskipTests compile` 通过；Docker 重建部署，Flyway 应用 V8，前端产物 `index-DNw0S4fa.js`。用本地 GitHub mock 做的端到端 14 项全过：配置保存与掩码、首次拉 2 条提交、diff 与分类、重复同步 0 新增、meta 接口、定时轮询自动追加第 3 条、日志区分手动/定时、配置回读。回归 `smoke22` 40/40、`smoke21` 18/18、`verify_backend22` 14/14。测试数据已清理，未操作浏览器。

## 第二十四轮新增：图片提问走视觉模型、推理默认隐藏、取消工具 12 轮硬上限
- **图片提问修复**：实测发现默认 `qwen-plus` 是纯文本模型，会忽略 `image_url` 并回「请提供图片」。已新增 `qwen3-vl-plus` 视觉模型配置（当前库 id=9，非默认、启用、复用 DashScope Key），并在助手里按附件自动切换到视觉模型；没有可用视觉模型时明确提示去「系统维护 → 智能体设置」配置，不再假装分析。实测视觉模型能识别 32×32 红色图片并回答「红色」（返回体 `image_tokens: 66`）。
- V9 迁移 `V9__vision_model.sql`：全新部署时若已有 DashScope 默认模型，自动复制 Base URL 与**密文 Key**补一条 `qwen3-vl-plus` 配置；已存在则不重复插入。无需明文 Key 落库。
- **推理过程默认隐藏**：`splitAssistantText` 从「只拆开头一段」改为「剔除正文中所有推理行」（覆盖「我需要 / 让我 / 搜索 / 从项目概览 / 我看到 / 还没有找到」等多轮工具调用常见过程句），标题/列表/表格不误判。界面改为小按钮「查看推理过程（默认隐藏）」，点开才显示，正文不再混入思考过程。
- **取消 12 轮硬上限**：`runAgent` 的 function-calling 循环改为 `while (true)`，不再有 `maxRounds = 12` 与「轮次太多」提示；只在模型停止调用工具、连续 3 轮工具名与参数完全相同（判定死循环）、或总时长超过 10 分钟时结束。展开工具调用只显示实际步数，去掉「上限 12 轮」字样。
- 界面文案收敛（面向用户、不面向开发者）：推理开关只写「查看推理过程」，输入框去掉「（可附带图片）」，并补上「首先，我将使用…」这类推理句的剔除。
- 验证：`npm run build`、`mvn -q -DskipTests compile` 通过；`smoke24` 14/14（用源码真实正则验证多轮推理剔除与正文保留、硬上限移除、视觉模型识别、V9 幂等、无开发者式括号说明），`smoke22` 40/40、`smoke21` 18/18。Docker 引擎恢复后已重建前后端镜像并重启容器，Flyway 应用 V9（当前版本 v9），8088 返回新产物 `index-BlDVgzKc.js`，视觉模型 `qwen3-vl-plus` 唯一且启用。未操作浏览器。

## 第二十五轮新增：源码线索页从「代码位置清单」改为可核对的依据页
- 用户反馈原页面只有「文件:行号 + 一行命中」，看不出价值。改造为三段式：顶部「先看结论」给出源码线索/技术主题/涉及文件/覆盖模块四项统计，并列出涉及模块与相关接口（点击直达接口档案）；中间按主题分组的命中清单；底部「识别数据表」。
- 每条命中标注所属模块，可展开上下文：新导入写入命中前后各 3 行源码（`CodeEvidence.context`），旧档案则展示同文件相邻命中作为上下文；提供「复制路径」「复制位置」。
- 从助手回答的 `[源码文件路径:line]` 跳来时，命中项置顶并自动展开，标注「回答依据」，顶部提示语改为「本次回答引用的依据」，按钮改成「查看全部」。
- 验证：`npm run build` 通过，`smoke25` 10/10（摘要、模块关联、复制、上下文、引用置顶、文案规则）、`smoke24` 14/14、`smoke22` 40/40；重建前端容器，8088 返回新产物 `index-_4hMHqJl.js`，源码页路由 200。未操作浏览器。

## 第二十六轮新增：跨页点接口只弹框、不跳页面
- 新增全局 `InterfaceQuickView` 与 `openInterfaceDialog` 事件（`lib/interfaceDialog.ts`），挂在 AppShell；接口档案页自身的 `?open=` 定位行为不变。
- 架构页、业务链路、变更详情、源码线索、8步导读、档案巡检、助手回答里的接口链接，现在统一就地弹框显示接口详情，不再把当前页面切到接口档案页；弹框里的页签切换不写当前页 URL（`InterfaceDetail.syncTabToUrl=false`）。
- 架构图「后端接口」按模块分组的卡片原本会跳到接口档案页，改为就地弹框列出该模块的接口，点其中一条再弹接口详情；当前页面始终不变。
- 接口详情弹框支持返回上一层：从模块接口列表点进去时，详情里显示「返回 XX 模块 模块」，点它或关闭详情都会回到模块列表，而不是直接退回架构图；其他入口关闭即结束。
- 验证：`smoke26` 11/11（含全仓扫描确认除接口档案页外没有直接 navigate 到 `interfaces?open=` 或 `interfaces?module=`）、`smoke25` 10/10、`smoke24` 14/14；前端构建通过，重建容器后 8088 返回 `index-Bm7YtoXt.js`。未操作浏览器。

## 第二十七轮新增：架构页收敛、数据表编辑归位、模块导航与助手三段式回答
- **架构页只读化**：架构图第一层的页面 chip 点击弹框列出该页面 API 调用，API 再弹接口详情并逐级返回；删除架构页下方重复的「前端页面」区块（20 页 × 94 条接口无阅读价值）及目录项；`?open=PAGE-` 跳转也改为直接弹页面详情。
- **字段档案单一编辑入口**：删除「字段明细」原始文本框，字段表改为管理员行内编辑（字段/类型/描述/主键、增删行），普通用户只读；同一数据不再两处录入。
- **数据表动作归位**：新增 `DataTableManager` 全局弹框承载数据表编辑与数据库同步；架构页只保留只读表格，「新增数据表」「从数据库同步」移到源码线索/数据表页，管理员可见。两处表格点击都就地弹框，保存后广播刷新。
- **模块地图改为模块导航**：加搜索与接口数/名称排序；卡片显示接口数、关联表数、负责人（空则隐藏）和 3 个高频接口；点卡片弹模块接口清单，弹框内可搜索。
- **助手回答三段式**：提示词固定「结论 / 依据 / 下一步」，首句直接回答、依据最多 5 条、下一步最多 1 个动作；通俗语言、列表上限 5 条；推荐追问从 3 条降到 2 条。
- 验证：`npm run build`、`smoke27` 10/10、`smoke26` 11/11、`smoke25` 10/10、`smoke24` 14/14；重建前端容器，8088 返回 `index-CCbLww6W.js`。未操作浏览器。

## 第二十八轮补充：五处交互修正
- 前端页面 API 弹框每条补上接口描述（优先接口档案的 summary，其次名称/调用处说明）。
- 字段档案弹框把「保存到数据库」改成「保存字段档案」，并明确说明只更新系统内的字段档案、不改业务数据库表结构；旁置「从数据库同步」用于按真实表刷新。
- 右侧本页目录点击后立即锁定高亮，滚动结束再交回滚动监听，避免点「源码线索」仍高亮「数据表」。
- 架构页删除重复的「数据表」区块与目录项；新增/同步按钮仍在源码线索页的「识别数据表」区块。
- 从智能助手打开的详情弹框改为非模态、左移到内容区并让出右侧聊天面板；遮罩不盖聊天区，用户可继续操作聊天，点弹框关闭按钮即关闭。
- 验证：`smoke28` 7/7、`smoke27` 10/10、`smoke26` 11/11、`smoke25` 10/10、`smoke24` 14/14；重建前端容器，8088 返回 `index-COpIgjtb.js`。未操作浏览器。

## 第二十九轮：助手侧栏、提示文案与模型下拉

- 打开知识助手不再自动收起左侧导航，侧栏保持原状。
- 模型下拉去掉「仅显示已启用」提示，触发器改为带边框与底色的可见按钮，模型列表显示名称 + 模型标识两行，点击空白可关闭。
- 清理全项目面向用户的机制类括号说明：助手宽度/新对话/打开页面提示、顶栏问助手标题、测试连接标题、架构页空态、接口字段字典空态。
- 助手打开的弹框显式非模态（`modal={!assistantSafe}`），右侧聊天面板可继续操作。
- 验证：`smoke29` 6/6、`smoke28` 7/7、`smoke27` 10/10、`smoke26` 11/11、`smoke24` 14/14；前端构建通过，重建容器后 8088 返回 `index-UYJG0Ksg.js`。未操作浏览器。

## 第三十轮：GitHub 定时轮询提速与助手弹框

- GitHub 提交列表接口增加 `Cache-Control: no-cache` 与 ETag 条件请求（304 复用缓存），并输出最新提交 SHA 诊断日志。
- 定时轮询间隔默认调整为 2 分钟（`GITHUB_POLL_DELAY_MS` 默认 120000），每次轮询输出检查项目数与新增提交数。
- 助手打开的接口/变更/运维/架构弹框统一非模态，遮罩不覆盖聊天区。

## 第三十一轮：项目权限、数据库环境与助手体验

- **项目权限**：新增 `members`（可访问用户名）与 `createdBy`（创建人）。管理员始终可见，普通用户仅能看到自己创建或被授权的项目；项目列表、侧栏、助手检索与项目路由统一按权限过滤，无权限访问显示「没有访问权限」。管理员在「编辑项目信息」中勾选可访问用户。
- **数据库环境**：导入项目时解析 `application-*.yml` 的多个 profile 与 dynamic-datasource 命名数据源，生成环境列表；导入预览可切换环境并重新读取真实表；源码线索页「从数据库同步」弹框直接按已存环境同步，不再手填连接串。
- **助手体验**：助手面板宽度每次登录/刷新/切换账号都恢复默认 420px，不再记住上次拖动结果；解析模型 `reasoning_content` 并保留到回答结束，可在「查看推理过程」展开；项目介绍类问题要求先读取项目概览并用通俗语言介绍，再打开对应页面；从助手打开的接口弹框点击聊天区不会误关闭，聊天可正常滚动操作。
- **返回不闪**：架构页模块/前端页面弹框打开接口详情时保留底层弹框，点返回直接关闭上层弹框，不再重建导致闪烁。
- **文案清理**：清理各页面面向开发者的机制说明（导入时自动如何、回退策略、已隐藏旧链路、JSON 字段填写说明等）；核心链路卡片自适应高度并隐藏旧版自动生成说明，修复文字溢出白框。
- 验证：`npm run build`、`tsc --noEmit`、`smoke31` 13/13、`smoke30` 8/8、`smoke29` 6/6；重建前后端容器，8088 与 18088 正常。

## 第三十二轮：链路弹框、权限边界与项目隔离

- **业务链路**：点击环节卡片改为弹出环节详情弹框（环节序号、名称、说明、接口档案/变更记录入口），不再在链路卡片下方展开。
- **变更详情权限与布局**：普通用户不再显示「编辑追溯信息」「粘贴 diff」等编辑入口；编辑按钮移到弹框头部右上角，去掉页签下方单独占一行的按钮区。
- **档案巡检仅管理员**：普通用户侧栏隐藏「档案巡检」入口，直接访问路由显示无权限提示；助手的巡检快捷入口与推荐追问也不再向普通用户提供。
- **助手项目隔离**：清除系统提示词与工具描述中遗留的其它项目接口示例（如 `/engineerScheduleRecord/list`、`API-CHAT-001`），并明确要求举例只能引用当前项目真实存在的接口编号与路径。
- 验证：`tsc --noEmit`、`npm run build`、`smoke32` 8/8、`smoke31` 13/13；重建前端容器，8088 返回 200。

## 第三十三轮：助手精简、环节切换与弹框返回上一层

- **助手回答精简**：提示词收紧为「结论1~2句 + 依据最多3条（每条≤30字）+ 下一步最多1句」，全篇尽量150字内，禁止额外小节、长篇背景、寒暄与重复；列表默认最多3条，推荐追问每条不超过20字。
- **业务链路环节弹框**：弹框头部增加「上一环节 / 下一环节」切换，不用关闭弹框即可浏览同一链路全部环节。
- **弹框返回上一层（全局）**：
  - 链路环节弹框打开接口档案/变更记录时不再关闭自身，关闭上层弹框直接回到环节详情；变更记录改为全局弹框叠加，不再跳页。
  - 接口详情里的「关联变更」改为弹框叠加，关闭后回到接口详情。
  - 全局接口/变更弹框不再继承页面 `location.state` 的返回状态（避免误触发 `navigate(-1)` 把整页退走）。
  - 弹框层级按打开顺序递增（后打开永远盖住先打开），全局详情弹框重复打开时自动置顶。
- 验证：`tsc --noEmit`、`npm run build`、`smoke33` 9/9、`smoke32` 8/8、`smoke31` 13/13；重建前端容器，8088 返回 200。

## 第三十四轮：助手界面用可读名称代替编号

- **推荐追问**：按当前项目档案把变更编号/接口编号/决策编号解析成变更摘要、接口名称、决策标题，例如「智能体后端托管与 SSE 流式代理」改了什么？；模型生成的追问也做同样替换，不再出现 CHG-xxx / API-xxx 这类纯编号问题。
- **首屏快捷问题**：变更问题改用变更摘要，接口问题只用接口名称。
- **链接标签**：助手的落地页链接改为「查看变更：变更摘要」「查看接口：接口名称」「变更记录：变更摘要」等可读文案；打开页面时的定位参数也解析成名称。
- **提示词**：要求回答中优先用中文名称或摘要称呼接口/变更/手册，编号放括号里补充或省略，不要用编号当主语；推荐追问禁止出现纯编号。
- 验证：`tsc --noEmit`、`npm run build`、`smoke34` 6/6、`smoke33` 9/9、`smoke32` 8/8；重建前端容器，8088 返回 200。

## 第三十五轮：首屏推荐问题精确化

- 去掉「它影响了哪些接口？」「这条变更为什么改？」「打开运维手册」这类无主语泛问，推荐问题全部基于当前项目真实档案生成：变更摘要、接口名称、业务链路名、模块名、运维手册标题、术语、架构决策标题、源码主题、数据表名。
- 按当前页面优先排序：变更记录页先给最近变更相关的问题，接口档案页先给具体接口问题，系统架构页先给模块与架构决策问题，运维手册页先给具体手册问题，源码线索页先给主题问题。
- 问题池补充多类档案，保证「换一批」每次都有新问题；修正换一批步长为整批 4 条，不再出现上一批 3 条重复。
- 验证：`tsc --noEmit`、`npm run build`、`smoke35` 5/5、`smoke34` 6/6、`smoke33` 9/9；重建前端容器，8088 返回 200。

## 第三十六轮：助手弹框背景模糊与比例调整

- 助手打开的弹框恢复背景模糊：遮罩只覆盖左侧内容区并加 4px 背景模糊，右侧聊天面板保持清晰、可点击可滚动。
- 弹框宽度按左侧内容区宽度的 72% 自适应、宽屏封顶 760px，并保留各弹框自身的最大宽度（如模块弹框 512px），不再把弹框撑满整个左侧区域。
- 验证：`tsc --noEmit`、`npm run build`、`smoke36` 3/3、`smoke35` 5/5、`smoke33` 9/9；重建前端容器，8088 返回 200。

## 第三十七轮：页面跳转时自动关闭残留弹框

- 点击助手「参考出处」等页面跳转时，全局接口/变更弹框自动关闭，不再残留在新页面上。
- 全局变更弹框内的页签改用本地状态，不再改写当前页面 URL，避免误触发页面变化或关闭弹框。
- 验证：`tsc --noEmit`、`npm run build`、`smoke37` 3/3、`smoke36` 3/3、`smoke33` 9/9；重建前端容器，8088 返回 200。

## 第三十八轮：助手弹框模态行为与再次点击关闭

- 助手打开的弹框恢复模态行为：遮罩覆盖左侧内容区并拦截点击（左侧页面不可操作），点击遮罩关闭弹框；右侧聊天面板保持可点击可滚动，点击聊天不会误关闭弹框。
- 再次点击助手里同一个接口/变更链接时，关闭当前弹框（切换开关）。
- 验证：`tsc --noEmit`、`npm run build`、`smoke38` 4/4、`smoke37` 3/3、`smoke36` 3/3；重建前端容器，8088 返回 200。

## 第三十九轮：GitHub 轮询限流感知与退避

- 问题：匿名访问 GitHub API 每小时仅 60 次配额，2 个项目每 2 分钟轮询叠加新提交 diff 请求后容易耗尽，连续返回 403，界面显示「上次失败」并每 2 分钟写一条失败日志。
- **限流感知**：`GithubClient` 解析 `X-RateLimit-Remaining` / `X-RateLimit-Reset` / `Retry-After`，新增 `GithubRateLimitException` 携带配额恢复时间；进入限流窗口后所有请求直接短路，不再反复打 GitHub。
- **状态区分**：限流时同步状态记为 `LIMITED`，弹框显示琥珀色「限流等待中」与「GitHub 接口限流，预计 HH:mm 自动恢复（匿名访问每小时 60 次，配置 Token 可提升至 5000 次）」；同一限流窗口内只写一次状态与日志，窗口结束自动恢复轮询。真正的网络/权限失败仍记为 `FAILURE`。
- **配额保护**：单轮拉取 diff 默认上限由 10 降为 3（`GITHUB_MAX_DIFF_PER_SYNC`），并按剩余配额动态收缩，预留 4 次配额给后续轮询的提交列表请求；手动同步遇限流同样标记 `LIMITED` 并保留错误提示。
- 验证：`mvn compile`、`tsc --noEmit`、`npm run build`、`smoke39` 13/13；重建前后端容器，8088 返回 200、后端启动正常（401 未登录为预期）。

## 已清理的旧文件

当前架构为"项目列表 + 左侧页面树侧栏 + 9 个独立主题页（另加源码线索页）+ 右侧本页目录 + 右侧固定助手面板"。历次重构中删除的旧文件：
- 第一版"侧栏 + 7子页"：`pages/Dashboard.tsx`、`ProjectHome.tsx`、`ProjectSearch.tsx`、`BusinessMap.tsx`、`Onboarding.tsx`、`Changes.tsx`、`Interfaces.tsx`、`Ops.tsx`、`Projects.tsx`、`components/layout/Sidebar.tsx`、`Header.tsx`、`components/features/ProjectDetail.tsx`、`components/common/GlobalSearch.tsx`
- 第二版"单页工作区 + 5页签"：`pages/ProjectWorkspace.tsx`、`components/workspace/{OverviewTab,SearchTab,InterfacesTab,ChangesTab,OpsTab}.tsx`
- 第三版"侧栏 + 5页（导读8区块合并长页）"：`pages/ProjectOverview.tsx` 的旧长页版本已被重写为概览页
- 第四版"13 页"精简：`pages/ProjectAdr.tsx`、`pages/ProjectDeps.tsx`、`pages/ProjectSelfcheck.tsx`、`pages/ProjectSearch.tsx`（内容分别并入系统架构 / 本地启动 / 8步导读，搜索改为助手问答）；无用组件 `components/common/StateViews.tsx`、`components/common/Highlight.tsx`、`components/ui/skeleton.tsx`



