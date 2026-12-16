#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
从真实项目 water-kb-rag 源码生成完整档案数据（接口档案 + 变更记录）。

用法：
    python scripts/generate_rag_archive.py <water-kb-rag 路径> [输出文件]

默认输出：frontend/src/api/rag-archive.generated.ts
- 接口：解析 src/main/java/**/controller/*Controller.java 的类/方法映射注解、Javadoc、@Operation、@RequirePermission、参数列表
- 变更：读取 git log 全部提交（hash / 作者 / 时间 / 标题 / 正文 / 改动文件），按改动文件推断受影响接口
- 已被人工精选（mock.ts 中 curatedInterfaces / curatedChanges）的接口与提交会跳过，避免重复
"""
import io
import json
import os
import re
import subprocess
import sys

RAG = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else r'C:/Users/JOYLIN/WorkBuddy/2026-11-19-10-15-49/water-kb-rag')
OUT = os.path.abspath(sys.argv[2] if len(sys.argv) > 2 else 'frontend/src/api/rag-archive.generated.ts')
PROJECT_CODE = 'water-kb-rag'
OWNER = 'AI应用组'

# 人工精选的接口（method + path → interfaceId），扫描时跳过，避免重复
CURATED_APIS = {
    ('POST', '/api/chat/stream'): 'API-CHAT-001',
    ('POST', '/api/auth/login'): 'API-AUTH-001',
    ('POST', '/api/docs/upload'): 'API-DOC-001',
    ('GET', '/api/search/compare'): 'API-SEARCH-001',
    ('POST', '/api/models/{id}/test'): 'API-MODEL-001',
    ('POST', '/api/admin/orgs/migrations/replay'): 'API-ADMIN-001',
}
CURATED_CHANGE_HASHES = {'9cb8b8f', '80a1fcc', 'f745234', 'ffbd3b7', 'be57d92'}

# Controller → (模块名, 接口编号前缀)
CTRL_META = {
    'ChatController': ('问答模块', 'CHAT'),
    'ChatAttachmentController': ('问答模块', 'ATTACH'),
    'UserMemoryController': ('记忆模块', 'MEMORY'),
    'AuthController': ('认证模块', 'AUTH'),
    'DocumentController': ('文档模块', 'DOC'),
    'SearchController': ('检索模块', 'SEARCH'),
    'ModelController': ('模型模块', 'MODEL'),
    'AdminController': ('管理模块', 'ADMIN'),
    'AuditController': ('审计模块', 'AUDIT'),
    'OrgController': ('组织模块', 'ORG'),
    'PromptController': ('提示词模块', 'PROMPT'),
    'SqlToolController': ('SQL工具模块', 'SQLTOOL'),
    'UsageController': ('用量模块', 'USAGE'),
    'PersonalUsageController': ('用量模块', 'MYUSAGE'),
    'HealthController': ('健康检查', 'HEALTH'),
    'ConsolePageController': ('页面入口', 'PAGE'),
}

HTTP_MAP = {'Get': 'GET', 'Post': 'POST', 'Put': 'PUT', 'Delete': 'DELETE', 'Patch': 'PATCH'}

# 改动文件名 → 接口前缀（用于推断提交影响范围）
SERVICE_PREFIX_HINTS = [
    (r'^(Chat|Context|Conversation|Sse)', 'CHAT'),
    (r'^(Auth|Jwt|Login|Security)', 'AUTH'),
    (r'^(Doc|Document|Chunk|Ingest|Tika|Parse)', 'DOC'),
    (r'^(Search|Es|Hybrid|Embedding|Rerank|Citation)', 'SEARCH'),
    (r'^(Model|Llm|DashScope)', 'MODEL'),
    (r'^(Admin|Org|Perm|Role|User)', 'ADMIN'),
    (r'^(Audit|LoginLog)', 'AUDIT'),
    (r'^Prompt', 'PROMPT'),
    (r'^(SqlTool|SqlGuard)', 'SQLTOOL'),
    (r'^Usage', 'USAGE'),
    (r'^UserMemory', 'MEMORY'),
    (r'^Health', 'HEALTH'),
]


def read(path):
    return io.open(path, encoding='utf-8', errors='replace').read()


def git(*args):
    r = subprocess.run(['git', '-C', RAG] + list(args), capture_output=True)
    return r.stdout.decode('utf-8', errors='replace')


DIFF_MAX_CHARS = 8000
DIFF_RECENT_LIMIT = 25


DIFF_SKIP_FILES = ('package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', '.min.js', '.min.css', 'dist/', 'target/')


def commit_diff(short_hash, max_chars=DIFF_MAX_CHARS):
    """取某个提交的统一 diff 文本（unified=2，过滤锁文件/构建产物，截断到 max_chars），用于变更详情「代码对比」逐行展示。"""
    d = git('show', '--format=', '--no-color', '--unified=2', short_hash)
    d = d.strip('\n')
    if not d:
        return ''
    # 按文件拆分，去掉依赖锁文件与构建产物
    sections = re.split(r'(?m)^(?=diff --git )', d)
    kept = []
    for sec in sections:
        if not sec.strip():
            continue
        first = sec.splitlines()[0]
        if any(x in first for x in DIFF_SKIP_FILES):
            continue
        kept.append(sec)
    d = ''.join(kept).strip('\n')
    if not d:
        return ''
    if len(d) > max_chars:
        d = d[:max_chars] + '\n...（diff 过长已截断）'
    return d


def balanced(text, open_idx):
    """text[open_idx] == '('，返回括号内内容与右括号下标"""
    depth = 0
    in_str = False
    esc = False
    for i in range(open_idx, len(text)):
        ch = text[i]
        if in_str:
            if esc:
                esc = False
            elif ch == '\\':
                esc = True
            elif ch == '"':
                in_str = False
            continue
        if ch == '"':
            in_str = True
        elif ch == '(':
            depth += 1
        elif ch == ')':
            depth -= 1
            if depth == 0:
                return text[open_idx + 1:i], i
    return text[open_idx + 1:], len(text) - 1


def first_string(args):
    m = re.search(r'"([^"]*)"', args or '')
    return m.group(1) if m else ''


def clean_javadoc(raw):
    if not raw:
        return ''
    body = re.sub(r'^\s*/\*\*?', '', raw.strip())
    body = re.sub(r'\*/\s*$', '', body)
    lines = []
    for ln in body.splitlines():
        ln = re.sub(r'^\s*\*\s?', '', ln).strip()
        if not ln or ln.startswith('@'):
            continue
        lines.append(ln)
    return ' '.join(lines).strip()


