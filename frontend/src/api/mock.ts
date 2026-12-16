/**
 * 示例数据源：水利知识库智能问答系统（water-kb-rag）真实项目
 * 数据来源：C:/Users/JOYLIN/WorkBuddy/2026-11-19-10-15-49/water-kb-rag
 *  - 技术栈/架构：项目README.md
 *  - 接口：src/main/java 下各 Controller 真实接口
 *  - 变更记录：git log 真实提交（hash/日期/message均取自仓库）
 *  - 运维手册：README.md 快速启动/测试/可观测性章节
 * 注意：本项目仅作为追溯系统展示的真实样例，追溯系统不修改该源项目。
 */
import type {
  ChangeRecord,
  InterfaceArchive,
  ProjectArchive,
  OpsRunbook,
  DashboardStats,
  FieldDictItem,
  BusinessFlow,
  GuideStep,
  SelfCheckItem,
  DataTableArchive,
} from '@/types';
import { scannedInterfaces, scannedChanges, scannedFrontendPages, curatedCommitDiffs } from '@/api/rag-archive.generated';

export const projectArchives: ProjectArchive[] = [
  {
    id: 1,
    projectCode: 'water-kb-rag',
    projectName: '水利知识库智能问答系统',
    techStack: ['Spring Boot 3.4.5', 'Java 17', 'Spring AI 1.0.x', 'Elasticsearch 8.13', 'PostgreSQL 16', 'Redis 7', 'React 18', 'Ant Design', 'Vite'],
    /** 前端页面档案：扫描 frontend-react/src/App.tsx 的 React Router 路由 + API 封装生成 */
    frontendPages: scannedFrontendPages,
    moduleCount: 16,
    owner: 'AI应用组',
    status: '使用中',
    description: '面向水利规程、调度文档的检索增强生成（RAG）问答系统。含36种格式文档解析、BM25+kNN+RRF混合检索、行级权限与多租户隔离、pi-mono会话树、OIDC/JWT认证与全量审计。',
    createdAt: '2026-03-01T09:00:00',
    architecture: '离线索引链路：36种格式文档→Tika/POI/UTF-8分路抽取→600字切片100字重叠→Embedding→ES索引(文本+1024维向量+权限字段)。在线问答链路：JWT身份→权限+租户强制过滤→问题向量化→ES混合检索(BM25+kNN+RRF)→Prompt拼装→大模型流式生成(SSE)。全量请求写PostgreSQL审计，工具越权拒绝也落审计；模型超时/异常时熔断降级返回检索原文。',
    chains: [
      {
        id: 'CHAIN-INDEX',
        name: '离线索引链路',
        desc: '一份文档从上传到可被检索：解析 → 切片 → 向量化 → 写索引。',
        steps: [
          '36种格式文档接入（整文件夹可递归上传）',
          'Tika / POI / UTF-8 分路抽取（xls/xlsx 保留表头语义）',
          '切片：600字一片、100字重叠，空行切段+句子兜底',
          'Embedding：text-embedding-v3 生成 1024 维向量',
          '写入 ES 索引：文本 + 向量 + 租户/owner 权限字段一并落库',
        ],
      },
      {
        id: 'CHAIN-ONLINE',
        name: '在线问答链路',
        desc: '一次提问从鉴权到流式回答：先过滤权限，再混合检索，最后生成。',
        steps: [
          'JWT 身份校验（access 30分钟 / refresh 7天）',
          '按租户与行级权限强制过滤可检索文档',
          '问题向量化（text-embedding-v3）',
          'ES 混合检索：BM25 + kNN，应用层 RRF 融合排序',
          'Prompt 拼装（只取会话树祖先链，兄弟分支不串）',
          '大模型流式生成（SSE：sources → message → done）',
          '全量请求写 PostgreSQL 审计（越权拒绝也落审计）',
          '模型超时/异常时熔断降级，返回检索原文并计入 chat.degraded',
        ],
      },
    ],
    modules: [
      { name: '问答模块', desc: 'RAG流式问答、来源溯源、会话树fork/rewind、上下文压缩', owner: 'AI应用组' },
      { name: '文档模块', desc: '36种格式上传解析、切片、ES索引写入', owner: 'AI应用组' },
      { name: '检索模块', desc: 'BM25/kNN/RRF三种模式并排对比调参', owner: 'AI应用组' },
      { name: '认证模块', desc: 'JWT双令牌、PBKDF2加盐、登录限流、RBAC权限码', owner: 'AI应用组' },
      { name: '模型模块', desc: 'CHAT/EMBEDDING模型可插拔配置、Key脱敏、连通性测试', owner: 'AI应用组' },
      { name: '管理模块', desc: '用户/角色/权限/审计/组织迁移/数据源管理', owner: 'AI应用组' },
      { name: '用量模块', desc: '百炼官方用量统计、模型调用记录', owner: 'AI应用组' },
      { name: '可观测', desc: 'actuator健康检查、Prometheus指标、6条告警规则、Grafana看板', owner: 'AI应用组' },
    ],
    setupSteps: [
      '前置：JDK 17、Maven 3.8+、Node.js 20+、Docker Desktop、本机Redis(6379)',
      '打包应用：mvn -DskipTests package（前端产物自动输出到src/main/resources/static）',
      '设置API Key：从启动compose的shell环境变量设置AI_API_KEY，不落文件、不进Git',
      '启动容器：docker compose up -d --build app（ES+PG+app，Redis默认用宿主机实例）',
      '访问 http://localhost:18080 ，首次跳转登录页，演示账号admin/Admin@123456',
      '开发模式：docker compose up -d postgres 只起数据库，然后 mvn spring-boot:run',
    ],
    glossary: [
      { term: 'RAG', meaning: '检索增强生成：先从知识库检索相关文档，再让大模型基于检索结果作答，减少幻觉' },
      { term: 'BM25', meaning: '基于词频的关键词检索算法，ES默认相关性打分' },
      { term: 'kNN', meaning: '基于向量相似度的近邻检索，这里用1024维embedding' },
      { term: 'RRF', meaning: 'Reciprocal Rank Fusion，应用层融合BM25与kNN结果的排序算法（兼容ES 8.13）' },
      { term: 'Embedding', meaning: '把文本转成固定维度向量的模型调用，本项目用 text-embedding-v3 生成1024维向量' },
      { term: 'HNSW', meaning: 'ES dense_vector 使用的近似最近邻图索引，kNN 检索靠它加速' },
      { term: 'SSE', meaning: 'Server-Sent Events，服务端单向流式推送；问答接口按 sources → message → done 顺序推送事件' },
      { term: '会话树', meaning: 'pi-mono风格的消息树，支持fork分支与rewind回退，节点存Redis' },
      { term: '行级权限', meaning: '按租户与用户组过滤文档，鉴权字段随文档写入ES索引' },
      { term: 'JWT双令牌', meaning: 'access令牌30分钟用于业务接口，refresh令牌7天仅用于刷新，禁止访问业务API' },
      { term: 'RBAC权限码', meaning: '按权限码（如doc:write、model:write、admin:access）做接口级授权，服务端拦截校验' },
      { term: '熔断降级', meaning: '模型超时或异常时不再等待，直接返回检索到的原文，并计入 chat.degraded 指标' },
      { term: 'Flyway', meaning: '数据库版本化迁移工具，启动时自动校验并执行 db/migration 下的脚本，禁止手工改表' },
    ],
    dependencies: [
      'DashScope通义千问：qwen-plus对话 + text-embedding-v3向量（一个Key同时提供chat与embedding）',
      'Elasticsearch 8.13：混合检索与向量存储（完全替代pgvector）',
      'PostgreSQL 16：账号/审计/模型配置/会话/权限/用量/组织迁移任务',
      'Redis 7：会话消息树（节点Hash + head指针 + 命名分支）',
      'Apache Tika 3.2 + POI 5.4：多格式文档解析',
      '百炼用量统计（可选）：设置BAILIAN_WORKSPACE_ID后显示官方用量',
    ],
    accessEntry: '演示账号admin/Admin@123456(管理员)、analyst/Analyst@123456(分析员)；生产环境须替换演示密码、JWT密钥用JWT_SECRET注入、开启HTTPS。权限码由服务端拦截校验，前端按权限码过滤入口。',
    adrs: [
      {
        code: 'ADR-0001',
        title: '为什么不用DeepSeek做默认模型',
        decision: '默认用DashScope通义千问（qwen-plus + text-embedding-v3）',
        reason: 'DeepSeek API不提供embedding接口，RAG必须有向量模型；DashScope一个Key同时提供chat与embedding且有免费额度。要换DeepSeek做对话模型可改AI_BASE_URL与AI_CHAT_MODEL，embedding保留DashScope。',
      },
      {
        code: 'ADR-0002',
        title: '为什么用ES完全替代pgvector',
        decision: '用Elasticsearch 8.13承载文本+1024维向量+权限字段',
        reason: 'ES原生支持BM25与dense_vector HNSW，混合检索在同一引擎内完成，应用层做RRF融合即可，避免维护两套存储。',
      },
      {
        code: 'ADR-0003',
        title: '为什么输入区改用TipTap',
        decision: '弃用自写contenteditable，改用TipTap(ProseMirror)编辑器内核',
        reason: '图片chip场景下自写DOM操作导致光标跳转/退格删除/Ctrl+Z撤销问题频发；TipTap把图片chip做成文档树的inline atom node，这些交互原生正确。符合"多用成熟组件、不造轮子"的规范。',
      },
      {
        code: 'ADR-0004',
        title: '为什么基础镜像用pgvector/pgvector:pg16',
        decision: '基于pgvector/pgvector:pg16 + apt安装openjdk-17',
        reason: 'Docker Hub受限网络下拉取eclipse-temurin官方镜像超时，Debian官方apt源可直连。网络通畅时可换回eclipse-temurin:17-jre。',
      },
    ],
  },
];

