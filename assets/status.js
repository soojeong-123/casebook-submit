(function () {
  'use strict';
  const TYPES = ['hakjong', 'foreign', 'interview'];
  const $ = (id) => document.getElementById(id);
  let data = null;
  let closed = false;

  if (Api.isDemo) $('demoBanner').hidden = false;
  $('adminLink').href = Api.pageUrl('admin.html');

  async function load() {
    if (!Api.hasServer) {
      $('deadline').textContent = '';
      $('progress').innerHTML = '';
      document.querySelector('.toolbar').style.display = 'none';
      $('roster').innerHTML = `<div class="empty"><div style="font-size:40px">🔗</div>
        <b>담임 선생님께 받은 링크로 들어와 주세요.</b><br>반마다 링크가 달라요. 반 단톡방이나 공지를 확인해 보세요.</div>`;
      return;
    }
    try {
      data = await Api.status();
    } catch (e) {
      $('roster').innerHTML = `<div class="empty">현황을 불러오지 못했어요.<br>${esc(e.message)}</div>`;
      $('deadline').textContent = '';
      return;
    }
    const s = data.settings;
    document.title = s.title;
    $('title').textContent = s.title;
    const now = data.now || Date.now();
    closed = !!(s.deadline && now > s.deadline);
    if (s.deadline) {
      const left = s.deadline - now;
      const days = Math.floor(left / 864e5);
      const hours = Math.floor((left % 864e5) / 36e5);
      $('deadline').innerHTML = closed
        ? `마감: ${esc(fmtTime(s.deadline))} · <b style="color:var(--err)">마감되었습니다</b>`
        : `마감: <b>${esc(fmtTime(s.deadline))}</b> · ${days > 0 ? days + '일 ' : ''}${hours}시간 남음`;
    } else {
      $('deadline').textContent = '마감일이 정해지지 않았어요.';
    }
    const banners = [];
    if (closed) banners.push('<div class="banner err">제출 기간이 끝났어요. 늦게 내야 한다면 선생님께 직접 말씀드리세요.</div>');
    else if (data.needsPassword || !s.folderReady) banners.push('<div class="banner warn">아직 선생님이 제출 준비를 마치지 않았어요. 조금 뒤에 다시 들어와 주세요.</div>');
    $('banner').innerHTML = banners.join('');
    renderProgress();
    renderRoster();
  }

  function stateOf(st, t) {
    const c = st.status[t].count;
    if (c > 0) return 'done';
    return st.targets[t] ? 'todo' : 'na';
  }

  function renderProgress() {
    $('progress').innerHTML = TYPES.map((t) => {
      const targets = data.students.filter((st) => st.targets[t] || st.status[t].count > 0);
      const done = targets.filter((st) => st.status[t].count > 0).length;
      const extra = t === 'interview'
        ? ` · 총 ${data.students.reduce((a, st) => a + st.status[t].count, 0)}건` : '';
      const pct = targets.length ? Math.round((done / targets.length) * 100) : 0;
      return `<div class="card progress">
        <div class="name">${esc(TYPE_INFO[t].name)}</div>
        <div class="nums"><b>${done}</b> / ${targets.length}명 제출${extra}</div>
        <div class="bar"><i style="width:${pct}%"></i></div>
        ${tplButton(t)}</div>`;
    }).join('');
  }

  function tplButton(t) {
    const name = data.settings.templates && data.settings.templates[t];
    return name ? `<button class="btn small tpl-btn" data-tpl="${t}" title="${esc(name)}">📥 양식 받기</button>` : '';
  }

  // 양식 받기 (현황 카드·제출 창 어디서 눌러도)
  document.addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-tpl]');
    if (!b) return;
    const old = b.innerHTML;
    b.disabled = true;
    b.textContent = '받는 중…';
    try { await downloadTemplate(b.dataset.tpl); } catch (err) { alert(err.message); }
    b.disabled = false;
    b.innerHTML = old;
  });

  function renderRoster() {
    const q = $('search').value.trim();
    const list = data.students.filter((st) => !q || st.id.includes(q) || st.name.includes(q));
    if (!data.students.length) {
      $('roster').innerHTML = '<div class="empty">아직 명렬표가 올라오지 않았어요.</div>';
      return;
    }
    const head = `<div class="row head"><div>학번 · 이름</div>${TYPES.map((t) => `<div>${esc(TYPE_INFO[t].name)}</div>`).join('')}</div>`;
    const rows = list.map((st) => {
      const slots = TYPES.map((t) => {
        const state = stateOf(st, t);
        const c = st.status[t].count;
        const multi = t === 'interview';
        let label;
        if (state === 'done') label = multi ? `제출 ${c}건` : '제출 완료';
        else if (state === 'todo') label = '미제출';
        else label = '해당 없음';
        const ox = state === 'done' ? 'O' : state === 'todo' ? 'X' : '–';
        let btn;
        if (state === 'done') btn = multi ? '+ 추가 제출' : '다시 제출';
        else btn = '제출하기';
        const when = state === 'done' && st.status[t].last ? `<span class="when">${esc(fmtTime(st.status[t].last))}</span>` : '';
        return `<div class="slot ${state}">
          <span class="state"><span class="ox">${ox}</span><span><span class="mlabel">${esc(TYPE_INFO[t].short)}</span>${label}${when}</span></span>
          <button class="btn small ${state === 'todo' ? 'primary' : ''}" data-sid="${esc(st.id)}" data-type="${t}" ${closed || !data.settings.folderReady || data.needsPassword ? 'disabled' : ''}>${btn}</button>
        </div>`;
      }).join('');
      return `<div class="row"><div class="who"><span class="sid">${esc(st.id)}</span><span class="nm">${esc(st.name)}</span></div>${slots}</div>`;
    }).join('');
    $('roster').innerHTML = head + (rows || '<div class="empty">검색 결과가 없어요.</div>');
  }

  $('search').addEventListener('input', () => data && renderRoster());
  $('roster').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-sid]');
    if (!b) return;
    const st = data.students.find((x) => x.id === b.dataset.sid);
    openSubmit(st, b.dataset.type);
  });

  /* ---------------- 제출 창 ---------------- */

  const dlg = $('dlg');
  const body = $('dlgBody');

  function openSubmit(st, type) {
    const s = data.settings;
    const c = st.status[type].count;
    const multi = type === 'interview';
    let hint = multi
      ? '면접후기는 대학마다 1개씩, 여러 번 제출할 수 있어요.'
      : '한 사람당 1개만 받아요.';
    if (!multi && c > 0) hint += ' 이미 제출했기 때문에, 새로 내면 <b>이전 파일이 새 파일로 바뀌어요.</b>';
    if (multi && c > 0) hint += ` 지금까지 <b>${c}건</b> 냈어요.`;

    const state = { file: null, result: null, base64: null };
    body.innerHTML = `
      <h2>${esc(st.id)} ${esc(st.name)} · ${esc(TYPE_INFO[type].name)}</h2>
      <p class="hint">${hint}</p>
      ${s.templates && s.templates[type] ? `<p class="hint">양식이 없다면 먼저 받아서 쓰세요. ${tplButton(type)}</p>` : ''}
      <label class="drop" id="drop">
        <input type="file" id="file" accept=".hwp,.hwpx" hidden>
        <div id="dropText">📄 한글 파일(.hwp, .hwpx)을 여기에 끌어다 놓거나 <u>눌러서 고르세요</u></div>
      </label>
      <div id="checkOut"></div>
      <div id="agreeBox"></div>
      <div id="sendErr"></div>
      <div class="actions">
        <button class="btn" id="cancel">닫기</button>
        <button class="btn primary" id="send" disabled>제출하기</button>
      </div>`;
    dlg.showModal();

    const fileInput = $('file');
    const drop = $('drop');
    const send = $('send');
    $('cancel').onclick = () => dlg.close();

    function refreshButton() {
      const r = state.result;
      const agreeOk = !r || !r.warnings.length || ($('agree') && $('agree').checked);
      send.disabled = !(state.file && r && !r.errors.length && agreeOk);
    }

    async function pick(file) {
      if (!file) return;
      state.file = null; state.result = null;
      $('agreeBox').innerHTML = ''; $('sendErr').innerHTML = '';
      $('dropText').innerHTML = `<span class="fname">${esc(file.name)}</span><br>검사하는 중…`;
      const out = $('checkOut');
      out.innerHTML = '';
      refreshButton();
      if (!/\.hwpx?$/i.test(file.name)) {
        out.innerHTML = '<div class="check-result bad"><div class="title">❌ 한글 파일(.hwp, .hwpx)만 낼 수 있어요.</div></div>';
        $('dropText').innerHTML = `<span class="fname">${esc(file.name)}</span><br>다른 파일 고르기`;
        return;
      }
      if (file.size > 20 * 1024 * 1024) {
        out.innerHTML = '<div class="check-result bad"><div class="title">❌ 파일이 너무 커요. (최대 20MB)</div></div>';
        return;
      }
      let r;
      try {
        const buf = await file.arrayBuffer();
        const { cells } = await HwpReader.extract(buf);
        r = Validators.validate(type, cells, { minQA: s.minQA, forbiddenWords: s.forbiddenWords });
        state.base64 = await toBase64(buf);
      } catch (e) {
        r = { errors: [e.message || '파일을 읽지 못했어요.'], warnings: [], summary: {} };
      }
      state.file = file;
      state.result = r;
      $('dropText').innerHTML = `<span class="fname">${esc(file.name)}</span><br>다른 파일 고르기`;
      if (r.errors.length) {
        out.innerHTML = `<div class="check-result bad"><div class="title">❌ 양식에 맞지 않아 제출할 수 없어요. 고쳐서 다시 올려 주세요.</div>
          <ul>${r.errors.map((m) => `<li>${esc(m)}</li>`).join('')}</ul></div>` +
          (r.warnings.length ? `<div class="check-result warn"><div class="title">⚠️ 이것도 확인해 주세요</div><ul>${r.warnings.map((m) => `<li>${esc(m)}</li>`).join('')}</ul></div>` : '');
      } else if (r.warnings.length) {
        out.innerHTML = `<div class="check-result warn"><div class="title">⚠️ 제출은 되지만, 고치면 더 좋아요</div>
          <ul>${r.warnings.map((m) => `<li>${esc(m)}</li>`).join('')}</ul></div>`;
        $('agreeBox').innerHTML = '<label class="agree"><input type="checkbox" id="agree"> 위 내용을 확인했어요. 이대로 제출할게요.</label>';
        $('agree').addEventListener('change', refreshButton);
      } else {
        out.innerHTML = `<div class="check-result ok"><div class="title">✅ 양식 검사 통과${r.summary.univ ? ' · ' + esc(r.summary.univ) : ''}</div></div>`;
      }
      refreshButton();
    }

    fileInput.addEventListener('change', () => pick(fileInput.files[0]));
    drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('over'));
    drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); pick(e.dataTransfer.files[0]); });

    send.onclick = async () => {
      send.disabled = true;
      send.innerHTML = '<span class="spinner"></span>올리는 중…';
      $('sendErr').innerHTML = '';
      try {
        const r = state.result;
        const res = await Api.submit({
          studentId: st.id, type,
          fileName: state.file.name, data: state.base64,
          check: { warnings: r.warnings, univ: r.summary.univ || '', dept: r.summary.dept || '' },
        });
        body.innerHTML = `<div class="done-view"><div class="big">🎉</div>
          <h2>제출 완료!</h2>
          <p class="hint">${esc(TYPE_INFO[type].name)} · ${esc(res.fileName)}${res.replaced ? '<br>이전에 낸 파일은 새 파일로 바뀌었어요.' : ''}</p>
          <div class="actions" style="justify-content:center"><button class="btn primary" id="ok">확인</button></div></div>`;
        $('ok').onclick = () => dlg.close();
        load();
      } catch (e) {
        $('sendErr').innerHTML = `<div class="check-result bad"><div class="title">❌ ${esc(e.message)}</div></div>`;
        send.textContent = '다시 제출하기';
        refreshButton();
      }
    };
  }

  load();
})();
