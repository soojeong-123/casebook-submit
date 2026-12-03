/*
 * 서버(Apps Script)와 통신. API_URL이 없거나 주소에 ?demo 가 붙으면
 * 이 브라우저의 localStorage만 쓰는 체험 모드로 동작한다.
 */
(function () {
  'use strict';
  // 미리보기 창처럼 브라우저 저장소를 막아 둔 환경에서도 멈추지 않도록, 실패하면 메모리에 보관한다.
  const memory = {};
  function makeStore(kind) {
    const area = () => { try { return window[kind]; } catch (e) { return null; } };
    return {
      get(k) { try { const a = area(); if (a) return a.getItem(k); } catch (e) { /* 막힘 */ } return k in memory ? memory[k] : null; },
      set(k, v) { memory[k] = String(v); try { const a = area(); if (a) a.setItem(k, v); } catch (e) { /* 막힘 */ } },
      remove(k) { delete memory[k]; try { const a = area(); if (a) a.removeItem(k); } catch (e) { /* 막힘 */ } },
    };
  }
  window.safeLocal = makeStore('localStorage');
  window.safeSession = makeStore('sessionStorage');

  const cfg = window.APP_CONFIG || {};
  // 화면이 요구하는 최소 서버 버전 (apps-script/Code.gs 의 SERVER_VERSION)
  const REQUIRED_SERVER_VERSION = 2;

  /* 어느 반 서버에 연결할지는 주소의 ?s=<웹 앱 배포 ID> 가 정한다. */
  const params = new URLSearchParams(location.search);
  const isDemo = params.has('demo');
  /** 웹 앱 주소나 배포 ID에서 배포 ID만 꺼낸다. (구글 Apps Script 주소만 허용) */
  function parseServerId(text) {
    text = String(text || '').trim();
    const m = /script\.google\.com\/(?:a\/macros\/[^/]+|macros)\/s\/([\w-]{20,})\/(?:exec|dev)/.exec(text) || /^(AKfyc[\w-]{20,})$/.exec(text);
    return m ? m[1] : '';
  }
  const serverId = isDemo ? '' : parseServerId(params.get('s') || cfg.SERVER_ID || '');
  const apiUrl = serverId ? `https://script.google.com/macros/s/${serverId}/exec` : '';
  /** 같은 반을 유지한 채 다른 페이지 주소 만들기 */
  function pageUrl(page, id) {
    const u = new URL(page, location.href);
    u.search = '';
    if (isDemo) u.searchParams.set('demo', '');
    else if (id || serverId) u.searchParams.set('s', id || serverId);
    return u.href.replace('demo=', 'demo');
  }

  async function remote(method, body) {
    if (!apiUrl) throw new Error('연결된 반이 없어요. 담임 선생님께 받은 링크로 들어와 주세요.');
    let res;
    try {
      res = method === 'GET'
        ? await fetch(apiUrl + '?action=status&t=' + Date.now())
        // Content-Type을 지정하지 않아야(text/plain) 브라우저가 사전 요청 없이 보낸다.
        : await fetch(apiUrl, { method: 'POST', body: JSON.stringify(body) });
    } catch (e) {
      throw new Error('서버에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.');
    }
    if (!res.ok) throw new Error('서버 응답 오류 (' + res.status + ')');
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || '알 수 없는 오류');
    return data;
  }

  /* ---------------- 체험 모드 ---------------- */
  const Demo = (function () {
    const KEY = 'casebook-demo-v2';
    const TYPES = { hakjong: '학종사례', foreign: '외국인전형사례', interview: '면접후기' };
    const MULTI = { interview: true };
    function seed() {
      const names = ['김하늘', '이도윤', '박서연', '최지호', '정유나', '강민재', '조은서', '윤태오'];
      const students = names.map((n, i) => ({
        id: String(30101 + i), name: n,
        targets: { hakjong: i % 3 !== 2, foreign: i === 2 || i === 5, interview: i < 6 },
      }));
      const now = Date.now();
      return {
        settings: {
          title: '2027학년도 대입 사례집 제출 (체험)', deadline: String(now + 7 * 864e5),
          minQA: '2', forbiddenWords: '', folderRoot: 'demo-folder', folder_hakjong: '', folder_foreign: '', folder_interview: '',
        },
        students,
        submissions: [
          { subId: 'd1', time: now - 3600e3, studentId: '30101', name: '김하늘', type: 'hakjong', fileName: '30101_김하늘_학종사례.hwpx', fileId: 'x', univ: '가나대학교', dept: '물리학과(9)', warnings: '' },
          { subId: 'd2', time: now - 7200e3, studentId: '30101', name: '김하늘', type: 'interview', fileName: '30101_김하늘_면접후기_가나대학교_1.hwp', fileId: 'x', univ: '가나대학교', dept: '물리학과', warnings: '' },
          { subId: 'd3', time: now - 5000e3, studentId: '30101', name: '김하늘', type: 'interview', fileName: '30101_김하늘_면접후기_다라대학교_2.hwp', fileId: 'x', univ: '다라대학교', dept: '천문학과', warnings: "'알아두면 좋은 팁' 칸이 비어 있어요." },
          { subId: 'd4', time: now - 9000e3, studentId: '30103', name: '박서연', type: 'foreign', fileName: '30103_박서연_외국인전형사례.hwpx', fileId: 'x', univ: '마바대학교', dept: '경영학과', warnings: '' },
        ],
      };
    }
    const load = () => { try { return JSON.parse(safeLocal.get(KEY)) || seed(); } catch (e) { return seed(); } };
    const save = (db) => safeLocal.set(KEY, JSON.stringify(db));
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const pub = (s) => ({
      title: s.title, deadline: s.deadline ? Number(s.deadline) : null,
      minQA: Number(s.minQA) || 2, forbiddenWords: s.forbiddenWords.split(',').map((w) => w.trim()).filter(Boolean),
      folderReady: !!(s.folderRoot || (s.folder_hakjong && s.folder_foreign && s.folder_interview)),
      version: REQUIRED_SERVER_VERSION,
      templates: Object.fromEntries(Object.keys(TYPES).map((t) => [t, (tpl()[t] || {}).fileName || null])),
    });
    // 체험 모드 양식 파일은 따로 보관 (용량이 커서)
    const TPL_KEY = 'casebook-demo-tpl';
    const tpl = () => { try { return JSON.parse(safeLocal.get(TPL_KEY)) || {}; } catch (e) { return {}; } };

    async function handle(method, b) {
      await wait(350);
      const db = load();
      if (method === 'GET') {
        return {
          ok: true, now: Date.now(), settings: pub(db.settings),
          students: db.students.map((st) => {
            const status = {};
            for (const t of Object.keys(TYPES)) {
              const l = db.submissions.filter((s) => s.studentId === st.id && s.type === t);
              status[t] = { count: l.length, last: l.length ? Math.max(...l.map((s) => s.time)) : null };
            }
            return { id: st.id, name: maskName(st.name), targets: st.targets, status };
          }),
          needsPassword: false,
        };
      }
      if (b.action === 'template') {
        const x = tpl()[b.type];
        if (!x) throw new Error('선생님이 아직 이 양식을 올리지 않았어요.');
        return { ok: true, fileName: x.fileName, data: x.data };
      }
      if (b.action === 'submit') {
        const s = db.settings;
        if (s.deadline && Date.now() > Number(s.deadline)) throw new Error('제출 마감 시간이 지났습니다. 선생님께 문의하세요.');
        const st = db.students.find((x) => x.id === b.studentId);
        if (!st) throw new Error('명렬표에 없는 학번입니다.');
        if (!pub(s).folderReady) throw new Error('선생님이 아직 저장 폴더를 지정하지 않았어요. 선생님께 알려 주세요.');
        const ext = (/\.(hwpx?)$/i.exec(b.fileName) || [])[1];
        if (!ext) throw new Error('한글 파일(.hwp, .hwpx)만 제출할 수 있어요.');
        const existing = db.submissions.filter((x) => x.studentId === st.id && x.type === b.type);
        let name = `${st.id}_${st.name}_${TYPES[b.type]}`;
        if (MULTI[b.type]) name += `_${(b.check && b.check.univ) || '대학명없음'}_${existing.length + 1}`;
        name += '.' + ext.toLowerCase();
        if (!MULTI[b.type]) db.submissions = db.submissions.filter((x) => !(x.studentId === st.id && x.type === b.type));
        db.submissions.push({
          subId: Math.random().toString(16).slice(2, 10), time: Date.now(), studentId: st.id, name: st.name, type: b.type,
          fileName: name, fileId: 'x', univ: (b.check && b.check.univ) || '', dept: (b.check && b.check.dept) || '',
          warnings: ((b.check && b.check.warnings) || []).join('\n'),
        });
        save(db);
        return { ok: true, fileName: name, replaced: !MULTI[b.type] && existing.length > 0 };
      }
      if (b.password !== 'demo') { await wait(800); throw new Error('비밀번호가 틀렸습니다. (체험 모드 비밀번호: demo)'); }
      switch (b.action) {
        case 'login': return { ok: true };
        case 'changePassword': throw new Error('체험 모드에서는 비밀번호를 바꿀 수 없어요.');
        case 'adminData': {
          const s = db.settings;
          const folders = {};
          for (const k of ['folderRoot', 'folder_hakjong', 'folder_foreign', 'folder_interview']) {
            if (s[k]) folders[k] = { id: s[k], name: '체험용 폴더', url: '' };
          }
          return {
            ok: true, settings: Object.assign(pub(s), { forbiddenWordsText: s.forbiddenWords }), folders,
            students: db.students, sheetUrl: '',
            submissions: db.submissions.map((x) => Object.assign({}, x, { url: '' })),
          };
        }
        case 'saveRoster': {
          const old = new Map(db.students.map((s) => [s.id, s]));
          const seen = new Set();
          const rows = (b.rows || []).filter((r) => r.id && r.name && !seen.has(r.id) && seen.add(r.id));
          if (!rows.length) throw new Error('명렬표에 학생이 없어요. 학번과 이름을 확인해 주세요.');
          db.students = rows.sort((a, c) => a.id.localeCompare(c.id, 'ko', { numeric: true })).map((r) => {
            const o = old.get(r.id);
            return { id: r.id, name: r.name, targets: o ? o.targets : { hakjong: false, foreign: false, interview: false } };
          });
          save(db);
          return { ok: true, count: db.students.length };
        }
        case 'saveTargets':
          db.students.forEach((s) => { if (b.targets[s.id]) s.targets = b.targets[s.id]; });
          save(db);
          return { ok: true };
        case 'saveSettings': {
          const inp = b.settings;
          for (const k of ['title', 'deadline', 'minQA', 'forbiddenWords']) if (k in inp) db.settings[k] = String(inp[k] == null ? '' : inp[k]);
          for (const k of ['folderRoot', 'folder_hakjong', 'folder_foreign', 'folder_interview']) {
            if (!(k in inp)) continue;
            const v = String(inp[k] || '').trim();
            if (v && !/\/folders\/[\w-]{10,}|^[\w-]{10,}$/.test(v)) throw new Error('드라이브 폴더 링크가 올바르지 않아요: ' + v);
            db.settings[k] = v ? 'demo-folder' : '';
          }
          save(db);
          return { ok: true };
        }
        case 'uploadTemplate': {
          if (!/\.hwpx?$/i.test(b.fileName || '')) throw new Error('한글 파일(.hwp, .hwpx)만 올릴 수 있어요.');
          if (!pub(db.settings).folderReady) throw new Error('저장 폴더를 먼저 지정해 주세요.');
          const all = tpl();
          all[b.type] = { fileName: b.fileName, data: b.data };
          safeLocal.set(TPL_KEY, JSON.stringify(all));
          return { ok: true, fileName: b.fileName };
        }
        case 'deleteTemplate': {
          const all = tpl();
          delete all[b.type];
          safeLocal.set(TPL_KEY, JSON.stringify(all));
          return { ok: true };
        }
        case 'deleteSubmission':
          db.submissions = db.submissions.filter((x) => x.subId !== b.subId);
          save(db);
          return { ok: true };
      }
      throw new Error('알 수 없는 요청입니다.');
    }
    return { handle, reset: () => { safeLocal.remove(KEY); safeLocal.remove(TPL_KEY); } };
  })();

  /** 공개 현황용 이름 가리기 (서버와 같은 규칙): 김하늘 → 김*늘 */
  function maskName(name) {
    const c = Array.from(String(name || ''));
    if (c.length <= 1) return c.join('');
    if (c.length === 2) return c[0] + '*';
    return c[0] + '*'.repeat(c.length - 2) + c[c.length - 1];
  }

  const call = (method, body) => (isDemo ? Demo.handle(method, body) : remote(method, body));

  window.Api = {
    isDemo,
    serverId,
    hasServer: isDemo || !!serverId,
    REQUIRED_SERVER_VERSION,
    parseServerId,
    pageUrl,
    /** 다른 반 서버에 한 번 물어보기 (시작하기 화면에서 주소 확인용) */
    probe: async (id) => {
      let res;
      try { res = await fetch(`https://script.google.com/macros/s/${id}/exec?action=status&t=${Date.now()}`); } catch (e) {
        throw new Error('이 주소의 서버에 연결하지 못했어요. 배포할 때 "액세스 권한: 모든 사용자"로 했는지 확인해 주세요.');
      }
      let data;
      try { data = await res.json(); } catch (e) {
        throw new Error('서버가 올바른 응답을 주지 않았어요. 웹 앱 주소가 맞는지, "모든 사용자"로 배포했는지 확인해 주세요.');
      }
      if (!data.ok) throw new Error(data.error || '서버 오류');
      return data;
    },
    initPassword: (password) => call('POST', { action: 'initPassword', password }),
    resetDemo: Demo.reset,
    status: () => call('GET'),
    submit: (p) => call('POST', Object.assign({ action: 'submit' }, p)),
    template: (type) => call('POST', { action: 'template', type }),
    admin: (action, password, extra) => call('POST', Object.assign({ action, password }, extra || {})),
  };

  /* 공용 도우미 */
  window.toBase64 = (buf) => new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result).split(',')[1]);
    fr.onerror = () => reject(new Error('파일을 읽지 못했어요.'));
    fr.readAsDataURL(new Blob([buf]));
  });
  /** 양식 파일을 서버에서 받아 바로 내려받기 */
  window.downloadTemplate = async (type) => {
    const r = await Api.template(type);
    const bin = atob(r.data);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
    const a = document.createElement('a');
    a.href = url; a.download = r.fileName;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  };
  window.esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  window.TYPE_INFO = {
    hakjong: { name: '학생부종합전형 사례', short: '학종 사례' },
    foreign: { name: '외국인전형 사례', short: '외국인전형' },
    interview: { name: '면접후기', short: '면접후기' },
  };
  window.fmtTime = (ms) => {
    if (!ms) return '';
    const d = new Date(ms);
    const w = '일월화수목금토'[d.getDay()];
    return `${d.getMonth() + 1}/${d.getDate()}(${w}) ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };
})();