/** 接口档案：取自真实Controller，ID按模块+序号编排 */
const curatedInterfaces: InterfaceArchive[] = [
  {
    id: 1,
    interfaceId: 'API-CHAT-001',
    name: 'RAG流式问答',
    path: '/api/chat/stream',
    method: 'POST',
    module: '问答模块',
    summary: '提问→向量化→ES混合检索→Prompt拼装→大模型流式生成(SSE)，含来源溯源与超时降级（返回检索原文）。',
    detailRules: '1.需JWT认证，Bearer令牌；2.按租户与行级权限强制过滤文档；3.SSE事件依次为sources(JSON数组)/message/done；4.上下文只取会话树祖先链，兄弟分支不串；5.模型超时或API异常时熔断降级返回检索原文并计入chat.degraded指标。',
    calls: ['Embedding模型(text-embedding-v3)', 'ES混合检索(BM25+kNN+RRF)', 'Redis会话树', 'Chat模型(qwen-plus)'],
    calledBy: ['PAGE-INDEX(问答页)'],
    relatedTables: ['chat_session', 'audit_log', 'model_usage'],
    fields: [
      { name: 'question', type: 'string', required: true, description: '用户提问内容' },
      { name: 'sessionId', type: 'string', required: false, description: '会话ID，不传则新建会话树' },
      { name: 'parentId', type: 'string', required: false, description: '父节点ID，用于fork分支问答' },
      { name: 'contextWindow', type: 'int', required: false, description: '上下文窗口大小（token）' },
    ],
    owner: 'AI应用组',
    status: '使用中',
    updatedAt: '2026-12-14T16:00:00',
  },
  {
    id: 2,
    interfaceId: 'API-AUTH-001',
    name: '用户登录',
    path: '/api/auth/login',
    method: 'POST',
    module: '认证模块',
    summary: '用户名密码登录，签发JWT双令牌：access 30分钟 / refresh 7天，密码PBKDF2加盐慢哈希。',
    detailRules: '1.密码不明文驻留内存；2.连续5次错误返回429限流；3.refresh令牌禁止访问业务API，仅用于刷新；4.登录失败写audit_log；5.claims携带sub/groups/tenant。',
    calls: ['app_users表', 'PBKDF2校验', 'audit_log写入'],
    calledBy: ['PAGE-LOGIN'],
    relatedTables: ['app_users', 'audit_log'],
    fields: [
      { name: 'username', type: 'string', required: true, description: '登录用户名' },
      { name: 'password', type: 'string', required: true, description: '明文密码，仅用于本次校验，不驻留内存' },
    ],
    owner: 'AI应用组',
    status: '使用中',
    updatedAt: '2026-12-11T10:00:00',
  },
  {
    id: 3,
    interfaceId: 'API-DOC-001',
    name: '文档上传与解析',
    path: '/api/docs/upload',
    method: 'POST',
    module: '文档模块',
    summary: '支持36种格式文档上传，Tika/POI/UTF-8分路抽取，600字切片100字重叠，写入ES索引（文本+1024维向量+权限字段）。',
    detailRules: '1.需doc:write权限；2.整文件夹递归上传；3.xls/xlsx/csv保留"表头当字段名"语义；4.空行切段+句子兜底；5.按当前租户与owner写入权限字段。',
    calls: ['Apache Tika 3.2', 'POI 5.4', 'Embedding模型', 'ES索引'],
    calledBy: ['PAGE-DOCS(文档管理)'],
    relatedTables: ['audit_log'],
    fields: [
      { name: 'files', type: 'file[]', required: true, description: '待上传文档，支持36种格式，可整文件夹递归上传' },
      { name: 'folderPath', type: 'string', required: false, description: '所属文件夹路径，用于按目录归类' },
      { name: 'tenantId', type: 'string', required: false, description: '租户ID，不传取当前登录人所属租户' },
    ],
    owner: 'AI应用组',
    status: '使用中',
    updatedAt: '2026-12-10T14:00:00',
  },
  {
    id: 4,
    interfaceId: 'API-SEARCH-001',
    name: '检索模式对比',
    path: '/api/search/compare',
    method: 'GET',
    module: '检索模块',
    summary: '并排对比BM25全文、kNN向量、RRF融合三种检索模式的结果，供检索实验页调参。',
    detailRules: '1.需search:read权限；2.三种模式同源query分别执行；3.RRF为应用层融合(兼容ES 8.13)；4.结果按权限与租户过滤后返回。',
    calls: ['ES(BM25)', 'ES(kNN HNSW)', 'RRF融合器'],
    calledBy: ['PAGE-SEARCH(检索对比)'],
    relatedTables: ['audit_log'],
    fields: [
      { name: 'query', type: 'string', required: true, description: '待检索的问题文本' },
      { name: 'topK', type: 'int', required: false, description: '每种模式返回的条数，默认10' },
      { name: 'modes', type: 'string[]', required: false, description: '参与对比的检索模式：bm25 / knn / rrf' },
    ],
    owner: 'AI应用组',
    status: '使用中',
    updatedAt: '2026-12-09T11:00:00',
  },
  {
    id: 5,
    interfaceId: 'API-MODEL-001',
    name: '模型连通性测试',
    path: '/api/models/{id}/test',
    method: 'POST',
    module: '模型模块',
    summary: '测试已配置CHAT/EMBEDDING模型的API连通性，API Key脱敏展示，切换即时生效。',
    detailRules: '1.需model:write权限（admin专属，analyst调返回403）；2.API Key脱敏；3.兼容公有云API与内网私有化模型(OpenAI兼容协议)；4.测试结果不落库密钥。',
    calls: ['model_config表', '外部模型API'],
    calledBy: ['PAGE-MODELS(模型配置)'],
    relatedTables: ['model_config', 'audit_log'],
    fields: [
      { name: 'id', type: 'long(path)', required: true, description: '模型配置ID' },
      { name: 'apiKey', type: 'string', required: false, description: 'API Key，仅用于本次连通性测试，不落库、不回显明文' },
    ],
    owner: 'AI应用组',
    status: '使用中',
    updatedAt: '2026-12-11T10:00:00',
  },
  {
    id: 6,
    interfaceId: 'API-ADMIN-001',
    name: '组织迁移任务重放',
    path: '/api/admin/orgs/migrations/replay',
    method: 'POST',
    module: '管理模块',
    summary: 'ES迁移失败时重放任务，不因ES抖动回滚已提交的数据库改动，保障跨存储一致性。',
    detailRules: '1.需admin超管权限；2.数据库走事务、ES迁移落org_migration_task任务表；3.失败可多次重放；4.每次操作写审计日志。',
    calls: ['org_migration_task表', 'ES索引迁移'],
    calledBy: ['PAGE-ADMIN(管理后台)'],
    relatedTables: ['org_migration_task', 'audit_log'],
    fields: [
      { name: 'taskId', type: 'long', required: false, description: '指定重放的任务ID，不传则重放全部失败任务' },
      { name: 'orgId', type: 'long', required: false, description: '按组织ID过滤要重放的迁移任务' },
    ],
    owner: 'AI应用组',
    status: '使用中',
    updatedAt: '2026-12-08T15:00:00',
  },
];

