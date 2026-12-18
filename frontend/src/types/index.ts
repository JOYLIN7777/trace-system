/** 领域类型定义 - 与后端DTO对齐，前端唯一数据源 */

export type ChangeType = '新增' | '修改' | '删除' | '修复' | '重构' | '配置';
export type ChangeStatus = '草稿' | '待评审' | '已发布' | '废弃';
export type ArchiveStatus = '使用中' | '废弃' | '待下线';
export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH';

/** 变更记录：追溯系统的核心对象 */
export interface ChangeRecord {
  id: number;
  /** 所属项目编码（对应 ProjectArchive.projectCode），缺省视为当前项目 */
  projectCode?: string;
  changeNo: string;
  summary: string;
  changeType: ChangeType;
  reason: string;
  source: string;
  requester: string;
  author: string;
  reviewer?: string;
  commitHash: string;
  branch: string;
  affectedApis: string[];
  affectedPages?: string[];
  breaking: boolean;
  notes?: string;
  status: ChangeStatus;
  version?: string;
  createdAt: string;
  publishedAt?: string;
  /** 本次提交改动的文件清单（来自 git 历史，最多 40 个） */
  changedFiles?: string[];
  /** 统一 diff 文本（来自 git 提交 / GitHub 提交详情，供「代码对比」逐行展示） */
  diff?: string;
}

/** 接口档案 */
export interface InterfaceArchive {
  id: number;
  /** 所属项目编码 */
  projectCode?: string;
  interfaceId: string;
  name: string;
  path: string;
  method: HttpMethod;
  module: string;
  summary: string;
  detailRules: string;
  calls: string[];
  calledBy: string[];
  relatedTables: string[];
  /** 字段字典（随接口档案维护，可在接口详情"字段字典"页签查看） */
  fields?: FieldDictItem[];
  owner: string;
  status: ArchiveStatus;
  updatedAt: string;
  /** 源码位置（如 Controller 文件相对路径），用于从接口追溯到代码 */
  sourceFile?: string;
}

/** 字段字典项 */
export interface FieldDictItem {
  name: string;
  type: string;
  required: boolean;
  description: string;
}

/** 数据表来源：db=连接代码数据库读取，entity=源码实体推断，sql=SQL 建表语句识别，manual=人工登记 */
export type DataTableSource = 'db' | 'entity' | 'sql' | 'manual';

/** 数据表档案：把接口、模块与数据库表关联起来 */
export interface TableFieldArchive {
  name: string;
  type: string;
  desc?: string;
  primaryKey?: boolean;
  nullable?: boolean;
}

export interface DataTableArchive {
  name: string;
  desc: string;
  module: string;
  owner: string;
  /** 来源（数据库读取 / 源码实体推断 / SQL 识别 / 人工登记） */
  source?: DataTableSource;
  /** 字段数量（来自数据库元数据时可用） */
  columns?: number;
  /** 字段明细（点击表名可查看；连库读取或人工登记时可用） */
  fields?: TableFieldArchive[];
}

/** 一个数据库环境（application-dev.yml / application-prod.yml 或命名数据源） */
export interface ProjectDbEnv {
  /** 环境名：dev / prod / 默认 / 数据源名 */
  name: string;
  /** JDBC 连接串（已展开占位符默认值） */
  url: string;
  username: string;
  password?: string;
  /** 指定 schema（可选） */
  schema?: string;
  /** 解析到的配置文件相对路径 */
  sourceFile?: string;
  /** 最近一次连接成功时的数据库名与类型 */
  dbName?: string;
  dbType?: string;
  /** 最近一次同步结果说明 */
  note?: string;
  /** 最近一次同步时间 */
  syncedAt?: string;
}

/** 项目数据库配置（从 application*.yml / properties 解析得到，用于连接数据库读取真实表清单） */
export interface ProjectDbConfig {
  /** JDBC 连接串（已展开占位符默认值） */
  url: string;
  username: string;
  password?: string;
  /** 指定 schema（可选） */
  schema?: string;
  /** 解析到的配置文件相对路径 */
  sourceFile?: string;
  /** 最近一次连接成功时的数据库名与类型 */
  dbName?: string;
  dbType?: string;
  /** 最近一次同步结果说明 */
  note?: string;
  /** 最近一次同步时间 */
  syncedAt?: string;
  /** 导入时识别到的全部数据库环境 */
  envs?: ProjectDbEnv[];
  /** 当前选用的环境名 */
  activeEnv?: string;
}

/** 架构链路：把项目架构拆成有序步骤，便于新人顺着读 */
export interface ArchitectureChain {
  id: string;
  name: string;
  desc: string;
  steps: string[];
}

/** 模块地图条目 */
export interface ModuleItem {
  name: string;
  desc: string;
  owner: string;
}

/** 前端页面调用的一条后端接口 */
export interface FrontendApiCall {
  method: HttpMethod;
  path: string;
  /** 匹配到的后端接口编号（未匹配则为空） */
  interfaceId?: string;
  /** 调用所在源码文件 */
  sourceFile: string;
  /** 调用处的函数/变量名或注释 */
  name?: string;
}

/** 前端页面档案：由导入解析出的路由页面及其调用的接口 */
export interface FrontendPageArchive {
  path: string;
  name: string;
  sourceFile: string;
  apis: FrontendApiCall[];
}

