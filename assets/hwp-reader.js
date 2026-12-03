/*
 * HWP(한글 5.0 바이너리) / HWPX(한글 XML) 파일에서 표의 칸(셀) 글자를 순서대로 꺼낸다.
 * 외부 라이브러리 없이 브라우저 기본 기능(DecompressionStream)만 사용한다.
 *
 *   const { format, cells } = await HwpReader.extract(arrayBuffer);
 *   // cells: ['대학명', '중앙대학교(서울)', '합불현황', ...]
 */
(function (global) {
  'use strict';

  class HwpError extends Error {}

  // 크롬은 압축 데이터 뒤에 남는 바이트가 있으면 오류를 내므로,
  // 그때까지 풀린 내용을 모아 두었다가 돌려준다.
  async function inflateRaw(bytes) {
    const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    const chunks = [];
    let total = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        total += value.length;
      }
    } catch (e) {
      if (!total) throw e;
    }
    const out = new Uint8Array(total);
    let p = 0;
    for (const c of chunks) { out.set(c, p); p += c.length; }
    return out;
  }

  function startsWith(bytes, sig) {
    if (bytes.length < sig.length) return false;
    for (let i = 0; i < sig.length; i++) if (bytes[i] !== sig[i]) return false;
    return true;
  }

  const OLE_SIG = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
  const ZIP_SIG = [0x50, 0x4b, 0x03, 0x04];

  function detectFormat(bytes) {
    if (startsWith(bytes, OLE_SIG)) return 'hwp';
    if (startsWith(bytes, ZIP_SIG)) return 'hwpx';
    return null;
  }

  /* ---------------- HWPX (zip + xml) ---------------- */

  async function readZip(bytes) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let eocd = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new HwpError('파일이 손상되었거나 한글 파일이 아닙니다.');
    const count = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    const entries = {};
    const dec = new TextDecoder('utf-8');
    for (let n = 0; n < count; n++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const method = dv.getUint16(p + 10, true);
      const csize = dv.getUint32(p + 20, true);
      const nameLen = dv.getUint16(p + 28, true);
      const extraLen = dv.getUint16(p + 30, true);
      const commentLen = dv.getUint16(p + 32, true);
      const local = dv.getUint32(p + 42, true);
      const name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));
      entries[name] = { method, csize, local };
      p += 46 + nameLen + extraLen + commentLen;
    }
    return {
      names: Object.keys(entries),
      async read(name) {
        const e = entries[name];
        if (!e) return null;
        const lNameLen = dv.getUint16(e.local + 26, true);
        const lExtraLen = dv.getUint16(e.local + 28, true);
        const start = e.local + 30 + lNameLen + lExtraLen;
        const data = bytes.subarray(start, start + e.csize);
        if (e.method === 0) return data;
        if (e.method === 8) return inflateRaw(data);
        throw new HwpError('지원하지 않는 압축 방식입니다.');
      },
    };
  }

  function decodeXmlEntities(s) {
    return s.replace(/&(#x[0-9a-f]+|#\d+|lt|gt|amp|quot|apos);/gi, (m, e) => {
      switch (e.toLowerCase()) {
        case 'lt': return '<';
        case 'gt': return '>';
        case 'amp': return '&';
        case 'quot': return '"';
        case 'apos': return "'";
      }
      if (e[1] === 'x' || e[1] === 'X') return String.fromCodePoint(parseInt(e.slice(2), 16));
      return String.fromCodePoint(parseInt(e.slice(1), 10));
    });
  }

  /** section XML 문자열에서 표 칸 글자를 문서 순서대로 뽑는다. */
  function cellsFromHwpxXml(xml, out) {
    const stack = [];
    let inT = false;
    const re = /<[^>]+>|[^<]+/g;
    let m;
    while ((m = re.exec(xml))) {
      const tok = m[0];
      if (tok[0] === '<') {
        if (tok[1] === '?' || tok[1] === '!') continue;
        const nm = /^<\/?\s*([\w:.-]+)/.exec(tok);
        if (!nm) continue;
        const name = nm[1].replace(/^.*:/, '');
        const closing = tok[1] === '/';
        const selfClosing = tok.endsWith('/>');
        if (name === 'tc') {
          if (closing) stack.pop();
          else if (!selfClosing) { out.push(''); stack.push(out.length - 1); }
        } else if (name === 't') {
          inT = !closing && !selfClosing;
        } else if (stack.length) {
          const top = stack[stack.length - 1];
          if (name === 'p' && closing) out[top] += '\n';
          else if (name === 'lineBreak') out[top] += '\n';
          else if (name === 'tab' && inT) out[top] += ' ';
        }
      } else if (inT && stack.length) {
        out[stack[stack.length - 1]] += decodeXmlEntities(tok);
      }
    }
  }

  async function extractHwpx(bytes) {
    const zip = await readZip(bytes);
    const mime = await zip.read('mimetype');
    if (!mime || !new TextDecoder().decode(mime).includes('hwp')) {
      throw new HwpError('한글(HWPX) 파일이 아닙니다.');
    }
    const sections = zip.names
      .filter((n) => /^Contents\/section\d+\.xml$/i.test(n))
      .sort((a, b) => parseInt(a.match(/\d+/)[0], 10) - parseInt(b.match(/\d+/)[0], 10));
    if (!sections.length) throw new HwpError('본문을 찾을 수 없습니다. 암호가 걸린 문서인지 확인해 주세요.');
    const cells = [];
    for (const name of sections) {
      const xml = new TextDecoder('utf-8').decode(await zip.read(name));
      cellsFromHwpxXml(xml, cells);
    }
    return cells;
  }

  /* ---------------- HWP 5.0 (OLE 복합 문서) ---------------- */

  function readCfb(bytes) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const ss = 1 << dv.getUint16(0x1e, true);
    const mss = 1 << dv.getUint16(0x20, true);
    const nFat = dv.getUint32(0x2c, true);
    const dir0 = dv.getUint32(0x30, true);
    const cutoff = dv.getUint32(0x38, true);
    const miniFat0 = dv.getUint32(0x3c, true);
    let difSec = dv.getUint32(0x44, true);
    const nDif = dv.getUint32(0x48, true);
    const END = 0xfffffffa;

    const secOff = (i) => (i + 1) * ss;
    const difat = [];
    for (let i = 0; i < 109; i++) difat.push(dv.getUint32(0x4c + i * 4, true));
    for (let k = 0; k < nDif && difSec < END; k++) {
      const o = secOff(difSec);
      for (let i = 0; i < ss / 4 - 1; i++) difat.push(dv.getUint32(o + i * 4, true));
      difSec = dv.getUint32(o + ss - 4, true);
    }
    const fat = [];
    for (const s of difat.slice(0, nFat)) {
      const o = secOff(s);
      for (let i = 0; i < ss / 4; i++) fat.push(dv.getUint32(o + i * 4, true));
    }
    const chain = (start, table) => {
      const out = [];
      const seen = new Set();
      for (let s = start; s < END; s = table[s]) {
        if (seen.has(s) || s >= table.length) throw new HwpError('파일이 손상되었습니다.');
        seen.add(s);
        out.push(s);
      }
      return out;
    };
    const readBig = (start, size) => {
      const out = new Uint8Array(size);
      let p = 0;
      for (const s of chain(start, fat)) {
        const n = Math.min(ss, size - p);
        if (n <= 0) break;
        out.set(bytes.subarray(secOff(s), secOff(s) + n), p);
        p += n;
      }
      return out;
    };
    const dirSecs = chain(dir0, fat);
    const dirBytes = new Uint8Array(dirSecs.length * ss);
    dirSecs.forEach((s, i) => dirBytes.set(bytes.subarray(secOff(s), secOff(s) + ss), i * ss));
    const ddv = new DataView(dirBytes.buffer);
    const ents = [];
    for (let o = 0; o + 128 <= dirBytes.length; o += 128) {
      const nameLen = ddv.getUint16(o + 64, true);
      let name = '';
      for (let i = 0; i < Math.max(0, nameLen - 2); i += 2) name += String.fromCharCode(ddv.getUint16(o + i, true));
      ents.push({
        name,
        left: ddv.getUint32(o + 68, true),
        right: ddv.getUint32(o + 72, true),
        child: ddv.getUint32(o + 76, true),
        start: ddv.getUint32(o + 116, true),
        size: ddv.getUint32(o + 120, true),
      });
    }
    const root = ents[0];
    const miniStream = readBig(root.start, root.size);
    const miniFat = [];
    if (miniFat0 < END) {
      for (const s of chain(miniFat0, fat)) {
        const o = secOff(s);
        for (let i = 0; i < ss / 4; i++) miniFat.push(dv.getUint32(o + i * 4, true));
      }
    }
    const readEntry = (e) => {
      if (e.size >= cutoff) return readBig(e.start, e.size);
      const out = new Uint8Array(e.size);
      let p = 0;
      for (const s of chain(e.start, miniFat)) {
        const n = Math.min(mss, e.size - p);
        if (n <= 0) break;
        out.set(miniStream.subarray(s * mss, s * mss + n), p);
        p += n;
      }
      return out;
    };
    const children = (idx) => {
      const out = {};
      const stack = [ents[idx].child];
      while (stack.length) {
        const i = stack.pop();
        if (i >= END || !ents[i]) continue;
        out[ents[i].name] = i;
        stack.push(ents[i].left, ents[i].right);
      }
      return out;
    };
    return { ents, readEntry, children };
  }

  const TAG_PARA_HEADER = 66;
  const TAG_PARA_TEXT = 67;
  const TAG_LIST_HEADER = 72;

  function paraText(rec) {
    const dv = new DataView(rec.buffer, rec.byteOffset, rec.byteLength);
    let s = '';
    for (let j = 0; j + 1 < rec.length; ) {
      const ch = dv.getUint16(j, true);
      if (ch < 32) {
        if (ch === 0 || ch === 10 || ch === 13 || (ch >= 24 && ch <= 31)) {
          if (ch === 10) s += '\n';
          j += 2;
        } else {
          if (ch === 9) s += ' ';
          j += 16; // 인라인/확장 컨트롤은 8글자(16바이트) 차지
        }
      } else {
        s += String.fromCharCode(ch);
        j += 2;
      }
    }
    return s;
  }

  function cellsFromHwpSection(data, out) {
    const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const stack = []; // { idx, level }
    let p = 0;
    while (p + 4 <= data.length) {
      const h = dv.getUint32(p, true);
      p += 4;
      const tag = h & 0x3ff;
      const level = (h >>> 10) & 0x3ff;
      let size = h >>> 20;
      if (size === 0xfff) { size = dv.getUint32(p, true); p += 4; }
      if (tag === TAG_LIST_HEADER) {
        while (stack.length && stack[stack.length - 1].level >= level) stack.pop();
        out.push('');
        stack.push({ idx: out.length - 1, level });
      } else if (tag === TAG_PARA_HEADER) {
        while (stack.length && stack[stack.length - 1].level > level) stack.pop();
        const top = stack[stack.length - 1];
        if (top && top.level === level && out[top.idx] !== '') out[top.idx] += '\n';
      } else if (tag === TAG_PARA_TEXT && stack.length) {
        out[stack[stack.length - 1].idx] += paraText(data.subarray(p, p + size));
      }
      p += size;
    }
  }

  async function extractHwp(bytes) {
    const cfb = readCfb(bytes);
    const top = cfb.children(0);
    if (top.FileHeader === undefined) throw new HwpError('한글(HWP) 파일이 아닙니다.');
    const header = cfb.readEntry(cfb.ents[top.FileHeader]);
    const sig = new TextDecoder('ascii').decode(header.subarray(0, 17));
    if (sig !== 'HWP Document File') throw new HwpError('한글(HWP) 파일이 아닙니다.');
    const props = new DataView(header.buffer, header.byteOffset).getUint32(36, true);
    if (props & 2) throw new HwpError('암호가 걸린 파일입니다. 암호를 해제하고 다시 저장해 주세요.');
    if (props & 4 || top.BodyText === undefined) {
      throw new HwpError('배포용 문서는 읽을 수 없습니다. 일반 문서로 다시 저장해 주세요.');
    }
    const compressed = (props & 1) === 1;
    const secs = Object.entries(cfb.children(top.BodyText))
      .filter(([n]) => /^Section\d+$/.test(n))
      .sort((a, b) => parseInt(a[0].slice(7), 10) - parseInt(b[0].slice(7), 10));
    const cells = [];
    for (const [, idx] of secs) {
      let data = cfb.readEntry(cfb.ents[idx]);
      if (compressed) data = await inflateRaw(data);
      cellsFromHwpSection(data, cells);
    }
    return cells;
  }

  /* ---------------- 공개 함수 ---------------- */

  async function extract(arrayBuffer) {
    const bytes = new Uint8Array(arrayBuffer);
    const format = detectFormat(bytes);
    if (!format) throw new HwpError('한글 파일(.hwp, .hwpx)이 아닙니다. 확장자만 바꾼 파일은 받을 수 없어요.');
    let cells;
    try {
      cells = format === 'hwp' ? await extractHwp(bytes) : await extractHwpx(bytes);
    } catch (e) {
      if (e instanceof HwpError) throw e;
      console.error(e);
      throw new HwpError('파일을 읽지 못했습니다. 한글에서 다시 저장한 뒤 제출해 주세요.');
    }
    return { format, cells: cells.map((c) => c.replace(/\r/g, '').trim()) };
  }

  global.HwpReader = { extract, detectFormat, HwpError };
})(typeof window !== 'undefined' ? window : globalThis);