def last_javadoc(seg):
    docs = re.findall(r'/\*\*.*?\*/', seg, flags=re.S)
    return clean_javadoc(docs[-1]) if docs else ''


def split_top(s):
    out, depth, cur, in_str = [], 0, [], False
    for ch in s:
        if ch == '"':
            in_str = not in_str
        if not in_str:
            if ch in '<(':
                depth += 1
            elif ch in '>)':
                depth = max(0, depth - 1)
            elif ch == ',' and depth == 0:
                out.append(''.join(cur).strip())
                cur = []
                continue
        cur.append(ch)
    if ''.join(cur).strip():
        out.append(''.join(cur).strip())
    return out


SKIP_PARAM_TYPES = {'HttpServletRequest', 'HttpServletResponse', 'HttpSession', 'Principal', 'Authentication', 'Model', 'ModelMap'}

SIMPLE_PARAM_TYPES = {
    'String', 'Object', 'Map', 'List', 'Set', 'Collection', 'MultipartFile', 'HttpServletRequest',
    'HttpServletResponse', 'HttpSession', 'Principal', 'Authentication', 'Model', 'ModelMap', 'JsonNode',
    'JSONObject', 'Long', 'Integer', 'Double', 'Float', 'Boolean', 'BigDecimal', 'Date', 'LocalDate',
    'LocalDateTime', 'int', 'long', 'double', 'float', 'boolean', 'short', 'byte', 'char',
}
DTO_NAME_RE = re.compile(r'(DTO|Dto|VO|Vo|Req|Request|Query|Param|Command|Body|Entity|Model|DO|PO|Form|Filter|Criteria|Item|Info|View)$')


