/**
 * 极简 SQLite 只读解析器（纯前端、无依赖）。
 * 用途：本地导入项目时读取 SVN 工作副本的 .svn/wc.db（SQLite 3 格式），提取每个文件的最后变更版本/作者/时间，
 * 按版本聚合成变更记录；不修改文件，也不上传内容。
 * 仅实现读取「普通表（rowid 表）」所需的 B-tree 遍历与记录解码（含溢出页、UTF-8/UTF-16 文本）。
 */

export type SqliteValue = string | number | Uint8Array | null;

function readVarint(bytes: Uint8Array, off: number): [number, number] {
  let v = 0;
  for (let i = 0; i < 8; i++) {
    const b = bytes[off + i];
    v = v * 128 + (b & 0x7f);
    if ((b & 0x80) === 0) return [v, off + i + 1];
  }
  // 第 9 字节使用全部 8 位
  v = v * 256 + bytes[off + 8];
  return [v, off + 9];
}

function decodeText(b: Uint8Array, encoding: number): string {
  try {
    if (encoding === 2) return new TextDecoder('utf-16le').decode(b);
    if (encoding === 3) return new TextDecoder('utf-16be').decode(b);
    return new TextDecoder('utf-8').decode(b);
  } catch {
    return '';
  }
}

function parseColumnNames(createSql: string): string[] {
  const open = createSql.indexOf('(');
  if (open < 0) return [];
  // 找到最外层括号内容
  let depth = 0;
  let close = -1;
  for (let i = open; i < createSql.length; i++) {
    if (createSql[i] === '(') depth++;
    else if (createSql[i] === ')') {
      depth--;
      if (depth === 0) {
        close = i;
        break;
      }
    }
  }
  if (close < 0) return [];
  const inner = createSql.slice(open + 1, close);
  const parts: string[] = [];
  let cur = '';
  let d = 0;
  let quote: string | null = null;
  for (const ch of inner) {
    if (quote) {
      cur += ch;
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      cur += ch;
    } else if (ch === '(') {
      d++;
      cur += ch;
    } else if (ch === ')') {
      d--;
      cur += ch;
    } else if (ch === ',' && d === 0) {
      parts.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) parts.push(cur);
  return parts
    .map((p) => p.trim())
    .filter((p) => p && !/^(PRIMARY|UNIQUE|CHECK|FOREIGN|CONSTRAINT)\b/i.test(p))
    .map((p) => {
      const m = /^["'`[]?([^"'`\]\s(]+)/.exec(p);
      return m ? m[1] : '';
    })
    .filter(Boolean);
}

/** 读取 SQLite 文件（Uint8Array）中某张表的全部行，返回列名 → 值 的对象数组 */
export function readSqliteTable(bytes: Uint8Array, tableName: string): Array<Record<string, SqliteValue>> {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 16));
  if (!head.startsWith('SQLite format 3')) throw new Error('不是有效的 SQLite 文件');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pageSize = dv.getUint16(16, false);
  if (pageSize === 1) pageSize = 65536;
  if (pageSize < 512) throw new Error('SQLite 页大小异常：' + pageSize);
  const reserved = bytes[20];
  const usable = pageSize - reserved;
  const encoding = dv.getUint32(56, false);

  const pageOff = (pgno: number) => (pgno - 1) * pageSize;

  const readPayload = (payloadSize: number, startOff: number): Uint8Array => {
    const X = usable - 35;
    const M = Math.floor(((usable - 12) * 32) / 255) - 23;
    let localSize: number;
    if (payloadSize <= X) localSize = payloadSize;
    else {
      const K = M + ((payloadSize - M) % (usable - 4));
      localSize = K <= X ? K : M;
    }
    const out = new Uint8Array(payloadSize);
    const takeLocal = Math.min(localSize, payloadSize);
    out.set(bytes.subarray(startOff, startOff + takeLocal), 0);
    let filled = takeLocal;
    if (filled < payloadSize) {
      let ovPg = dv.getUint32(startOff + localSize, false);
      let guard = 0;
      while (filled < payloadSize && ovPg > 0 && guard++ < 100000) {
        const o = pageOff(ovPg);
        const next = dv.getUint32(o, false);
        const take = Math.min(usable - 4, payloadSize - filled);
        out.set(bytes.subarray(o + 4, o + 4 + take), filled);
        filled += take;
        ovPg = next;
      }
    }
    return out;
  };

  const decodeRecord = (payload: Uint8Array): SqliteValue[] => {
    const pv = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
    const pVarint = (off: number): [number, number] => {
      let v = 0;
      for (let i = 0; i < 8; i++) {
        const b = payload[off + i];
        v = v * 128 + (b & 0x7f);
        if ((b & 0x80) === 0) return [v, off + i + 1];
      }
      v = v * 256 + payload[off + 8];
      return [v, off + 9];
    };
    const [hdrSize] = pVarint(0);
    const types: number[] = [];
    let p = pVarint(0)[1];
    while (p < hdrSize) {
      const [t, np] = pVarint(p);
      types.push(t);
      p = np;
    }
    let off = hdrSize;
    const vals: SqliteValue[] = [];
    for (const t of types) {
      if (t === 0 || t === 10 || t === 11) {
        vals.push(null);
      } else if (t >= 1 && t <= 6) {
        const len = [0, 1, 2, 3, 4, 6, 8][t];
        let v = 0;
        for (let i = 0; i < len; i++) v = v * 256 + payload[off + i];
        if (payload[off] & 0x80) v -= Math.pow(256, len);
        vals.push(v);
        off += len;
      } else if (t === 7) {
        vals.push(pv.getFloat64(off, false));
        off += 8;
      } else if (t === 8) {
        vals.push(0);
      } else if (t === 9) {
        vals.push(1);
      } else {
        const len = t % 2 === 0 ? (t - 12) / 2 : (t - 13) / 2;
        if (t % 2 === 0) {
          vals.push(payload.slice(off, off + len));
        } else {
          vals.push(decodeText(payload.subarray(off, off + len), encoding));
        }
        off += len;
      }
    }
    return vals;
  };

  const walk = (pgno: number, out: SqliteValue[][]): void => {
    if (pgno <= 0 || pageOff(pgno) >= bytes.length) return;
    const base = pageOff(pgno);
    const hdr = pgno === 1 ? base + 100 : base;
    const type = bytes[hdr];
    const nCells = dv.getUint16(hdr + 3, false);
    if (type === 0x05) {
      // 内部表页：左子页指针 + 最右子页指针
      const rightMost = dv.getUint32(hdr + 8, false);
      for (let i = 0; i < nCells; i++) {
        const ptr = dv.getUint16(hdr + 12 + i * 2, false);
        walk(dv.getUint32(base + ptr, false), out);
      }
      walk(rightMost, out);
    } else if (type === 0x0d) {
      // 叶子表页
      for (let i = 0; i < nCells; i++) {
        const ptr = dv.getUint16(hdr + 8 + i * 2, false);
        const cellOff = base + ptr;
        const [payloadSize, p1] = readVarint(bytes, cellOff);
        const [, p2] = readVarint(bytes, p1);
        out.push(decodeRecord(readPayload(payloadSize, p2)));
      }
    }
    // 其他页类型（索引页）不关心
  };

  const masterRows: SqliteValue[][] = [];
  walk(1, masterRows);
  let rootPage = 0;
  let createSql = '';
  for (const row of masterRows) {
    if (row[0] === 'table' && row[1] === tableName) {
      rootPage = Number(row[3] ?? 0);
      createSql = String(row[4] ?? '');
      break;
    }
  }
  if (!rootPage) throw new Error(`SQLite 中未找到表：${tableName}`);
  const cols = parseColumnNames(createSql);
  const rows: SqliteValue[][] = [];
  walk(rootPage, rows);
  return rows.map((r) => {
    const obj: Record<string, SqliteValue> = {};
    cols.forEach((c, i) => {
      obj[c] = r[i] ?? null;
    });
    return obj;
  });
}
