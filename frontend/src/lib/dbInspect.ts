/**
 * 数据库表读取（连接代码配置的数据库）：
 * 1) 从项目配置文件 application*.yml / yaml / properties（含 bootstrap*）解析 spring.datasource；
 * 2) 展开 ${VAR:default} 占位符默认值，按 profile 优先级（激活 profile > dev/local > 其他 > 默认）合并；
 * 3) 调用后端 /api/v1/db/inspect 连接数据库读取真实表清单与表注释；
 * 4) 连接失败或无配置时由调用方回退到源码实体 / SQL 推断。
 */
import { authHeaders } from '@/lib/auth';
import type { DataTableArchive, ProjectDbConfig } from '@/types';

export interface DatasourceConfigFile {
  path: string;
  content: string;
}

export interface ParsedDatasource {
  url: string;
  username: string;
  password: string;
  sourceFile: string;
}

export interface DbInspectTable {
  name: string;
  comment: string;
  columns?: number;
  fields?: Array<{ name: string; type: string; comment?: string; primaryKey?: boolean; nullable?: boolean }>;
}

export interface DbInspectResp {
  ok: boolean;
  dbType?: string;
  dbName?: string;
  host?: string;
  tables: DbInspectTable[];
  error?: string;
  latencyMs?: number;
}

/** 展开 Spring 占位符：${VAR:default} → default；无默认值时置空（浏览器无法读取服务端环境变量） */
export function resolvePlaceholders(value: string): string {
  let out = value;
  for (let i = 0; i < 6; i++) {
    const next = out.replace(/\$\{([^}:]+)(?::([^}]*))?\}/g, (_m, _k, def) => (def !== undefined ? def : ''));
    if (next === out) break;
    out = next;
  }
  return out;
}

/** 去掉值两端引号与行内注释 */
function cleanYamlValue(raw: string): string {
  let v = raw.trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
    return v.slice(1, -1);
  }
  // 去掉行内注释（# 前必须有空白，避免截断 URL 中的 #）
  const idx = v.search(/\s+#/);
  if (idx >= 0) v = v.slice(0, idx).trim();
  return v;
}