def parse_java_class(src):
    """从 Java 类（DTO / Entity / VO）中提取字段，返回 (fields, parent)。
    支持普通 class（private/protected/public 字段 + Javadoc + @Schema/@ApiModelProperty）
    与 record（构造参数列表），并返回父类名（extends）供调用方合并继承字段。"""
    out = []
    m_rec = re.search(r'\brecord\s+(\w+)\s*\(', src)
    if m_rec:
        open_idx = m_rec.end() - 1
        header, _ = balanced(src, open_idx)
        for part in split_top(header):
            p = ' '.join(part.split())
            if not p:
                continue
            anns = ' '.join(re.findall(r'@\w+(?:\([^)]*\))?', p))
            stripped = re.sub(r'@\w+(?:\([^)]*\))?', ' ', p).strip()
            tokens = stripped.split()
            if len(tokens) < 2:
                continue
            ptype = ' '.join(tokens[:-1])
            name = tokens[-1]
            if not re.match(r'^[A-Za-z_$][\w$]*$', name):
                continue
            required = bool(re.search(r'@NotNull|@NotBlank|@NotEmpty|required\s*=\s*true', anns)) or ptype in (
                'int', 'long', 'double', 'float', 'boolean')
            dm = re.search(r'@(?:Schema|ApiModelProperty)\(\s*(?:description\s*=\s*)?"([^"]*)"', anns)
            out.append({'name': name, 'type': ptype, 'required': required,
                        'description': dm.group(1) if dm else '字段'})
            if len(out) >= 60:
                break
        if out:
            return out, None

    open_idx = src.find('{')
    if open_idx < 0:
        return out, None
    head = src[:open_idx]
    m_cls = re.search(r'\b(?:class|enum)\s+\w+(?:<[^>]*>)?\s+extends\s+([A-Za-z_$][\w$]*)', head)
    parent = m_cls.group(1) if m_cls else None
    body = src[open_idx + 1:]
    field_re = re.compile(
        r'(?:/\*\*([\s\S]*?)\*/\s*)?((?:@\w+(?:\([^)]*\))?\s*)*)(?:private|protected|public)\s+(?!static\b)'
        r'([\w<>\[\],.?\s]+?)\s+(\w+)\s*(?:=[^;]*)?;'
    )
    for m in field_re.finditer(body):
        doc = clean_javadoc('/**' + m.group(1) + '*/') if m.group(1) else ''
        anns = m.group(2) or ''
        ptype = ' '.join(m.group(3).split())
        name = m.group(4)
        if not name or name == 'serialVersionUID':
            continue
        if 'class' in ptype or 'interface' in ptype or len(ptype) > 40:
            continue
        required = bool(re.search(r'@NotNull|@NotBlank|@NotEmpty|required\s*=\s*true', anns)) or ptype in (
            'int', 'long', 'double', 'float', 'boolean', 'Integer', 'Long', 'Double', 'Boolean', 'BigDecimal')
        dm = re.search(r'@(?:Schema|ApiModelProperty)\(\s*(?:description\s*=\s*)?"([^"]*)"', anns)
        out.append({'name': name, 'type': ptype, 'required': required,
                    'description': dm.group(1) if dm else (doc or '字段')})
        if len(out) >= 60:
            break
    return out, parent


def extract_type_slices(src):
    """提取文件中所有类型定义（含 Controller 内嵌的 record/class），返回 [(类名, 源码片段)]。"""
    out = []
    for m in re.finditer(r'(?:(?:public|protected|private|static|final|abstract)\s+)*(class|record|enum)\s+(\w+)', src):
        kind, name = m.group(1), m.group(2)
        start = m.start()
        if kind == 'record':
            open_paren = src.find('(', m.end())
            if open_paren < 0:
                continue
            _, close_paren = balanced(src, open_paren)
            # record 可能带 { } 方法体
            rest = src[close_paren + 1:]
            bm = re.match(r'\s*\{', rest)
            if bm:
                brace_open = close_paren + 1 + bm.end() - 1
                depth, i = 0, brace_open
                while i < len(src):
                    if src[i] == '{':
                        depth += 1
                    elif src[i] == '}':
                        depth -= 1
                        if depth == 0:
                            break
                    i += 1
                out.append((name, src[start:i + 1]))
            else:
                out.append((name, src[start:close_paren + 1]))
        else:
            brace_open = src.find('{', m.end())
            if brace_open < 0:
                continue
            depth, i = 0, brace_open
            while i < len(src):
                if src[i] == '{':
                    depth += 1
                elif src[i] == '}':
                    depth -= 1
                    if depth == 0:
                        break
                i += 1
            out.append((name, src[start:i + 1]))
    return out


def collect_dto_classes():
    """扫描 src/main/java 下全部 .java，建立 类名 → {fields, parent} 索引（含内嵌 record/class）。"""
    classes = {}
    root = os.path.join(RAG, 'src/main/java')
    for dirpath, _dirs, files in os.walk(root):
        for fn in files:
            if not fn.endswith('.java'):
                continue
            src = read(os.path.join(dirpath, fn))
            for name, seg in extract_type_slices(src):
                fields, parent = parse_java_class(seg)
                if fields or parent:
                    classes[name] = {'fields': fields, 'parent': parent}
    return classes