/**
 * 接口档案 = 人工精选 6 个（字段字典/关联关系完整）+ 自动解析的全部其余接口。
 * 自动解析数据来自 scripts/generate_rag_archive.py（water-kb-rag 16 个 Controller 的真实映射注解）。
 */
export const interfaceArchives: InterfaceArchive[] = [...curatedInterfaces, ...scannedInterfaces];

/** 变更记录：取自真实git log，hash/日期/标题均为仓库真实数据 */
const curatedChanges: ChangeRecord[] = [
  {
    id: 1,
    changeNo: 'CHG-20261215-001',
    summary: '权限语义与菜单权限全链路修复 + 前端企业级规范改造',
    changeType: '修复',
    reason: 'admin组超管判定与后台入口权限混淆，接口读写未按细粒度授权；前端权限视图、路由守卫存在越权展示。后端改为admin组唯一超管判定，admin:access降级为后台入口权限，新增org:write/role:write/perm:write；前端抽公共DataTable/PageHeader、设计令牌独立、补aria-label与单测。',
    source: '代码评审 + 权限治理需求',
    requester: '廖工（项目负责人）',
    author: 'JOYLIN7777',
    reviewer: '廖工',
    commitHash: '9cb8b8f',
    branch: 'main',
    affectedApis: ['API-ADMIN-001', 'API-MODEL-001'],
    affectedPages: ['PAGE-ADMIN', 'PAGE-PERMS', 'PAGE-ROLES'],
    breaking: false,
    notes: '权限节点/角色/权限服务需校验成环；补了/admin-profile.html回退。前端改动涉及App.tsx/AdminEntry/Shell等，IndexPage已拆分组件化。',
    status: '已发布',
    version: 'main',
    createdAt: '2026-12-15T16:00:00',
    publishedAt: '2026-12-15T17:00:00',
  },
  {
    id: 2,
    changeNo: 'CHG-20261214-002',
    summary: '上下文压缩改为占用率触发 + 会话级增量缓存 + UI内联回答卡片',
    changeType: '重构',
    reason: '上一版用"历史字符超预算"触发压缩，与圆环口径不一致导致圆环没满也每轮压缩；缓存key带节点锚点，历史一增长就失效、每轮重压。改为按真实占用率(promptTokens/窗口>=0.8)触发，摘要缓存改会话级增量，新消息只压增量复用旧摘要。',
    source: '线上问题：每轮对话都触发压缩',
    requester: '廖工',
    author: 'JOYLIN7777',
    reviewer: '廖工',
    commitHash: '80a1fcc',
    branch: 'main',
    affectedApis: ['API-CHAT-001'],
    affectedPages: ['PAGE-INDEX(问答页)', 'PAGE-SESSION(会话侧栏)'],
    breaking: false,
    notes: '历史预算0.2→0.6(可配)；压缩提示从独立浮条改为内联在回答卡片内，收首个回答token即清空(Claude Code/Cursor做法)。后端139项测试全过，前端tsc/lint/build通过。',
    status: '已发布',
    version: 'main',
    createdAt: '2026-12-14T15:00:00',
    publishedAt: '2026-12-14T16:00:00',
  },
  {
    id: 3,
    changeNo: 'CHG-20261214-003',
    summary: '圆环弹框已用额度改单行展示 + 修复压缩缓存跨分支串台',
    changeType: '修复',
    reason: '圆环弹框的已用额度展示换行影响布局；压缩缓存存在跨会话分支串台问题，需隔离缓存作用域。',
    source: 'UI走查 + 分支隔离缺陷',
    requester: '廖工',
    author: 'JOYLIN7777',
    reviewer: '廖工',
    commitHash: 'f745234',
    branch: 'main',
    affectedApis: ['API-CHAT-001'],
    affectedPages: ['PAGE-INDEX(问答页)'],
    breaking: false,
    notes: '与80a1fcc的增量缓存方案配套，注意缓存key需带会话隔离维度。',
    status: '已发布',
    version: 'main',
    createdAt: '2026-12-14T11:00:00',
  },
  {
    id: 4,
    changeNo: 'CHG-20261211-004',
    summary: '输入区改用TipTap成熟编辑器内核，根治光标/撤销/删除问题',
    changeType: '重构',
    reason: '按廖工要求"前端多用成熟组件、不造轮子"，弃用自写contenteditable+DOM操作方案，改用TipTap(ProseMirror)，根治图片chip场景下的光标跳转、退格整体删、Ctrl+Z撤销等问题。',
    source: '廖工明确要求：前端多用成熟组件',
    requester: '廖工',
    author: 'JOYLIN7777',
    reviewer: '廖工',
    commitHash: 'ffbd3b7',
    branch: 'main',
    affectedApis: ['API-CHAT-001'],
    affectedPages: ['PAGE-INDEX(问答页)'],
    breaking: false,
    notes: '新增@tiptap/react等v2依赖；ImageChipNode走文档树(inline atom node)，移除零宽锚点与手写键盘拦截/DOM插图。typecheck/lint/build全过，jar产物确认TipTap生效。',
    status: '已发布',
    version: 'main',
    createdAt: '2026-12-11T14:00:00',
    publishedAt: '2026-12-11T15:00:00',
  },
  {
    id: 5,
    changeNo: 'CHG-20261211-005',
    summary: '根治光标嵌入chip + 排队支持纯图片 + 记忆列表刷新诊断',
    changeType: '修复',
    reason: '光标会嵌入图片chip内部导致输入异常；排队发送不支持纯图片；记忆列表刷新存在诊断缺失。',
    source: '线上问题：光标嵌入chip',
    requester: '廖工',
    author: 'JOYLIN7777',
    reviewer: '',
    commitHash: 'be57d92',
    branch: 'main',
    affectedApis: ['API-CHAT-001'],
    affectedPages: ['PAGE-INDEX(问答页)'],
    breaking: false,
    notes: '内部元素显式contentEditable=false是根治点，后续TipTap改造(ffbd3b7)在此基础上进一步统一。',
    status: '已发布',
    version: 'main',
    createdAt: '2026-12-11T10:00:00',
  },
];