/**
 * 源码线索：导入项目时扫描源码得到的关键词命中证据（国密/加密/鉴权/数据源/中间件等）。
 * 用于回答"项目是否涉及某技术/某实现"这类档案里没写、但代码里真实存在的问题。
 */
export interface CodeEvidence {
  /** 主题分类：国密 / 加密与签名 / 鉴权与安全 / 数据与中间件 / 外部集成 / 其他 */
  topic: string;
  /** 命中的具体词（如 SM2、SM4、国密、bcprov） */
  term: string;
  /** 源码相对路径 */
  file: string;
  /** 行号（从 1 开始） */
  line: number;
  /** 命中行上下文片段 */
  snippet: string;
  /** 前后各 3 行源码（新导入生成；旧档案没有时由同文件相邻命中代替） */
  context?: string;
}

/** 架构决策记录（ADR） */
export interface AdrItem {
  code: string;
  title: string;
  decision: string;
  reason: string;
}

/** 项目档案 */
export interface ProjectArchive {
  id: number;
  projectCode: string;
  projectName: string;
  techStack: string[];
  moduleCount: number;
  owner: string;
  status: ArchiveStatus;
  description: string;
  createdAt: string;
  /** 架构图中说明的分层与链路 */
  architecture?: string;
  /** 架构链路（有序步骤，供"系统架构"页展示） */
  chains?: ArchitectureChain[];
  /** 模块地图 */
  modules?: ModuleItem[];
  /** 本地启动步骤 */
  setupSteps?: string[];
  /** 术语表/领域模型 */
  glossary?: Array<{ term: string; meaning: string }>;
  /** 外部依赖清单 */
  dependencies?: string[];
  /** 账号与权限申请入口 */
  accessEntry?: string;
  /** 架构决策记录 */
  adrs?: AdrItem[];
  /** 前端页面档案（导入时由路由与 API 调用解析生成） */
  frontendPages?: FrontendPageArchive[];
  /** 源码线索（导入时扫描源码得到的关键词命中证据） */
  codeEvidence?: CodeEvidence[];
  /** 数据表档案（优先连接代码数据库读取，连接失败回退 Entity / SQL 识别） */
  dataTables?: DataTableArchive[];
  /** 自测题（可由档案巡检「一键补齐」按真实档案生成，8步导读页展示） */
  selfChecks?: SelfCheckItem[];
  /** 项目数据库配置（导入时从配置文件解析，架构页可据此从数据库同步表清单） */
  dbConfig?: ProjectDbConfig;
  /** 项目来源：手动填写 / 本地文件夹导入 / GitHub 地址导入 */
  sourceType?: 'manual' | 'local' | 'github' | 'svn';
  /** 来源地址（GitHub 仓库地址或本地文件夹名） */
  sourceUrl?: string;
  /** 创建人用户名（普通用户默认可访问自己创建的项目） */
  createdBy?: string;
  /** 允许访问该项目的用户名列表（管理员在项目信息里维护） */
  members?: string[];
}

/** 运维手册条目 */
export interface OpsRunbook {
  id: number;
  /** 所属项目编码 */
  projectCode?: string;
  title: string;
  category: '部署' | '监控' | '故障' | '备份';
  content: string;
  severity: '高' | '中' | '低';
  owner: string;
  updatedAt: string;
}

/** 业务链路中的一个环节：可挂接口档案与变更记录，便于从业务逻辑直达代码档案 */
export interface BusinessFlowStep {
  /** 环节名称，如"文档上传" */
  label: string;
  /** 环节说明：做什么、产出什么 */
  desc: string;
  /** 关联接口ID（对应 InterfaceArchive.interfaceId） */
  interfaceId?: string;
  /** 关联变更编号（对应 ChangeRecord.changeNo） */
  changeNo?: string;
}

/** 核心业务链路：把分散的接口串成"一条业务怎么跑通" */
export interface BusinessFlow {
  id: string;
  /** 所属项目编码 */
  projectCode?: string;
  name: string;
  summary: string;
  steps: BusinessFlowStep[];
}

/** 有序导读步骤：新人按顺序读，每步直达真实档案内容 */
export interface GuideStep {
  id: string;
  title: string;
  /** 这一步要搞懂什么 */
  goal: string;
  /** 预计阅读分钟数 */
  minutes: number;
  /** 直达入口（支持深链自动打开详情） */
  actions: Array<{ label: string; to: string }>;
  /** 读完应能说出的要点 */
  keyPoints: string[];
}

/** 自测题：验收"是否真的看懂" */
export interface SelfCheckItem {
  id: string;
  question: string;
  answer: string;
  /** 依据条目，如变更编号/接口ID */
  refs?: string[];
}

/** 工作台统计 */
export interface DashboardStats {
  projectCount: number;
  interfaceCount: number;
  changeCount: number;
  pendingReviewCount: number;
  changeTrend: Array<{ date: string; count: number }>;
  typeDistribution: Array<{ name: ChangeType; value: number }>;
  recentChanges: ChangeRecord[];
}

/** 分页响应 */
export interface PageResponse<T> {
  records: T[];
  total: number;
  size: number;
  current: number;
  pages: number;
}

/** 统一返回体 */
export interface Result<T> {
  code: number;
  message: string;
  data: T;
  traceId: string;
}