def expand_dto_fields(type_name, dto_classes, seen=None):
    """展开 DTO 字段（含继承合并：父类字段在前、子类覆盖同名）。"""
    if seen is None:
        seen = set()
    if type_name in seen:
        return []
    seen.add(type_name)
    info = dto_classes.get(type_name)
    if not info:
        return []
    own = info['fields']
    parent = info.get('parent')
    if not parent:
        return own
    parent_fields = expand_dto_fields(parent, dto_classes, seen)
    own_names = {f['name'] for f in own}
    return [f for f in parent_fields if f['name'] not in own_names] + own


def parse_params(param_text, dto_fields=None):
    fields = []
    if not param_text.strip():
        return fields
    dto_fields = dto_fields or {}
    for raw in split_top(param_text):
        p = ' '.join(raw.split())
        if not p:
            continue
        kind = ''
        ann = ''
        if '@RequestBody' in p:
            kind, ann = '请求体', '@RequestBody'
        elif '@RequestPart' in p:
            kind, ann = '上传分片', '@RequestPart'
        elif '@PathVariable' in p:
            kind, ann = '路径参数', '@PathVariable'
        elif '@RequestHeader' in p:
            kind, ann = '请求头', '@RequestHeader'
        elif '@RequestParam' in p:
            kind, ann = '查询参数', '@RequestParam'
        elif '@RequestAttribute' in p:
            kind, ann = '请求属性', '@RequestAttribute'

        # 去掉注解后取类型与变量名
        stripped = re.sub(r'@\w+(?:\([^)]*\))?', ' ', p)
        stripped = re.sub(r'\bfinal\b', ' ', stripped)
        tokens = stripped.replace('...', '[]').split()
        if len(tokens) < 2:
            continue
        ptype = ' '.join(tokens[:-1]) if len(tokens) >= 2 else ''
        pname = tokens[-1]
        if ptype in SKIP_PARAM_TYPES:
            continue

        # 注解里显式指定的名字优先
        m = re.search(r'@(?:RequestParam|PathVariable|RequestPart|RequestHeader)\(\s*(?:name|value)\s*=\s*"([^"]+)"', p)
        if not m:
            m = re.search(r'@(?:RequestParam|PathVariable|RequestPart|RequestHeader)\("([^"]+)"', p)
        if m:
            pname = m.group(1)

        # 请求体 / 查询对象是自定义 DTO：展开成字段列表
        simple_type = re.sub(r'<.*>$', '', ptype)
        if simple_type in dto_fields:
            is_body = kind == '请求体'
            for f in dto_fields[simple_type]:
                own = f['description'].strip() if f['description'] and f['description'] != '字段' else ''
                fields.append({
                    'name': f['name'], 'type': f['type'],
                    'required': f['required'] if is_body else False,
                    'description': own or ('' if is_body else kind),
                })
            continue

        # 自定义对象（DTO / 实体）但未解析到字段定义：不要伪装成普通字段，明确标注为对象
        looks_like_dto = bool(re.match(r'^[A-Z]', simple_type)) and simple_type not in SIMPLE_PARAM_TYPES \
            and (bool(DTO_NAME_RE.search(simple_type)) or bool(kind))
        if looks_like_dto:
            kind_label = kind or '参数'
            required = bool(kind) and kind != '请求头'
            if re.search(r'required\s*=\s*false|defaultValue', p):
                required = False
            if kind == '请求体':
                required = True
            fields.append({
                'name': pname, 'type': ptype, 'required': required,
                'description': f'{kind_label}对象 {simple_type}（未在源码中找到该类字段定义）',
            })
            continue

        required = bool(kind) and kind not in ('请求头',)
        if re.search(r'required\s*=\s*false', p) or 'defaultValue' in p:
            required = False
        if kind == '请求体':
            required = True
        desc = f'{kind}（{ann}）' if kind else '方法参数'
        fields.append({'name': pname, 'type': ptype, 'required': required, 'description': desc})
    return fields


