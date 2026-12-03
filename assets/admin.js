(function () {
  'use strict';
  const TYPES = ['hakjong', 'foreign', 'interview'];
  const $ = (id) => document.getElementById(id);
  // 반(서버)마다 따로 기억한다. 다른 반 서버에 내 비밀번호를 보내지 않도록.
  const PW_KEY = 'casebook-admin-pw:' + (Api.isDemo ? 'demo' : Api.serverId);
  let pw = safeSession.get(PW_KEY) || '';
  let D = null;

  if (Api.isDemo) $('demoBanner').hidden = false;
  $('resetDemo').onclick = () => { Api.resetDemo(); location.reload(); };
  document.querySelectorAll('a.statusLink').forEach((a) => { a.href = Api.pageUrl('index.html'); });
  const studentLink = () => Api.pageUrl('index.html');
  $('copyStudentLink').onclick = () => copyText(studentLink(), '학생용 링크를 복사했어요. 반 단톡방에 붙여넣으세요.');

  async function copyText(text, msg) {
    try { await navigator.clipboard.writeText(text); toast(msg); } catch (e) { prompt('아래 내용을 복사하세요', text); }
  }

  function toast(msg) {
    const t = document.createElement('div');
    t.className = 'toast';
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 2600);
  }

  async function call(action, extra, btn) {
    const old = btn && btn.innerHTML;
    if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spinner" style="border-color:rgba(0,0,0,.2);border-top-color:#555"></span>' + old; }
    try {
      return await Api.admin(action, pw, extra);
    } catch (e) {
      alert(e.message);
      if (/비밀번호가 틀렸|비밀번호를 아직/.test(e.message)) logout();
      throw e;
    } finally {
      if (btn) { btn.disabled = false; btn.innerHTML = old; }
    }
  }

  /* ---------------- 로그인 ---------------- */

  function showOnly(id) {
    ['setupView', 'initView', 'loginView', 'appView'].forEach((v) => { $(v).hidden = v !== id; });
  }
  function showLogin() { showOnly('loginView'); $('pw').focus(); }

  /* 처음 시작: 웹 앱 주소 붙여넣기 → 그 반의 교사용 링크로 이동 */
  $('setupForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('setupErr').innerHTML = '';
    const id = Api.parseServerId($('serverUrl').value);
    if (!id) { $('setupErr').innerHTML = '<div class="banner err">웹 앱 주소가 아니에요. <b>https://script.google.com/macros/s/…/exec</b> 모양의 주소를 붙여넣어 주세요.</div>'; return; }
    const btn = $('setupBtn');
    btn.disabled = true; btn.textContent = '확인하는 중…';
    try {
      await Api.probe(id);
      location.href = Api.pageUrl('admin.html', id);
    } catch (err) {
      $('setupErr').innerHTML = `<div class="banner err">${esc(err.message)}</div>`;
      btn.disabled = false; btn.textContent = '연결하기';
    }
  });

  /* 비밀번호 처음 정하기 */
  $('initForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('initErr').innerHTML = '';
    const a = $('newPw1').value;
    if (a !== $('newPw2').value) { $('initErr').innerHTML = '<div class="banner err">두 비밀번호가 달라요.</div>'; return; }
    const btn = $('initBtn');
    btn.disabled = true;
    try {
      await Api.initPassword(a);
      pw = a;
      safeSession.set(PW_KEY, pw);
      await reload();
      toast('비밀번호를 정했어요. 이 페이지 주소를 즐겨찾기 해 두세요!');
    } catch (err) {
      $('initErr').innerHTML = `<div class="banner err">${esc(err.message)}</div>`;
    } finally {
      btn.disabled = false;
    }
  });
  function logout() { safeSession.remove(PW_KEY); pw = ''; showLogin(); }
  $('logout').onclick = logout;

  $('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('loginErr').innerHTML = '';
    const btn = $('loginBtn');
    btn.disabled = true;
    try {
      await Api.admin('login', $('pw').value);
      pw = $('pw').value;
      safeSession.set(PW_KEY, pw);
      $('loginView').hidden = true;
      await reload();
    } catch (err) {
      $('loginErr').innerHTML = `<div class="banner err">${esc(err.message)}</div>`;
    } finally {
      btn.disabled = false;
    }
  });

  async function reload() {
    D = await call('adminData');
    showOnly('appView');
    $('title').textContent = D.settings.title;
    $('sub').textContent = `학생 ${D.students.length}명 · 제출 ${D.submissions.length}건`;
    if (D.sheetUrl) { $('sheetLink').href = D.sheetUrl; $('sheetLink').hidden = false; }
    const b = [];
    if ((D.settings.version || 1) < Api.REQUIRED_SERVER_VERSION) {
      b.push(`<div class="banner err"><b>서버 업데이트가 필요해요.</b> 사이트가 새 기능을 쓰는데, 이 반의 서버 코드가 예전 버전이에요.
        <ol style="margin:6px 0 0;padding-left:20px">
          <li><button class="btn small" id="copyCode">새 서버 코드 복사</button></li>
          <li>구글 시트 → 확장 프로그램 → Apps Script → <code>Code.gs</code> 내용을 모두 지우고 붙여넣기 → 💾 저장</li>
          <li>배포 → 배포 관리 → ✏️ → 버전: <b>새 버전</b> → 배포 (주소는 그대로예요)</li>
        </ol></div>`);
    }
    if (!D.settings.folderReady) b.push('<div class="banner err">저장할 드라이브 폴더가 아직 지정되지 않아서 학생들이 제출할 수 없어요. <b>설정</b> 탭에서 폴더 링크를 넣어 주세요.</div>');
    if (!D.students.length) b.push('<div class="banner warn">명렬표가 비어 있어요. <b>명렬표 · 제출 대상</b> 탭에서 학생 명단을 올려 주세요.</div>');
    $('adminBanner').innerHTML = b.join('');
    if ($('copyCode')) {
      $('copyCode').onclick = async () => {
        try {
          const code = await (await fetch('apps-script/Code.gs', { cache: 'no-store' })).text();
          await copyText(code, '서버 코드를 복사했어요. Apps Script에 붙여넣으세요.');
        } catch (e) { alert('코드를 불러오지 못했어요. 새로고침 후 다시 해 주세요.'); }
      };
    }
    renderSubs(); renderRoster(); renderSettings();
  }
  $('refresh').onclick = () => reload().then(() => toast('새로 불러왔어요'));

  $('tabs').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-tab]');
    if (!b) return;
    document.querySelectorAll('#tabs button').forEach((x) => x.classList.toggle('on', x === b));
    document.querySelectorAll('section[id^=tab-]').forEach((s) => { s.hidden = s.id !== 'tab-' + b.dataset.tab; });
  });

  /* ---------------- 제출 현황 ---------------- */

  const subsOf = (sid, t) => D.submissions.filter((x) => x.studentId === sid && x.type === t).sort((a, b) => a.time - b.time);

  function renderSubs() {
    const folderBtn = (k) => (D.folders[k] && D.folders[k].url ? `<a class="btn small" href="${esc(D.folders[k].url)}" target="_blank">폴더 열기 ↗</a>` : '');
    const cards = TYPES.map((t) => {
      const targets = D.students.filter((st) => st.targets[t]);
      const missing = targets.filter((st) => !subsOf(st.id, t).length);
      const doneN = D.students.filter((st) => subsOf(st.id, t).length).length;
      const total = D.submissions.filter((x) => x.type === t).length;
      return `<div class="card progress">
        <div class="name">${esc(TYPE_INFO[t].name)}</div>
        <div class="nums"><b>${doneN}</b>명 제출 · 대상 ${targets.length}명${t === 'interview' ? ` · 총 ${total}건` : ''}</div>
        <div class="bar"><i style="width:${targets.length ? Math.min(100, Math.round((targets.length - missing.length) / targets.length * 100)) : 0}%"></i></div>
        <div style="margin-top:10px;display:flex;gap:6px;flex-wrap:wrap">
          <button class="btn small" data-copy="${t}" ${missing.length ? '' : 'disabled'}>미제출 ${missing.length}명 복사</button>
          ${folderBtn('folder_' + t) || folderBtn('folderRoot')}
        </div></div>`;
    }).join('');

    const rows = D.students.map((st) => {
      const cells = TYPES.map((t) => {
        const list = subsOf(st.id, t);
        if (!list.length) {
          return st.targets[t] ? '<td class="st-todo">미제출</td>' : '<td class="st-na">–</td>';
        }
        return `<td><div class="files">${list.map((x) => `
          <div class="row-actions">
            <a class="file-chip" ${x.url ? `href="${esc(x.url)}" target="_blank"` : ''} title="${esc(x.fileName)}&#10;${esc(fmtTime(x.time))}">
              📄 <span>${esc(x.univ || x.fileName)}</span>${x.warnings ? `<b class="warn-dot" title="${esc(x.warnings)}">⚠️</b>` : ''}
            </a>
            <button class="btn ghost small" data-del="${esc(x.subId)}" title="삭제">🗑</button>
          </div>`).join('')}</div></td>`;
      }).join('');
      return `<tr><td>${esc(st.id)}</td><td>${esc(st.name)}</td>${cells}</tr>`;
    }).join('');

    // 명렬표에 없는 학생 기록(명단이 바뀐 경우)
    const ids = new Set(D.students.map((s) => s.id));
    const orphans = D.submissions.filter((x) => !ids.has(x.studentId));

    $('tab-subs').innerHTML = `
      <div class="progress-row" style="margin-top:0">${cards}</div>
      <p class="muted" style="font-size:13px">📄을 누르면 구글 드라이브에서 파일이 열려요 (선생님 계정으로 로그인되어 있어야 해요). ⚠️에 마우스를 올리면 제출할 때 받은 경고를 볼 수 있어요.</p>
      <div class="table-box"><table class="grid">
        <thead><tr><th>학번</th><th>이름</th>${TYPES.map((t) => `<th>${esc(TYPE_INFO[t].name)}</th>`).join('')}</tr></thead>
        <tbody>${rows || '<tr><td colspan="5" class="muted">명렬표가 비어 있어요.</td></tr>'}</tbody></table></div>
      ${orphans.length ? `<h3 class="section-title">명렬표에 없는 학번의 제출 (${orphans.length}건)</h3>
        <div class="table-box"><table class="grid"><tbody>${orphans.map((x) => `<tr><td>${esc(x.studentId)}</td><td>${esc(x.name)}</td><td>${esc(TYPE_INFO[x.type] ? TYPE_INFO[x.type].name : x.type)}</td>
        <td><a ${x.url ? `href="${esc(x.url)}" target="_blank"` : ''}>${esc(x.fileName)}</a></td><td><button class="btn ghost small" data-del="${esc(x.subId)}">🗑</button></td></tr>`).join('')}</tbody></table></div>` : ''}`;
  }

  $('tab-subs').addEventListener('click', async (e) => {
    const c = e.target.closest('button[data-copy]');
    if (c) {
      const t = c.dataset.copy;
      const names = D.students.filter((st) => st.targets[t] && !subsOf(st.id, t).length).map((st) => `${st.id} ${st.name}`);
      const text = `[${TYPE_INFO[t].name} 미제출] ${names.join(', ')}`;
      try { await navigator.clipboard.writeText(text); toast('미제출 명단을 복사했어요'); } catch (err) { prompt('아래 내용을 복사하세요', text); }
      return;
    }
    const d = e.target.closest('button[data-del]');
    if (d) {
      const x = D.submissions.find((s) => s.subId === d.dataset.del);
      if (!x) return;
      if (!confirm(`이 제출을 삭제할까요?\n\n${x.fileName}\n\n파일은 드라이브 휴지통으로 옮겨져요 (30일 안에는 되살릴 수 있어요).`)) return;
      await call('deleteSubmission', { subId: x.subId }, d);
      await reload();
      toast('삭제했어요');
    }
  });

  /* ---------------- 명렬표 · 제출 대상 ---------------- */

  function parseRoster(text) {
    const rows = [];
    for (const line of text.split(/\r?\n/)) {
      const cols = line.split(/\t|,/).map((c) => c.replace(/^"|"$/g, '').trim()).filter(Boolean);
      const id = cols.find((c) => /^\d{4,6}$/.test(c));
      const name = cols.find((c) => c !== id && /[가-힣A-Za-z]/.test(c) && !/^(학번|이름|성명|번호|반)$/.test(c));
      if (id && name) rows.push({ id, name });
    }
    return rows;
  }

  function renderRoster() {
    const head = TYPES.map((t) => `<th class="c">${esc(TYPE_INFO[t].short)}<br><input type="checkbox" data-all="${t}" title="전체 선택"></th>`).join('');
    const body = D.students.map((st) => `<tr><td>${esc(st.id)}</td><td>${esc(st.name)}</td>
      ${TYPES.map((t) => `<td class="c"><input type="checkbox" data-sid="${esc(st.id)}" data-t="${t}" ${st.targets[t] ? 'checked' : ''}></td>`).join('')}</tr>`).join('');
    $('tab-roster').innerHTML = `
      <div class="two-col">
        <div class="card">
          <h3 class="section-title">1. 명렬표 올리기</h3>
          <p class="muted" style="font-size:14px;margin-top:0">엑셀에서 <b>학번·이름</b> 두 열을 드래그해 복사한 뒤 아래에 붙여넣으세요. CSV 파일을 골라도 돼요.</p>
          <div class="field" style="margin-top:0"><textarea id="rosterText" rows="9" placeholder="30101&#9;김하늘&#10;30102&#9;이도윤"></textarea></div>
          <div style="display:flex;gap:8px;align-items:center;margin-top:8px;flex-wrap:wrap">
            <label class="btn small">CSV 파일 고르기<input type="file" id="rosterFile" accept=".csv,.txt" hidden></label>
            <span class="muted" id="rosterPreview" style="font-size:13px"></span>
          </div>
          <div style="margin-top:12px;display:flex;justify-content:flex-end"><button class="btn primary" id="saveRoster" disabled>명렬표 저장</button></div>
          <p class="muted" style="font-size:12px">저장하면 명단이 새 명렬표로 바뀌어요. 이미 있던 학생의 제출 대상·제출 기록은 그대로 남아요.</p>
        </div>
        <div class="card">
          <h3 class="section-title">2. 제출 대상 고르기</h3>
          <p class="muted" style="font-size:14px;margin-top:0">체크한 학생만 '미제출(빨강)'으로 표시돼요. 체크하지 않은 학생도 필요하면 제출할 수 있어요.</p>
          <div class="table-box" style="max-height:52vh"><table class="grid"><thead><tr><th>학번</th><th>이름</th>${head}</tr></thead>
          <tbody>${body || '<tr><td colspan="5" class="muted">명렬표를 먼저 올려 주세요.</td></tr>'}</tbody></table></div>
          <div style="margin-top:12px;display:flex;justify-content:flex-end"><button class="btn primary" id="saveTargets" ${D.students.length ? '' : 'disabled'}>제출 대상 저장</button></div>
        </div>
      </div>`;

    const preview = () => {
      const rows = parseRoster($('rosterText').value);
      $('rosterPreview').textContent = rows.length ? `${rows.length}명 인식됨 (예: ${rows.slice(0, 3).map((r) => r.id + ' ' + r.name).join(', ')}…)` : '';
      $('saveRoster').disabled = !rows.length;
    };
    $('rosterText').addEventListener('input', preview);
    $('rosterFile').addEventListener('change', async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      const buf = await f.arrayBuffer();
      let text = new TextDecoder('utf-8').decode(buf);
      if (text.includes('�')) text = new TextDecoder('euc-kr').decode(buf); // 엑셀 CSV(한글 Windows)
      $('rosterText').value = text;
      preview();
    });
    $('saveRoster').onclick = async (e) => {
      const rows = parseRoster($('rosterText').value);
      if (!confirm(`${rows.length}명으로 명렬표를 저장할까요?`)) return;
      await call('saveRoster', { rows }, e.currentTarget);
      await reload();
      toast('명렬표를 저장했어요');
    };
    document.querySelectorAll('#tab-roster input[data-all]').forEach((a) => {
      const t = a.dataset.all;
      const boxes = [...document.querySelectorAll(`#tab-roster input[data-t="${t}"]`)];
      a.checked = boxes.length > 0 && boxes.every((b) => b.checked);
      a.addEventListener('change', () => boxes.forEach((b) => { b.checked = a.checked; }));
    });
    $('saveTargets').onclick = async (e) => {
      const targets = {};
      D.students.forEach((st) => { targets[st.id] = { hakjong: false, foreign: false, interview: false }; });
      document.querySelectorAll('#tab-roster input[data-sid]').forEach((b) => { targets[b.dataset.sid][b.dataset.t] = b.checked; });
      await call('saveTargets', { targets }, e.currentTarget);
      await reload();
      toast('제출 대상을 저장했어요');
    };
  }

  /* ---------------- 설정 ---------------- */

  function toLocalInput(ms) {
    if (!ms) return '';
    const d = new Date(ms);
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
  }

  function renderSettings() {
    const s = D.settings;
    const f = D.folders;
    const folderNow = (k) => (f[k] ? `<div class="help">지금: ${f[k].url ? `<a href="${esc(f[k].url)}" target="_blank">${esc(f[k].name)}</a>` : esc(f[k].name)}</div>` : '<div class="help">지정 안 됨</div>');
    const folderField = (k, label, help) => `<div class="field"><label>${label}</label>
      <input type="url" data-folder="${k}" placeholder="https://drive.google.com/drive/folders/..." value="${f[k] ? 'https://drive.google.com/drive/folders/' + esc(f[k].id) : ''}">
      ${folderNow(k)}${help ? `<div class="help">${help}</div>` : ''}</div>`;
    $('tab-settings').innerHTML = `
      <div class="card share-card" style="margin-bottom:16px">
        <div class="qr" id="qrBox" title="학생들이 휴대폰 카메라로 찍으면 바로 들어가요"></div>
        <div style="flex:1;min-width:240px">
          <h3 class="section-title">학생용 링크</h3>
          <p class="muted" style="font-size:14px;margin-top:0">이 반 학생들만 쓰는 주소예요. 반 단톡방에 올리거나, 교실 화면에 QR 코드를 띄워 주세요.</p>
          <div class="link-row"><input type="text" readonly value="${esc(studentLink())}" onclick="this.select()"><button class="btn primary" id="copyLink2">복사</button></div>
          <button class="btn small" id="bigQr" style="margin-top:8px">QR 크게 보기</button>
          <h3 class="section-title" style="margin-top:18px">교사용 링크</h3>
          <p class="muted" style="font-size:14px;margin-top:0">지금 이 페이지 주소예요. <b>즐겨찾기</b> 해 두세요. 학생에게는 알려 주지 마세요.</p>
          <div class="link-row"><input type="text" readonly value="${esc(Api.pageUrl('admin.html'))}" onclick="this.select()"><button class="btn" id="copyAdminLink">복사</button></div>
        </div>
      </div>
      <div class="two-col">
        <div class="card">
          <h3 class="section-title">저장할 드라이브 폴더</h3>
          <p class="muted" style="font-size:14px;margin-top:0">구글 드라이브에서 폴더를 열고, 주소창의 링크를 복사해 붙여넣으세요. 선생님 계정의 폴더여야 해요.</p>
          ${folderField('folderRoot', '기본 폴더', '이 폴더 안에 종류별 하위 폴더(학생부종합전형 사례 / 외국인전형 사례 / 면접후기)가 자동으로 만들어져요.')}
          <details style="margin-top:12px"><summary class="muted" style="cursor:pointer">종류별로 다른 폴더에 받고 싶다면</summary>
            ${folderField('folder_hakjong', '학생부종합전형 사례 폴더')}
            ${folderField('folder_foreign', '외국인전형 사례 폴더')}
            ${folderField('folder_interview', '면접후기 폴더')}
            <div class="help">비워 두면 기본 폴더 안의 하위 폴더에 저장돼요.</div>
          </details>
        </div>
        <div class="card">
          <h3 class="section-title">제출 설정</h3>
          <div class="field"><label for="sTitle">페이지 제목</label><input type="text" id="sTitle" value="${esc(s.title)}"></div>
          <div class="field"><label for="sDeadline">마감 일시</label><input type="datetime-local" id="sDeadline" value="${toLocalInput(s.deadline)}">
            <div class="help">비워 두면 마감 없이 계속 받아요. 마감이 지나면 제출 버튼이 막혀요.</div></div>
          <div class="field"><label for="sMinQA">면접후기 최소 질문 수</label><input type="number" id="sMinQA" min="1" max="10" value="${esc(s.minQA)}" style="max-width:120px">
            <div class="help">질문(◦)과 답변(-)이 이보다 적으면 퇴짜예요.</div></div>
          <div class="field"><label for="sWords">금지어 (쉼표로 구분)</label><input type="text" id="sWords" value="${esc(s.forbiddenWordsText || '')}" placeholder="예: OO고등학교, OO시">
            <div class="help">학교·지역 이름처럼 'OO'으로 바꿔야 하는 말. 들어 있으면 학생에게 경고해요. ⚠️ 현황 페이지에서 누구나 볼 수 있는 값이에요.</div></div>
        </div>
      </div>
      <div style="margin-top:16px;display:flex;justify-content:flex-end"><button class="btn primary" id="saveSettings">설정 저장</button></div>
      <div class="card" style="margin-top:16px">
        <h3 class="section-title">학생 배포용 양식</h3>
        <p class="muted" style="font-size:14px;margin-top:0">빈 양식 파일을 올려 두면 학생 현황 페이지에 <b>📥 양식 받기</b> 버튼이 생겨요. 학생은 로그인 없이 받을 수 있어요.
          파일은 저장 폴더 안 <b>양식 (학생 배포용)</b> 폴더에 보관돼요.</p>
        <table class="grid tpl-table"><tbody>
          ${['hakjong', 'foreign', 'interview'].map((t) => {
            const name = s.templates && s.templates[t];
            return `<tr><th style="position:static;width:170px">${esc(TYPE_INFO[t].name)}</th>
              <td>${name ? `📄 ${esc(name)}` : '<span class="muted">올린 양식 없음</span>'}</td>
              <td style="text-align:right;white-space:nowrap">
                <label class="btn small primary">${name ? '바꾸기' : '올리기'}<input type="file" accept=".hwp,.hwpx" data-tpl-up="${t}" hidden></label>
                ${name ? `<button class="btn small" data-tpl="${t}">받아 보기</button> <button class="btn small danger" data-tpl-del="${t}">삭제</button>` : ''}
              </td></tr>`;
          }).join('')}
        </tbody></table>
      </div>
      <div class="card" style="margin-top:16px;max-width:520px">
        <h3 class="section-title">관리자 비밀번호 바꾸기</h3>
        <div class="field"><label for="chPw1">새 비밀번호 (6자 이상)</label><input type="password" id="chPw1" autocomplete="new-password"></div>
        <div class="field"><label for="chPw2">한 번 더</label><input type="password" id="chPw2" autocomplete="new-password"></div>
        <div style="margin-top:12px;display:flex;justify-content:flex-end"><button class="btn" id="chPwBtn">비밀번호 바꾸기</button></div>
      </div>`;
    try { $('qrBox').innerHTML = QR.toSvg(studentLink()); } catch (e) { $('qrBox').hidden = true; }
    $('copyLink2').onclick = () => copyText(studentLink(), '학생용 링크를 복사했어요');
    $('copyAdminLink').onclick = () => copyText(Api.pageUrl('admin.html'), '교사용 링크를 복사했어요');
    $('bigQr').onclick = () => {
      const w = document.createElement('div');
      w.className = 'qr-full';
      w.innerHTML = `<div>${QR.toSvg(studentLink())}<p>${esc(D.settings.title)}<br><small>휴대폰 카메라로 찍으세요 · 화면을 누르면 닫혀요</small></p></div>`;
      w.onclick = () => w.remove();
      document.body.appendChild(w);
    };
    $('chPwBtn').onclick = async (e) => {
      const a = $('chPw1').value;
      if (a.length < 6) { alert('비밀번호는 6자 이상으로 정해 주세요.'); return; }
      if (a !== $('chPw2').value) { alert('두 비밀번호가 달라요.'); return; }
      await call('changePassword', { newPassword: a }, e.currentTarget);
      pw = a;
      safeSession.set(PW_KEY, pw);
      $('chPw1').value = ''; $('chPw2').value = '';
      toast('비밀번호를 바꿨어요');
    };
    $('tab-settings').querySelectorAll('input[data-tpl-up]').forEach((inp) => {
      inp.addEventListener('change', async () => {
        const file = inp.files[0];
        const t = inp.dataset.tplUp;
        if (!file) return;
        if (!/\.hwpx?$/i.test(file.name)) { alert('한글 파일(.hwp, .hwpx)만 올릴 수 있어요.'); return; }
        if (file.size > 20 * 1024 * 1024) { alert('파일이 너무 커요. (최대 20MB)'); return; }
        const data = await toBase64(await file.arrayBuffer());
        await call('uploadTemplate', { type: t, fileName: file.name, data }, inp.parentElement);
        await reload();
        toast(TYPE_INFO[t].name + ' 양식을 올렸어요');
      });
    });
    $('tab-settings').querySelectorAll('button[data-tpl-del]').forEach((b) => {
      b.onclick = async () => {
        const t = b.dataset.tplDel;
        if (!confirm(TYPE_INFO[t].name + ' 양식을 내릴까요? 학생 페이지에서 양식 받기 버튼이 사라져요.\n(파일은 드라이브 휴지통으로 가요)')) return;
        await call('deleteTemplate', { type: t }, b);
        await reload();
        toast('양식을 내렸어요');
      };
    });
    $('tab-settings').querySelectorAll('button[data-tpl]').forEach((b) => {
      b.onclick = async () => {
        b.disabled = true;
        try { await downloadTemplate(b.dataset.tpl); } catch (err) { alert(err.message); }
        b.disabled = false;
      };
    });
    $('saveSettings').onclick = async (e) => {
      const dl = $('sDeadline').value;
      const settings = {
        title: $('sTitle').value.trim() || '대입 사례집 제출',
        deadline: dl ? String(new Date(dl).getTime()) : '',
        minQA: String(Math.max(1, parseInt($('sMinQA').value, 10) || 2)),
        forbiddenWords: $('sWords').value,
      };
      document.querySelectorAll('#tab-settings input[data-folder]').forEach((i) => { settings[i.dataset.folder] = i.value.trim(); });
      await call('saveSettings', { settings }, e.currentTarget);
      await reload();
      toast('설정을 저장했어요');
    };
  }

  /* ---------------- 시작 ---------------- */
  (async () => {
    if (!Api.hasServer) { showOnly('setupView'); return; }
    if (pw) { try { await reload(); return; } catch (e) { /* 로그인 화면으로 */ } }
    if (!Api.isDemo) {
      try {
        const st = await Api.status();
        if (st.needsPassword) { showOnly('initView'); $('newPw1').focus(); return; }
      } catch (e) {
        showOnly('loginView');
        $('loginErr').innerHTML = `<div class="banner err">${esc(e.message)}</div>`;
        return;
      }
    }
    showLogin();
  })();
})();