/** 变更记录 = 人工精选 5 条（含原因/注意事项/影响范围，合并真实 git diff）+ git 历史自动采集的其余全部提交 */
export const changeRecords: ChangeRecord[] = [
  ...curatedChanges.map((c) => ({ ...c, diff: c.diff ?? curatedCommitDiffs[c.commitHash] })),
  ...scannedChanges,
];

/** 运维手册：取自README真实部署/监控/备份流程 */
export const opsRunbooks: OpsRunbook[] = [
  {
    id: 1,
    title: '生产发布流程（全容器化）',
    category: '部署',
    content: '1.本机mvn -DskipTests package打包；2.从启动compose的shell环境变量设置AI_API_KEY（不落文件、不进Git）；3.docker compose up -d --build app构建镜像并启动（ES+PG+app，Redis默认用宿主机实例）；4.访问http://localhost:18080，首次跳转登录页；5.JWT密钥用环境变量JWT_SECRET覆盖（不设则用内置Demo密钥，生产务必替换）。代码改动后需重新package再重建镜像启动。',
    severity: '高',
    owner: 'AI应用组',
    updatedAt: '2026-12-15T09:00:00',
  },
  {
    id: 2,
    title: '健康检查与可观测性',
    category: '监控',
    content: '健康检查：/actuator/health；指标：/actuator/prometheus（管理端口8081独立且只绑宿主机回环）。业务指标：waterkb.chat.requests、chat.degraded、login.failures、doc.ingest。告警规则6条位于observability/：实例宕机、5xx>5%、问答降级、连接池排队、堆使用>90%、登录失败突增。启用：docker compose --profile observability up -d。',
    severity: '中',
    owner: 'AI应用组',
    updatedAt: '2026-12-10T09:00:00',
  },
  {
    id: 3,
    title: '数据库迁移与回滚',
    category: '备份',
    content: 'Flyway版本化迁移(db/migration/V1__baseline.sql、V2__org_migration_task.sql)，启动自动校验与迁移，禁止手工改表。水利对象测试库脚本在db/目录：water_20261201_water_object_ddl.sql建表、_seed.sql种子数据、_rollback.sql回滚（DROP DATABASE water_object，或TRUNCATE保留表结构）。删除组织走事务，ES迁移失败落org_migration_task任务表，可调POST /api/admin/orgs/migrations/replay重放。',
    severity: '高',
    owner: 'AI应用组',
    updatedAt: '2026-12-08T09:00:00',
  },
  {
    id: 4,
    title: '测试与集成验证',
    category: '故障',
    content: '单元测试：mvn test（102项，不启容器）；集成测试：mvn test -Pit（需本机PG5432/ES9200/Redis6379已启动），覆盖登录→刷新轮换→登出拉黑→错误密码→登录限流(401×5后429)、会话增删查、SSE事件序列逐项断言(DOC_IT默认跳过)。问题定位：CI失败信息写入Summary页面；npm install报EPERM时用工作区缓存npm install --cache ./.npm-cache。',
    severity: '中',
    owner: 'AI应用组',
    updatedAt: '2026-12-12T09:00:00',
  },
];