/** 极简 YAML 扁平化：仅解析嵌套 map 的 key: value（足够覆盖 spring.datasource 配置） */
export function flattenYaml(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  const stack: Array<{ indent: number; key: string }> = [];
  for (const rawLine of text.split(/\r?\n/)) {
    if (!rawLine.trim() || rawLine.trim().startsWith('#')) continue;
    if (rawLine.trim() === '---') {
      stack.length = 0;
      continue;
    }
    const indent = rawLine.length - rawLine.trimStart().length;
    const line = rawLine.trim();
    if (line.startsWith('-')) continue; // 列表项忽略
    const m = /^([A-Za-z0-9_.\-[\]"']+)\s*:\s*(.*)$/.exec(line);
    if (!m) continue;
    const key = m[1].replace(/^["']|["']$/g, '');
    const rest = m[2];
    while (stack.length > 0 && stack[stack.length - 1].indent >= indent) stack.pop();
    const fullKey = [...stack.map((s) => s.key), key].join('.');
    if (rest.trim() === '') {
      stack.push({ indent, key });
    } else {
      out[fullKey] = cleanYamlValue(rest);
    }
  }
  return out;
}

/** properties 扁平化：key=value / key: value */
export function flattenProperties(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('!')) continue;
    const idx = line.search(/[=:]/);
    if (idx <= 0) continue;
    const key = line.slice(0, idx).trim();
    const val = line.slice(idx + 1).trim();
    out[key] = val;
  }
  return out;
}

/** 是否是 Spring 数据源配置文件 */
export function isDatasourceConfigPath(path: string): boolean {
  if (/\/src\/test\//i.test(path)) return false;
  const base = path.split('/').pop() ?? '';
  return /^(application|bootstrap)(-[A-Za-z0-9_.-]+)?\.(ya?ml|properties)$/i.test(base);
}

/** 解析配置文件路径中的 profile（application-dev.yml → dev；application.yml → ''） */
function profileOf(path: string): string {
  const base = path.split('/').pop() ?? '';
  const m = /^(?:application|bootstrap)-([A-Za-z0-9_.-]+)\.(?:ya?ml|properties)$/i.exec(base);
  return m ? m[1].toLowerCase() : '';
}

function isPropertiesFile(path: string): boolean {
  return /\.properties$/i.test(path);
}

/** 配置文件打分：默认配置最低，dev/local 较高，激活 profile 最高，test 最低 */
function configScore(path: string, activeProfile: string): number {
  const p = profileOf(path);
  if (!p) return 1;
  if (p === 'test') return 0;
  if (activeProfile && p === activeProfile) return 5;
  if (p === 'dev' || p === 'local') return 3;
  return 2;
}

/**
 * 从一组配置文件（路径 + 内容）解析出数据源配置。
 * 只接受 jdbc:postgresql / jdbc:mysql；未找到返回 null。
 */
export function parseDatasourceConfig(files: DatasourceConfigFile[]): ParsedDatasource | null {
  const candidates = files
    .filter((f) => isDatasourceConfigPath(f.path))
    .slice(0, 20)
    .map((f) => ({
      path: f.path,
      flat: isPropertiesFile(f.path) ? flattenProperties(f.content) : flattenYaml(f.content),
    }));
  if (candidates.length === 0) return null;

  // 从默认配置里找激活 profile（spring.profiles.active）
  let activeProfile = '';
  for (const c of candidates) {
    if (profileOf(c.path)) continue;
    const act = c.flat['spring.profiles.active'];
    if (act) {
      activeProfile = act.split(',')[0].trim().toLowerCase();
      break;
    }
  }

  // 低分先合并、高分后合并（高分覆盖低分）
  const sorted = [...candidates].sort((a, b) => configScore(a.path, activeProfile) - configScore(b.path, activeProfile));
  const merged: Record<string, string> = {};
  const sourceOf: Record<string, string> = {};
  for (const c of sorted) {
    for (const [k, v] of Object.entries(c.flat)) {
      merged[k] = v;
      sourceOf[k] = c.path;
    }
  }

  // 动态数据源（dynamic-datasource-spring-boot-starter）：spring.datasource.dynamic.datasource.<name>.*
  // 优先取 spring.datasource.dynamic.primary 指定的数据源，否则取第一个
  const dynPrefixes: string[] = [];
  for (const k of Object.keys(merged)) {
    const m = /^spring\.datasource\.dynamic\.datasource\.([^.]+)\.url$/.exec(k);
    if (m && merged[k]) dynPrefixes.push(`spring.datasource.dynamic.datasource.${m[1]}.`);
  }
  let dynPrefix = '';
  if (dynPrefixes.length > 0) {
    const primary = (merged['spring.datasource.dynamic.primary'] ?? '').trim();
    dynPrefix = dynPrefixes.find((p) => p === `spring.datasource.dynamic.datasource.${primary}.`) ?? dynPrefixes[0];
  }

  const pick = (keys: string[]): { value: string; file: string } | null => {
    for (const k of keys) {
      if (!k) continue;
      if (merged[k] !== undefined && merged[k] !== '') {
        return { value: resolvePlaceholders(merged[k]), file: sourceOf[k] ?? '' };
      }
    }
    return null;
  };

  const urlHit = pick([
    'spring.datasource.url',
    'spring.datasource.druid.url',
    'spring.datasource.master.url',
    dynPrefix ? `${dynPrefix}url` : '',
  ]);
  if (!urlHit) return null;
  const url = urlHit.value.trim();
  if (!/^jdbc:(postgresql|mysql):/i.test(url)) return null;

  const userHit = pick([
    'spring.datasource.username',
    'spring.datasource.druid.username',
    'spring.datasource.master.username',
    dynPrefix ? `${dynPrefix}username` : '',
  ]);
  const passHit = pick([
    'spring.datasource.password',
    'spring.datasource.druid.password',
    'spring.datasource.master.password',
    dynPrefix ? `${dynPrefix}password` : '',
  ]);

  return {
    url,
    username: userHit?.value ?? '',
    password: passHit?.value ?? '',
    sourceFile: urlHit.file,
  };
}


export interface ParsedDatasourceEnv extends ParsedDatasource {
  /** 环境名：dev / prod / 默认 / 动态数据源名 */
  name: string;
}

function extractOne(
  merged: Record<string, string>,
  sourceOf: Record<string, string>,
  dynPrefix: string,
): ParsedDatasource | null {
  const pick = (keys: string[]): { value: string; file: string } | null => {
    for (const k of keys) {
      if (!k) continue;
      if (merged[k] !== undefined && merged[k] !== '') {
        return { value: resolvePlaceholders(merged[k]), file: sourceOf[k] ?? '' };
      }
    }
    return null;
  };
  const urlHit = pick([
    'spring.datasource.url',
    'spring.datasource.druid.url',
    'spring.datasource.master.url',
    dynPrefix ? `${dynPrefix}url` : '',
  ]);
  if (!urlHit) return null;
  const url = urlHit.value.trim();
  if (!/^jdbc:(postgresql|mysql):/i.test(url)) return null;
  const userHit = pick([
    'spring.datasource.username',
    'spring.datasource.druid.username',
    'spring.datasource.master.username',
    dynPrefix ? `${dynPrefix}username` : '',
  ]);
  const passHit = pick([
    'spring.datasource.password',
    'spring.datasource.druid.password',
    'spring.datasource.master.password',
    dynPrefix ? `${dynPrefix}password` : '',
  ]);
  return {
    url,
    username: userHit?.value ?? '',
    password: passHit?.value ?? '',
    sourceFile: urlHit.file,
  };
}

/**
 * 解析全部数据库环境：按 application*.yml 的 profile（dev / prod / local ...）以及
 * dynamic-datasource 的命名数据源分组，每个环境一条配置，导入时可供选择。
 */
export function parseDatasourceEnvs(files: DatasourceConfigFile[]): ParsedDatasourceEnv[] {
  const candidates = files
    .filter((f) => isDatasourceConfigPath(f.path))
    .slice(0, 20)
    .map((f) => ({
      path: f.path,
      profile: profileOf(f.path),
      flat: isPropertiesFile(f.path) ? flattenProperties(f.content) : flattenYaml(f.content),
    }))
    .filter((c) => c.profile !== 'test');
  if (candidates.length === 0) return [];

  const base = candidates.filter((c) => !c.profile);
  const profiles = Array.from(new Set(candidates.filter((c) => c.profile).map((c) => c.profile)));
  let activeProfile = '';
  for (const c of base) {
    const act = c.flat['spring.profiles.active'];
    if (act) {
      activeProfile = act.split(',')[0].trim().toLowerCase();
      break;
    }
  }

  const ordered = activeProfile
    ? [activeProfile, ...profiles.filter((p) => p !== activeProfile), '']
    : ['', ...profiles];

  const out: ParsedDatasourceEnv[] = [];
  const seen = new Set<string>();
  for (const p of ordered) {
    if (p !== '' && !profiles.includes(p)) continue;
    const merged: Record<string, string> = {};
    const sourceOf: Record<string, string> = {};
    for (const c of base) {
      for (const [k, v] of Object.entries(c.flat)) {
        merged[k] = v;
        sourceOf[k] = c.path;
      }
    }
    if (p) {
      for (const c of candidates.filter((x) => x.profile === p)) {
        for (const [k, v] of Object.entries(c.flat)) {
          merged[k] = v;
          sourceOf[k] = c.path;
        }
      }
    }
    const dynPrefixes: string[] = [];
    for (const k of Object.keys(merged)) {
      const m = /^spring\.datasource\.dynamic\.datasource\.([^.]+)\.url$/.exec(k);
      if (m && merged[k]) dynPrefixes.push(`spring.datasource.dynamic.datasource.${m[1]}.`);
    }
    const label = p || '默认';
    if (dynPrefixes.length > 0) {
      const primary = (merged['spring.datasource.dynamic.primary'] ?? '').trim();
      const sorted = [...dynPrefixes].sort((a, b) => {
        const am = a.includes(`.${primary}.`) ? 0 : 1;
        const bm = b.includes(`.${primary}.`) ? 0 : 1;
        return am - bm;
      });
      for (const dp of sorted) {
        const dsName = dp.split('.')[4] ?? 'ds';
        const envName = p ? `${label}-${dsName}` : dsName;
        const hit = extractOne(merged, sourceOf, dp);
        if (hit && !seen.has(`${envName}|${hit.url}`)) {
          seen.add(`${envName}|${hit.url}`);
          out.push({ ...hit, name: envName });
        }
      }
    } else {
      const hit = extractOne(merged, sourceOf, '');
      if (hit && !seen.has(`${label}|${hit.url}`)) {
        seen.add(`${label}|${hit.url}`);
        out.push({ ...hit, name: label });
      }
    }
  }
  return out;
}

/** 掩码展示连接串中的密码 */
export function maskDbUrl(url: string): string {
  return url
    .replace(/(\/\/[^:/@]+):([^@]*)@/, '$1:***@')
    .replace(/([?&](?:password|passwd)=)[^&]*/gi, '$1***');
}

/** 调用后端接口读取数据库表清单（失败返回 ok=false，不抛异常） */
export async function inspectDatabase(
  cfg: { url: string; username?: string; password?: string; schema?: string },
  timeoutMs = 20000,
): Promise<DbInspectResp> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch('/api/v1/db/inspect', {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(cfg),
      signal: ctrl.signal,
    });
    const json = (await res.json().catch(() => null)) as
      | { code: number; message?: string; data?: DbInspectResp }
      | null;
    if (res.status === 401 || json?.code === 401) {
      if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('trace-auth-expired'));
      return { ok: false, tables: [], error: '登录已过期，请重新登录后重试' };
    }
    if (!res.ok || !json) {
      return { ok: false, tables: [], error: `数据库巡检接口请求失败（HTTP ${res.status}）` };
    }
    if (json.code !== 200 || !json.data) {
      return { ok: false, tables: [], error: json.message || '数据库巡检接口返回异常' };
    }
    return json.data;
  } catch (e) {
    const aborted = (e as Error)?.name === 'AbortError';
    return {
      ok: false,
      tables: [],
      error: aborted ? '连接数据库超时，请检查数据库地址与端口' : '无法访问后端服务（请确认后端已启动）',
    };
  } finally {
    clearTimeout(timer);
  }
}

/** 把巡检结果转成数据表档案 */
export function dataTablesFromInspect(resp: DbInspectResp, owner = ''): DataTableArchive[] {
  const db = resp.dbName || '';
  return (resp.tables ?? []).map((t) => ({
    name: t.name,
    desc: t.comment || `数据库表${db ? `（${db}）` : ''}`,
    module: '',
    owner,
    source: 'db' as const,
    columns: t.columns,
    fields: (t.fields ?? []).map((f) => ({
      name: f.name,
      type: f.type,
      desc: f.comment || '',
      primaryKey: f.primaryKey,
      nullable: f.nullable,
    })),
  }));
}

/** 构造可持久化的数据库配置 */
export function buildDbConfig(
  parsed: ParsedDatasource,
  resp?: DbInspectResp,
  note?: string,
): ProjectDbConfig {
  return {
    url: parsed.url,
    username: parsed.username,
    password: parsed.password,
    sourceFile: parsed.sourceFile,
    dbName: resp?.dbName,
    dbType: resp?.dbType,
    note,
    syncedAt: new Date().toISOString(),
  };
}