def parse_controller(path, dto_fields=None):
    src = read(path)
    ctrl = os.path.basename(path).replace('.java', '')
    module, prefix = CTRL_META.get(ctrl, ('其他模块', re.sub(r'Controller$', '', ctrl).upper()[:10]))

    cls_idx = src.find('public class')
    head = src[:cls_idx] if cls_idx > 0 else src[:0]
    class_path = ''
    m_all = list(re.finditer(r'@RequestMapping\s*\(', head))
    if m_all:
        inner, _ = balanced(head, m_all[-1].end() - 1)
        class_path = first_string(inner).rstrip('/')
    class_doc = last_javadoc(head)

    # 构造注入的依赖（private final Xxx yyy;）→ "调用了谁"
    calls = []
    for m in re.finditer(r'private\s+final\s+([A-Z]\w+)\s+\w+\s*;', src):
        t = m.group(1)
        if t not in calls:
            calls.append(t)
    calls = calls[:8]

    body = src[cls_idx:] if cls_idx > 0 else src
    methods = []
    ann_re = re.compile(r'@(Get|Post|Put|Delete|Patch|Request)Mapping\b')
    pos = 0
    prev_end = 0
    while True:
        m = ann_re.search(body, pos)
        if not m:
            break
        kind = m.group(1)
        end = m.end()
        args = ''
        rest = body[end:]
        mm = re.match(r'\s*\(', rest)
        if mm:
            inner, close_idx = balanced(body, end + mm.end() - 1)
            args = inner
            end = close_idx + 1
        # 向前找方法声明
        decl = re.compile(r'(?:public|protected|private)\s+(?:static\s+)?(?:final\s+)?[\w<>\[\],.? ]+?\s+(\w+)\s*\(')
        dm = decl.search(body, end)
        if not dm:
            pos = end
            continue
        seg = body[end:dm.start()]
        # 若段内还有下一个 Mapping 注解，说明当前是类级/无方法，跳过
        if ann_re.search(seg):
            pos = dm.start()
            continue
        # 映射注解之前的注解块（Javadoc / @Operation / @RequirePermission 通常写在 Mapping 前面）
        pre_start = max(body.rfind('}', prev_end, m.start()), body.rfind(';', prev_end, m.start())) + 1
        pre = body[pre_start:m.start()]
        ann_block = pre + '\n' + seg
        sig_open = body.find('(', dm.end() - 1)
        param_text, sig_close = balanced(body, sig_open)

        method = HTTP_MAP.get(kind, '')
        if kind == 'Request':
            mm2 = re.search(r'RequestMethod\.(GET|POST|PUT|DELETE|PATCH)', args)
            method = mm2.group(1) if mm2 else 'GET'
        if not method:
            pos = sig_close
            continue

        sub = first_string(args) if kind != 'Request' or 'value' in args or '"' in args else ''
        if kind == 'Request':
            # @RequestMapping({"/a.html", ...}) 取第一个路径
            sub = first_string(args)
        full_path = (class_path + '/' + sub.lstrip('/')) if sub else class_path
        full_path = re.sub(r'/+', '/', full_path) or '/'

        op = re.search(r'@Operation\(\s*summary\s*=\s*"([^"]*)"', ann_block)
        perm = re.search(r'@RequirePermission\(([^)]*)\)', ann_block)
        doc = last_javadoc(ann_block)

        name = (op.group(1).strip() if op else '') or doc.split('。')[0].strip() or dm.group(1)
        name = re.sub(r'[。.]+$', '', name)[:60]

        summary_bits = []
        if doc:
            summary_bits.append(doc)
        elif op and op.group(1).strip():
            summary_bits.append(op.group(1).strip())
        else:
            summary_bits.append(f'{ctrl} 的 {dm.group(1)} 接口')
        summary = summary_bits[0][:300]

        rule_bits = []
        if doc and doc != name:
            rule_bits.append(doc)
        if perm:
            rule_bits.append(f'权限：{perm.group(1).strip()}')
        fields = parse_params(param_text, dto_fields)
        if fields:
            rule_bits.append('参数：' + '、'.join(f"{f['name']}（{'必填' if f['required'] else '选填'}）" for f in fields))
        detail = '；'.join(rule_bits) if rule_bits else '源码未附 Javadoc，规则待补充'

        methods.append({
            'controller': ctrl, 'method': method, 'path': full_path,
            'name': name, 'summary': summary, 'detail': detail,
            'fields': fields, 'calls': calls, 'module': module, 'prefix': prefix,
            'classDoc': class_doc,
        })
        prev_end = sig_close
        pos = sig_close
    return methods