/** 数据表档案：读取自 water-kb-rag 代码配置的数据库（PostgreSQL waterkb.public），表名与注释来自真实库表 */
export const dataTables: DataTableArchive[] = [
  { name: 'app_users', desc: '用户账号、密码哈希、所属租户与用户组', module: '认证模块', owner: 'AI应用组', source: 'db', columns: 10 },
  { name: 'audit_log', desc: '全量请求与越权拒绝的审计日志，登录失败也落此表', module: '审计模块', owner: 'AI应用组', source: 'db', columns: 12 },
  { name: 'chat_attachment', desc: '问答会话中的附件记录', module: '问答模块', owner: 'AI应用组', source: 'db', columns: 8 },
  { name: 'chat_session', desc: '会话主记录与消息树头指针（消息节点存 Redis）', module: '问答模块', owner: 'AI应用组', source: 'db', columns: 6 },
  { name: 'flyway_schema_history', desc: 'Flyway 数据库版本迁移历史', module: '数据库迁移', owner: 'AI应用组', source: 'db', columns: 10 },
  { name: 'model_config', desc: 'CHAT / EMBEDDING 模型配置，API Key 脱敏存储', module: '模型模块', owner: 'AI应用组', source: 'db', columns: 14 },
  { name: 'model_usage', desc: '模型调用记录与用量统计（百炼官方用量可选接入）', module: '用量模块', owner: 'AI应用组', source: 'db', columns: 10 },
  { name: 'org_migration_task', desc: '组织删除时的 ES 迁移任务表，失败可重放保证跨存储一致', module: '管理模块', owner: 'AI应用组', source: 'db', columns: 9 },
  { name: 'org_unit', desc: '组织单元（租户 / 部门）定义', module: '管理模块', owner: 'AI应用组', source: 'db', columns: 4 },
  { name: 'password_reset_request', desc: '密码重置申请记录', module: '认证模块', owner: 'AI应用组', source: 'db', columns: 11 },
  { name: 'perm_node', desc: '权限节点（菜单 / 操作权限点）定义', module: '管理模块', owner: 'AI应用组', source: 'db', columns: 13 },
  { name: 'prompt_config', desc: '提示词模板配置', module: '提示词模块', owner: 'AI应用组', source: 'db', columns: 4 },
  { name: 'role_definitions', desc: '角色定义', module: '管理模块', owner: 'AI应用组', source: 'db', columns: 2 },
  { name: 'role_permissions', desc: '角色与权限节点的授权关系', module: '管理模块', owner: 'AI应用组', source: 'db', columns: 2 },
  { name: 'seed_migration', desc: '种子数据迁移记录', module: '数据库迁移', owner: 'AI应用组', source: 'db', columns: 2 },
  { name: 'sql_datasource', desc: '水文数据源配置，仅一行有效', module: 'SQL工具模块', owner: 'AI应用组', source: 'db', columns: 11 },
  { name: 'sql_tool', desc: '固定SQL查询工具定义', module: 'SQL工具模块', owner: 'AI应用组', source: 'db', columns: 11 },
  { name: 'user_memory', desc: '用户个人记忆：问答中要求助手记住的规则，跨会话生效', module: '记忆模块', owner: 'AI应用组', source: 'db', columns: 6 },
  { name: 'vector_store', desc: '向量存储表（pgvector 向量检索）', module: '检索模块', owner: 'AI应用组', source: 'db', columns: 4 },
];