def classify_text(s):
    if re.search(r'^(fix|hotfix)|修复|根治|纠正|修[正改]|报错|异常|失败|崩溃|错位|裁切|下沉|不生效|失效|不再|避免', s, flags=re.I):
        return '修复'
    if re.search(r'新增|实现|支持|增加|添加|接入|引入|扩展', s):
        return '新增'
    if re.search(r'删除|移除|下线|去掉|撤掉|清理', s):
        return '删除'
    if re.search(r'重构|改造|重做|改用|换成|迁移|拆分|抽取|抽象|统一|升级', s):
        return '重构'
    if re.search(r'配置|部署|docker|compose|ci|脚本|依赖|环境变量|镜像', s, flags=re.I):
        return '配置'
    return ''


def classify_change(subject, body):
    # 先按提交标题判断（最准确），判断不出再看正文
    t = classify_text(subject)
    if t:
        return t
    if body:
        t = classify_text(body[:200])
        if t:
            return t
    return '修改'


def scan_frontend_pages(interfaces):
    """扫描 frontend-react 的 React Router 路由与 API 封装，生成前端页面档案。
    内置样例早期生成时该目录还不存在，导致档案里 frontendPages 为 0。"""
    app = None
    rel_prefix = ''
    for rel in ('frontend-react/src/App.tsx', 'frontend/src/App.tsx', 'src/App.tsx'):
        p = os.path.join(RAG, rel)
        if os.path.isfile(p):
            app, rel_prefix = p, rel
            break
    if not app:
        return []
    src = read(app)
    imports = {}
    for m in re.finditer(r"import\s+([A-Za-z_$][\w$]*)\s+from\s+['\"](\.[^'\"]+)['\"]", src):
        imports[m.group(1)] = m.group(2)

    pages, seen = [], set()
    for m in re.finditer(r"<Route\s+path=['\"]([^'\"]+)['\"][^>]*?element=\{<([^>\s]+)", src):
        raw_path, comp = m.group(1), m.group(2).split('.')[0]
        tail = src[m.end():m.end() + 200]
        inner = re.search(r"<\s*([A-Z][A-Za-z0-9_]*)", tail)
        if comp == 'WithShell' and inner:
            comp = inner.group(1)
        if comp not in imports:
            continue
        base = os.path.normpath(os.path.join(os.path.dirname(app), imports[comp]))
        src_file = ''
        for ext in ('.tsx', '.ts', '/index.tsx', '/index.ts'):
            if os.path.isfile(base + ext):
                src_file = os.path.relpath(base + ext, RAG).replace(os.sep, '/')
                break
        path = raw_path if raw_path.startswith('/') else '/' + raw_path
        if path in seen:
            continue
        seen.add(path)
        pages.append({
            'path': path,
            'name': re.sub(r'Page$', '', comp),
            'sourceFile': src_file or app.replace(RAG + os.sep, '').replace(os.sep, '/'),
            'apis': [],
        })
    if not pages:
        return []

    # API 调用：从 api/*.ts 提取路径与方法，按前缀归类到页面，并尽量匹配已有接口编号
    api_src = ''
    for name in ('index.ts', 'auth.ts'):
        p = os.path.join(RAG, rel_prefix.rsplit('/', 1)[0], 'api', name)
        if os.path.isfile(p):
            api_src += read(p) + '\n'
    norm = lambda s: re.sub(r'[^a-zA-Z0-9/_]', '', s.replace('${', '{').replace('}', '')).replace('//', '/')
    by_path = {}
    for it in interfaces:
        by_path.setdefault(norm(it.get('path', '')), it.get('interfaceId', ''))
    for (method, path), iid in CURATED_APIS.items():
        by_path.setdefault(norm(path), iid)
    calls = []
    for m in re.finditer(r"http\.(get|post|put|delete)\w*(?:<[^>]*>)?\(\s*[`'\"]([^`'\"]+)", api_src):
        calls.append((m.group(1).upper(), m.group(2)))
    for m in re.finditer(r"fetch\(\s*['\"]([^'\"]+)['\"]", api_src):
        calls.append(('GET', m.group(1)))
    # fetch('/api/chat/stream') 的 method 在 body 里，显式修正为 POST
    calls = [('POST' if p == '/api/chat/stream' else meth, p) for meth, p in calls]

    def target_pages(path):
        if path.startswith('/api/chat') or path.startswith('/api/auth') and 'login' not in path:
            return ['/index.html']
        if path.startswith('/api/docs'):
            return ['/manage.html']
        if path.startswith('/api/search'):
            return ['/search.html']
        if path.startswith('/api/auth'):
            return ['/login.html', '/settings.html']
        if path.startswith('/api/admin') or path.startswith('/api/org') or path.startswith('/api/perm') or path.startswith('/api/role'):
            return [p['path'] for p in pages if p['path'].endswith('.html') and p['path'] not in ('/index.html', '/login.html')]
        if path.startswith('/api/models') or path.startswith('/api/prompts') or path.startswith('/api/usage') or path.startswith('/api/audit'):
            return ['/settings.html', '/usage.html']
        return ['/index.html']

    for fp in pages:
        seen_call = set()
        for meth, path in calls:
            if fp['path'] not in target_pages(path):
                continue
            clean = path.split('?')[0]
            key = (meth, clean)
            if key in seen_call:
                continue
            seen_call.add(key)
            fp['apis'].append({
                'method': meth,
                'path': clean,
                'interfaceId': by_path.get(norm(clean), ''),
                'sourceFile': rel_prefix.rsplit('/', 1)[0] + '/api/index.ts',
                'name': re.sub(r'\$\{[^}]+\}', 'id', clean).rsplit('/', 1)[-1],
            })
        fp['apis'] = fp['apis'][:12]
    return pages