/** 字段字典：RAG流式问答接口（其余接口的字段字典维护在各自 InterfaceArchive.fields 上） */
export const fieldDictionary: FieldDictItem[] = interfaceArchives[0]?.fields ?? [];

/** 核心业务链路：把分散的接口串成"一条业务怎么跑通"，数据取自water-kb-rag真实链路 */
export const businessFlows: BusinessFlow[] = [
  {
    id: 'FLOW-DOC',
    name: '文档入库链路',
    summary: '一份水利规程文档从上传到可被检索的完整路径。',
    steps: [
      { label: '文档上传', desc: '支持36种格式，整文件夹递归上传，需doc:write权限', interfaceId: 'API-DOC-001' },
      { label: '格式抽取', desc: 'Tika/POI/UTF-8分路抽取，xls/xlsx保留表头语义' },
      { label: '切片', desc: '600字切片、100字重叠，空行切段+句子兜底' },
      { label: '向量化', desc: 'text-embedding-v3生成1024维向量' },
      { label: '写ES索引', desc: '文本+向量+租户/owner权限字段一并写入', interfaceId: 'API-DOC-001' },
    ],
  },
  {
    id: 'FLOW-CHAT',
    name: '流式问答链路',
    summary: '用户提问到流式回答的核心链路，含权限过滤与超时降级。',
    steps: [
      { label: '登录鉴权', desc: 'JWT双令牌，access 30分钟/refresh 7天', interfaceId: 'API-AUTH-001' },
      { label: '流式问答', desc: 'SSE事件：sources → message → done', interfaceId: 'API-CHAT-001' },
      { label: '权限过滤', desc: '按租户与行级权限强制过滤文档' },
      { label: '混合检索', desc: 'BM25+kNN+RRF融合，上下文只取会话树祖先链', changeNo: 'CHG-20261214-002' },
      { label: '流式生成', desc: 'Prompt拼装后大模型流式输出，超时熔断降级返回检索原文', changeNo: 'CHG-20261214-002' },
      { label: '写审计', desc: '全量请求写audit_log，越权拒绝也落审计' },
    ],
  },
  {
    id: 'FLOW-SEARCH',
    name: '检索调参链路',
    summary: '并排对比三种检索模式，为检索实验页提供调参依据。',
    steps: [
      { label: '发起对比', desc: '同一query分别跑BM25/kNN/RRF，需search:read权限', interfaceId: 'API-SEARCH-001' },
      { label: '三路检索', desc: 'ES全文BM25、ES向量kNN(HNSW)、应用层RRF融合' },
      { label: '权限过滤', desc: '结果按租户与权限过滤后返回' },
    ],
  },
  {
    id: 'FLOW-MODEL',
    name: '模型配置链路',
    summary: 'CHAT/EMBEDDING模型可插拔配置，切换即时生效。',
    steps: [
      { label: '模型配置', desc: 'API Key脱敏展示，兼容公有云与内网OpenAI兼容协议' },
      { label: '连通性测试', desc: '测试已配置模型连通性，admin专属（analyst调返回403）', interfaceId: 'API-MODEL-001' },
      { label: '即时生效', desc: '测试结果不落库密钥，切换后新请求立即使用新模型' },
    ],
  },
  {
    id: 'FLOW-AUTH',
    name: '权限治理链路',
    summary: '登录 → RBAC权限码 → 管理后台 → 跨存储一致性重放。',
    steps: [
      { label: '登录签发', desc: 'PBKDF2加盐慢哈希校验，claims携带sub/groups/tenant', interfaceId: 'API-AUTH-001' },
      { label: '权限码校验', desc: '服务端拦截校验权限码，admin组唯一超管判定', changeNo: 'CHG-20261215-001' },
      { label: '管理后台', desc: '用户/角色/权限/审计/组织迁移管理', changeNo: 'CHG-20261215-001' },
      { label: '迁移重放', desc: 'ES迁移失败落任务表，可重放不丢数据库已提交改动', interfaceId: 'API-ADMIN-001' },
    ],
  },
];

/** 有序导读：从全貌到验收的8步学习路径，每步直达真实档案 */
export const guideSteps: GuideStep[] = [
  {
    id: 'g1',
    title: '看项目全貌',
    goal: '知道这个项目解决什么问题、用什么技术栈、规模多大。',
    minutes: 3,
    actions: [{ label: '打开项目概览', to: '/projects/water-kb-rag' }],
    keyPoints: [
      '面向水利规程/调度文档的RAG问答系统',
      'Spring Boot 3.4.5 + Spring AI + ES 8.13 + PG16 + Redis7 + React18',
      '16个模块、6个核心接口档案、5条变更记录',
    ],
  },
  {
    id: 'g2',
    title: '走一遍核心业务链路',
    goal: '搞清楚"文档入库"和"流式问答"两条主链路各自经过哪些环节。',
    minutes: 4,
    actions: [{ label: '打开业务链路', to: '/projects/water-kb-rag/flows' }],
    keyPoints: [
      '入库：上传→抽取→切片→向量化→写ES索引',
      '问答：鉴权→权限过滤→混合检索→流式生成→审计',
      '模型超时/异常时熔断降级返回检索原文',
    ],
  },
  {
    id: 'g3',
    title: '读懂架构与关键决策',
    goal: '理解为什么用ES替代pgvector、为什么默认通义千问、为什么输入区换TipTap。',
    minutes: 4,
    actions: [{ label: '打开系统架构（含架构决策）', to: '/projects/water-kb-rag/architecture' }],
    keyPoints: [
      'ADR-0001：DeepSeek无embedding接口，默认DashScope',
      'ADR-0002：ES同引擎完成BM25+kNN+RRF',
      'ADR-0003：TipTap把图片chip做成文档树inline atom node',
    ],
  },
  {
    id: 'g4',
    title: '查术语表，扫清黑话',
    goal: '看到RAG/BM25/kNN/RRF/会话树/行级权限不再发懵。',
    minutes: 2,
    actions: [{ label: '打开术语表', to: '/projects/water-kb-rag/glossary' }],
    keyPoints: [
      'RAG=先检索再生成，减少幻觉',
      'RRF=应用层融合BM25与kNN排序结果',
      '会话树=支持fork分支与rewind回退的消息树',
    ],
  },
  {
    id: 'g5',
    title: '精读核心接口档案',
    goal: '随机点开一个接口，能说清它干什么、关联谁、有哪些业务规则。',
    minutes: 6,
    actions: [
      { label: 'RAG流式问答', to: '/projects/water-kb-rag/interfaces?open=API-CHAT-001' },
      { label: '用户登录', to: '/projects/water-kb-rag/interfaces?open=API-AUTH-001' },
      { label: '文档上传', to: '/projects/water-kb-rag/interfaces?open=API-DOC-001' },
    ],
    keyPoints: [
      '流式问答SSE事件顺序：sources→message→done',
      '登录签发JWT双令牌，连续5次错误返回429',
      '文档上传需doc:write权限，按租户与owner写权限字段',
    ],
  },
  {
    id: 'g6',
    title: '复现一次历史变更',
    goal: '挑一条已发布变更，按commit锚点看懂改动前因后果与踩过的坑。',
    minutes: 6,
    actions: [
      { label: '上下文压缩重构', to: '/projects/water-kb-rag/changes?open=CHG-20261214-002' },
      { label: 'TipTap输入区改造', to: '/projects/water-kb-rag/changes?open=CHG-20261211-004' },
    ],
    keyPoints: [
      'CHG-20261214-002：占用率触发压缩+会话级增量缓存',
      'CHG-20261211-004：弃用自写contenteditable改用TipTap',
      '每条变更都有：为什么改/谁提的/谁改的/commit/注意事项',
    ],
  },
  {
    id: 'g7',
    title: '过一遍运维手册',
    goal: '掌握发布流程、监控告警、数据库迁移回滚与测试验证。',
    minutes: 4,
    actions: [
      { label: '生产发布流程', to: '/projects/water-kb-rag/ops?open=1' },
      { label: '数据库迁移与回滚', to: '/projects/water-kb-rag/ops?open=3' },
    ],
    keyPoints: [
      'AI_API_KEY/JWT_SECRET用环境变量注入，不落文件不进Git',
      'Flyway版本化迁移，禁止手工改表',
      '6条告警规则：实例宕机/5xx>5%/问答降级/连接池排队/堆>90%/登录失败突增',
    ],
  },
  {
    id: 'g8',
    title: '自测验收',
    goal: '不看资料回答自测题，答不上来就回到对应步骤重读。',
    minutes: 5,
    actions: [{ label: '打开 8 步导读（含自测验收）', to: '/projects/water-kb-rag/guide' }],
    keyPoints: [
      '能答出任意接口的"干什么/关联谁/为何改/谁提谁改/有哪些坑"',
      '能独立按手册完成一次发布与回滚',
    ],
  },
];