def main():
    ctrl_files = sorted(
        [p for p in os.listdir(os.path.join(RAG, 'src/main/java/com/joylin/waterkb/controller')) if p.endswith('Controller.java')]
    )
    ctrl_dir = os.path.join(RAG, 'src/main/java/com/joylin/waterkb/controller')

    # 每个 Controller 最后一次提交时间（真实 updatedAt）
    last_dates = {}
    for f in ctrl_files:
        d = git('log', '-1', '--format=%ad', '--date=format:%Y-%m-%dT%H:%M:%S', '--', 'src/main/java/com/joylin/waterkb/controller/' + f).strip()
        last_dates[f] = d or '2026-12-15T00:00:00'

    used_ids = set(CURATED_APIS.values())
    counters = {}
    interfaces = []
    prefix_api_map = {}

    dto_classes = collect_dto_classes()
    dto_fields = {}
    for cls_name in dto_classes:
        fs = expand_dto_fields(cls_name, dto_classes, set())
        if fs:
            dto_fields[cls_name] = fs
    print(f'dto_classes={len(dto_classes)} expanded={len(dto_fields)}')

    for f in ctrl_files:
        eps = parse_controller(os.path.join(ctrl_dir, f), dto_fields)
        for ep in eps:
            key = (ep['method'], ep['path'])
            if key in CURATED_APIS:
                prefix_api_map.setdefault(ep['prefix'], []).append(CURATED_APIS[key])
                continue
            prefix = ep['prefix']
            n = counters.get(prefix, 0)
            while True:
                n += 1
                iid = f'API-{prefix}-{n:03d}'
                if iid not in used_ids:
                    break
            counters[prefix] = n
            used_ids.add(iid)
            prefix_api_map.setdefault(prefix, []).append(iid)
            interfaces.append({
                'id': 100 + len(interfaces),
                'projectCode': PROJECT_CODE,
                'interfaceId': iid,
                'name': ep['name'],
                'path': ep['path'],
                'method': ep['method'],
                'module': ep['module'],
                'summary': ep['summary'],
                'detailRules': ep['detail'],
                'calls': ep['calls'],
                'calledBy': [],
                'relatedTables': [],
                'fields': ep['fields'],
                'owner': OWNER,
                'status': '使用中',
                'updatedAt': last_dates.get(f, '2026-12-15T00:00:00'),
                'sourceFile': f'src/main/java/com/joylin/waterkb/controller/{f}',
            })

    # ---------- 变更记录：全部 git 提交 ----------
    raw = git('log', '--pretty=format:%H%x1f%h%x1f%an%x1f%ad%x1f%s%x1f%b%x1e', '--date=format:%Y-%m-%dT%H:%M:%S')
    files_raw = git('log', '--pretty=format:%x1e%h', '--name-only')
    files_map = {}
    for rec in files_raw.split('\x1e'):
        if not rec.strip():
            continue
        lines = [l.strip() for l in rec.strip().splitlines() if l.strip()]
        if not lines:
            continue
        files_map[lines[0]] = lines[1:]

    commits = []
    for rec in raw.split('\x1e'):
        rec = rec.strip('\n')
        if not rec.strip():
            continue
        parts = rec.split('\x1f')
        if len(parts) < 6:
            continue
        full, short, author, adate, subject = parts[0], parts[1], parts[2], parts[3], parts[4]
        body = parts[5].strip() if len(parts) > 5 else ''
        commits.append({'full': full, 'short': short, 'author': author, 'date': adate, 'subject': subject, 'body': body})

    changes = []
    scanned_index = 0
    for c in commits:
        if any(c['short'].startswith(h) or h.startswith(c['short']) for h in CURATED_CHANGE_HASHES):
            continue
        changed = files_map.get(c['short'], [])
        apis = []
        for fp in changed:
            mm = re.search(r'controller/(\w+)Controller\.java$', fp)
            if mm:
                for iid in prefix_api_map.get(CTRL_META.get(mm.group(1) + 'Controller', ('', ''))[1], []):
                    if iid not in apis:
                        apis.append(iid)
        if not apis:
            # 没有直接改 Controller 时，按改动的 service / 前端页面文件名推断受影响模块的接口
            guessed = set()
            for fp in changed:
                base = os.path.basename(fp)
                for pat, pref in SERVICE_PREFIX_HINTS:
                    if re.search(pat, base, flags=re.I):
                        guessed.add(pref)
            for pref in sorted(guessed):
                for iid in prefix_api_map.get(pref, [])[:4]:
                    if iid not in apis:
                        apis.append(iid)
        apis = apis[:8]
        breaking = bool(re.search(r'BREAKING|不兼容|破坏性', c['subject'] + ' ' + c['body']))
        notes = ''
        if changed:
            names = [os.path.basename(x) for x in changed]
            notes = f'改动 {len(changed)} 个文件：' + '、'.join(names[:4]) + (' 等' if len(names) > 4 else '')
        changes.append({
            'id': 1000 + len(changes),
            'projectCode': PROJECT_CODE,
            'changeNo': f"CHG-{c['short']}",
            'summary': c['subject'][:200],
            'changeType': classify_change(c['subject'], c['body']),
            'reason': (c['body'][:600] if c['body'] else c['subject']),
            'source': 'git 提交自动采集',
            'requester': c['author'],
            'author': c['author'],
            'reviewer': '',
            'commitHash': c['short'],
            'branch': 'main',
            'affectedApis': apis,
            'affectedPages': [],
            'breaking': breaking,
            'notes': notes,
            'status': '已发布',
            'version': 'main',
            'createdAt': c['date'],
            'publishedAt': c['date'],
            'changedFiles': changed[:40],
        })
        # 最近若干提交附带逐行 diff（旧提交只保留文件清单，避免前端包体积过大）
        if scanned_index < DIFF_RECENT_LIMIT:
            d = commit_diff(c['short'])
            if d:
                changes[-1]['diff'] = d
        scanned_index += 1

    frontend_pages = scan_frontend_pages(interfaces)
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with io.open(OUT, 'w', encoding='utf-8', newline='\n') as f:
        f.write('/**\n')
        f.write(' * 自动生成文件，请勿手工编辑。\n')
        f.write(' * 生成脚本：scripts/generate_rag_archive.py\n')
        f.write(f' * 数据来源：water-kb-rag 源码（16 个 Controller）与 git 历史（{len(commits)} 条提交）\n')
        f.write(' * 已排除 mock.ts 中人工精选的接口与提交，避免重复。\n')
        f.write(' */\n')
        f.write("import type { ChangeRecord, FrontendPageArchive, InterfaceArchive } from '@/types';\n\n")
        f.write(f'export const scannedInterfaces: InterfaceArchive[] = {json.dumps(interfaces, ensure_ascii=False, indent=2)};\n\n')
        f.write(f'export const scannedChanges: ChangeRecord[] = {json.dumps(changes, ensure_ascii=False, indent=2)};\n\n')
        f.write(f'export const scannedFrontendPages: FrontendPageArchive[] = {json.dumps(frontend_pages, ensure_ascii=False, indent=2)};\n\n')
        # 人工精选提交的逐行 diff（供 mock.ts 的 curatedChanges 合并）
        curated_diffs = {}
        for h in CURATED_CHANGE_HASHES:
            d = commit_diff(h)
            if d:
                curated_diffs[h] = d
        f.write(f'export const curatedCommitDiffs: Record<string, string> = {json.dumps(curated_diffs, ensure_ascii=False, indent=2)};\n')

    print(f'controllers={len(ctrl_files)} scannedInterfaces={len(interfaces)} scannedChanges={len(changes)} frontendPages={len(frontend_pages)} commits={len(commits)}')
    print('total interfaces =', len(interfaces) + len(CURATED_APIS), 'total changes =', len(changes) + len(CURATED_CHANGE_HASHES))


if __name__ == '__main__':
    main()