/** 自测题：答案均可在档案中找到出处 */
export const selfCheckItems: SelfCheckItem[] = [
  {
    id: 'q1',
    question: 'RAG流式问答接口在模型超时或异常时怎么处理？',
    answer: '熔断降级返回检索原文，并计入 chat.degraded 指标；SSE事件顺序为 sources → message → done。',
    refs: ['API-CHAT-001'],
  },
  {
    id: 'q2',
    question: '上下文压缩为什么从"历史字符超预算"改成"占用率触发"？',
    answer: '旧口径与圆环不一致，导致圆环没满也每轮压缩；改为按 promptTokens/窗口>=0.8 触发，并把摘要缓存改成会话级增量复用。',
    refs: ['CHG-20261214-002'],
  },
  {
    id: 'q3',
    question: '输入区为什么弃用自写contenteditable改用TipTap？',
    answer: '自写DOM操作在图片chip场景下光标跳转、退格整体删、Ctrl+Z撤销问题频发；TipTap把chip做成文档树inline atom node，交互原生正确。',
    refs: ['CHG-20261211-004', 'ADR-0003'],
  },
  {
    id: 'q4',
    question: '登录接口的令牌策略和限流规则是什么？',
    answer: 'JWT双令牌：access 30分钟 / refresh 7天；refresh禁止访问业务API；连续5次密码错误返回429；登录失败写audit_log。',
    refs: ['API-AUTH-001'],
  },
  {
    id: 'q5',
    question: '为什么检索要用RRF？',
    answer: 'RRF（Reciprocal Rank Fusion）在应用层融合BM25与kNN的结果排序，兼容ES 8.13，同一引擎内完成混合检索。',
    refs: ['API-SEARCH-001', 'ADR-0002'],
  },
  {
    id: 'q6',
    question: '生产发布时密钥怎么处理？数据库迁移失败怎么办？',
    answer: 'AI_API_KEY与JWT_SECRET用环境变量注入，不落文件不进Git；迁移走Flyway版本化脚本，ES迁移失败落org_migration_task任务表，可调重放接口重试。',
    refs: ['API-ADMIN-001'],
  },
  {
    id: 'q7',
    question: '权限治理那条变更（9cb8b8f）是谁提的、谁改的、改了什么？',
    answer: '需求提出人廖工（项目负责人），代码改动人JOYLIN7777，评审人廖工；admin组改为唯一超管判定，admin:access降级为后台入口权限，新增org:write/role:write/perm:write，前端抽公共组件并补单测。',
    refs: ['CHG-20261215-001'],
  },
];

/** 派生工作台统计 */
export function buildDashboardStats(): DashboardStats {
  const trendMap = new Map<string, number>();
  changeRecords.forEach((c) => {
    const key = c.createdAt.slice(5, 10);
    trendMap.set(key, (trendMap.get(key) ?? 0) + 1);
  });
  const changeTrend = Array.from(trendMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, count]) => ({ date, count }));

  const typeMap = new Map<string, number>();
  changeRecords.forEach((c) => typeMap.set(c.changeType, (typeMap.get(c.changeType) ?? 0) + 1));
  const typeDistribution = Array.from(typeMap.entries()).map(([name, value]) => ({
    name: name as ChangeRecord['changeType'],
    value,
  }));

  return {
    projectCount: projectArchives.length,
    interfaceCount: interfaceArchives.length,
    changeCount: changeRecords.length,
    pendingReviewCount: changeRecords.filter((c) => c.status === '待评审' || c.status === '草稿').length,
    changeTrend,
    typeDistribution,
    recentChanges: [...changeRecords].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 5),
  };
}
