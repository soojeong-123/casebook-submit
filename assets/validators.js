/*
 * 양식 검사 규칙.
 *   const result = Validators.validate('interview', cells, { minQA: 2, forbiddenWords: ['OO고'] });
 *   result = { errors: [...], warnings: [...], summary: { univ, dept } }
 * errors가 하나라도 있으면 제출을 막고(퇴짜), warnings는 안내만 한다.
 */
(function (global) {
  'use strict';

  const TARGET_YEAR = 2027;

  const norm = (s) => (s || '').replace(/\s+/g, '');
  const CHECK_MARKS = /[☑✔✓✅■▣☒◼●◉⊠√]/g;
  const ANY_BOX = /[□☐☑✔✓✅■▣☒◼●◉⊠√]/;

  /** 글머리표·괄호·[자율] 같은 양식 기본 글자를 빼고도 내용이 남는지 */
  function meaningful(v) {
    return (v || '')
      .replace(/\[[^\]]*\]/g, '')
      .replace(/[\s◦•○●·\-–—_.,:;()（）\[\]/|*※]/g, '')
      .length > 0;
  }
  const countChecks = (v) => ((v || '').match(CHECK_MARKS) || []).length;

  function fnv1a(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).padStart(8, '0');
  }

  /* ---------- 양식 정의 ---------- */

  const GRADE_FIELDS = {
    '전교과': 'gAll',
    '국영수사': 'gKEMS',
    '국영수과': 'gKEMSc',
    '특이점(내신변동추이등)서술': 'gNote',
  };

  const TYPES = {
    hakjong: {
      name: '학생부종합전형 사례',
      short: '학종 사례',
      multiple: false,
      detect: ['세특관련특이사항', '창체관련특이사항'],
      sections: ['교과', '교과등급', '비교과', '연번'],
      fields: Object.assign({
        '대학명': 'univ',
        '합불현황': 'result',
        '최초/추합': 'result',
        '예비번호': 'waitNo',
        '모집단위(인원)': 'unit',
        '전형명': 'track',
        '전형방법(반영비율)': 'method',
        '최저학력기준': 'minimum',
        '선택과목이수및등급': 'electives',
        '세특관련특이사항': 'setuk',
        '창체관련특이사항': 'changche',
        '기타우수한점': 'strengths',
        '기타교과·종합전형합불현황': 'others',
      }, GRADE_FIELDS),
      required: ['univ', 'result', 'unit', 'track', 'method', 'minimum', 'gAll', 'setuk', 'changche'],
      // 양식에 들어 있는 예시 표 (그대로 남아 있으면 무시)
      exampleHashes: ['28e6024c'],
    },
    foreign: {
      name: '외국인전형 사례',
      short: '외국인전형',
      multiple: false,
      detect: ['외국인전형지원할때고려사항', '학업계획서작성방향및전반적인내용'],
      sections: ['교과비교과', '교과', '비교과', '교과등급'],
      fields: Object.assign({
        '대학명': 'univ',
        '최초/추합': 'result',
        '예비번호': 'waitNo',
        '모집단위(인원)': 'unit',
        '전형명': 'track',
        '전형방법(반영비율)': 'method',
        '생기부특이사항': 'record',
        '학생의우수한점': 'strengths',
        '외국인전형지원할때고려사항': 'considerations',
        '학업계획서작성방향및전반적인내용': 'studyPlan',
        '지원대학의선호경향및합격이유': 'reason',
        '외국인전형지원시도움이된정보(내용&플랫폼)': 'info',
        '기타지원대학합격/불합격상황': 'others',
      }, GRADE_FIELDS),
      required: ['univ', 'result', 'unit', 'track', 'method', 'gAll', 'record', 'strengths', 'considerations', 'studyPlan', 'reason'],
      exampleHashes: ['05dfeb9c'],
    },
    interview: {
      name: '면접후기',
      short: '면접후기',
      multiple: true,
      detect: ['질문및답변내용', '면접절차'],
      sections: ['면접형식'],
      fields: {
        '대학명': 'univ',
        '최종합/불현황': 'result',
        '학과명': 'dept',
        '전교과내신': 'gpa',
        '전형명': 'track',
        '전형유형': 'trackType',
        '면접유형': 'iType',
        '면접방식': 'iMethod',
        '면접시간': 'iTime',
        '면접위원수': 'iPanel',
        '문항공개여부': 'disclosure',
        '면접절차': 'procedure',
        '질문및답변내용': 'qa',
        '자신이생각했을때합격한(혹은불합격한)이유는?': 'why',
        '알아두면좋은팁!(면접준비사항등)': 'tips',
      },
      required: ['univ', 'dept', 'gpa', 'track', 'procedure', 'qa'],
      checkboxes: { result: [1, 1], trackType: [1, 1], iType: [1, 1], iMethod: [1, 2], disclosure: [1, 1] },
      exampleHashes: ['98ea2223'],
    },
  };

  const LABELS = {
    univ: '대학명', result: '합불 현황', waitNo: '예비번호', unit: '모집단위(인원)', track: '전형명',
    method: '전형방법(반영비율)', minimum: '최저학력기준', gAll: '전교과 등급', gKEMS: '국영수사 등급',
    gKEMSc: '국영수과 등급', gNote: '특이점(내신변동추이)', electives: '선택과목 이수 및 등급',
    setuk: '세특 관련 특이사항', changche: '창체 관련 특이사항', strengths: '우수한 점',
    others: '기타 합불 현황', record: '생기부 특이사항', considerations: '외국인 전형 지원할 때 고려사항',
    studyPlan: '학업계획서 작성 방향', reason: '선호경향 및 합격 이유', info: '도움이 된 정보',
    dept: '학과명', gpa: '전교과 내신', trackType: '전형유형', iType: '면접 유형', iMethod: '면접 방식',
    iTime: '면접 시간', iPanel: '면접 위원수', disclosure: '문항공개여부', procedure: '면접 절차',
    qa: '질문 및 답변 내용', why: '합격(불합격) 이유', tips: '알아두면 좋은 팁',
  };

  /* ---------- 칸 목록 → 양식 단위(표 1장) ---------- */

  function isTitle(n) { return /^\d{4}학년도/.test(n); }

  function parseInstances(cells, spec) {
    const instances = [];
    let cur = null;
    let queue = [];
    let last = null;
    let prevLabel = false;
    for (const cell of cells) {
      const n = norm(cell);
      if (n === '대학명') {
        cur = { fields: {}, seen: new Set(), raw: [] };
        instances.push(cur);
        queue = [];
        last = null;
        prevLabel = false;
      }
      if (!cur) continue;
      if (isTitle(n) || spec.sections.includes(n)) continue;
      cur.raw.push(n);
      const key = spec.fields[n];
      if (key) {
        cur.seen.add(key);
        if (!(key in cur.fields)) cur.fields[key] = '';
        if (prevLabel) queue.push(key);
        else queue = [key];
        prevLabel = true;
        continue;
      }
      prevLabel = false;
      const target = queue.length ? queue.shift() : last;
      if (!target) continue;
      last = target;
      cur.fields[target] = cur.fields[target] ? cur.fields[target] + '\n' + cell : cell;
    }
    for (const inst of instances) inst.hash = fnv1a(inst.raw.join('|'));
    return instances;
  }

  function isFilled(inst, spec) {
    return Object.entries(inst.fields).some(([k, v]) => {
      if (spec.checkboxes && spec.checkboxes[k]) return countChecks(v) > 0;
      return meaningful(v);
    });
  }

  function detectType(cells) {
    const set = new Set(cells.map(norm));
    let best = null;
    let bestScore = 0;
    for (const [id, spec] of Object.entries(TYPES)) {
      const score = spec.detect.filter((d) => set.has(d)).length;
      if (score > bestScore) { best = id; bestScore = score; }
    }
    return best;
  }

  /* ---------- 항목별 규칙 ---------- */

  const GRADE_RE = /^[1-9](\.\d+)?$/;
  const PROSE_RE = /(습니다|었다\.|였다\.|했다\.)/;

  function checkGrades(f, add) {
    for (const k of ['gAll', 'gKEMS', 'gKEMSc']) {
      const v = norm(f[k]);
      if (!v) continue;
      if (!GRADE_RE.test(v)) add('error', `${LABELS[k]}에는 숫자만 적어 주세요. (지금: "${f[k]}")`);
      else if (!/^\d\.\d\d$/.test(v)) add('warn', `${LABELS[k]}은 소수점 둘째 자리까지 적어 주세요. (예: 2.30)`);
    }
  }

  function checkUniv(f, add) {
    const v = norm(f.univ);
    if (v && !/(대학교|대학|과학기술원|사관학교)/.test(v)) {
      add('warn', `대학명은 정식 이름으로 적어 주세요. (예: 가나대 ✕ → 가나대학교 ○, 지금: "${f.univ}")`);
    }
  }

  function checkProse(f, keys, add) {
    const bad = keys.filter((k) => PROSE_RE.test(f[k] || ''));
    if (bad.length) {
      add('warn', `${bad.map((k) => LABELS[k]).join(', ')}: 개조식(명사형)으로 써 주세요. (~했습니다 → ~함.)`);
    }
  }

  const RULES = {
    hakjong(f, add) {
      const r = norm(f.result);
      if (r && !['최초합', '충원합', '불합'].includes(r)) {
        add('error', `합불 현황에는 '최초합', '충원합', '불합' 중 하나만 적어 주세요. (지금: "${f.result}")`);
      }
      if (r === '최초합' && norm(f.waitNo)) add('warn', '최초합인데 예비번호가 적혀 있어요. 확인해 주세요.');
      const unit = norm(f.unit);
      if (unit && /\d+명\)/.test(unit)) add('warn', "모집단위 인원에는 '명'을 붙이지 말고 숫자만 적어 주세요. (예: 기계공학과(21))");
      else if (unit && !/\(\d+\)$/.test(unit)) add('warn', '모집단위 뒤에 인원을 괄호로 적어 주세요. (예: 기계공학과(21))');
      const track = norm(f.track);
      if (track && !track.endsWith('전형')) add('warn', `전형명 뒤에 '전형'을 붙여 주세요. (예: 글로벌인재 ✕ → 글로벌인재전형 ○)`);
      checkGrades(f, add);
      if (!meaningful(f.gKEMS)) add('warn', '국영수사 등급이 비어 있어요.');
      if (!meaningful(f.gKEMSc)) add('warn', '국영수과 등급이 비어 있어요.');
      checkUniv(f, add);
      checkProse(f, ['gNote', 'electives', 'setuk', 'changche', 'strengths'], add);
    },
    foreign(f, add) {
      checkGrades(f, add);
      checkUniv(f, add);
      for (const k of ['info', 'others']) if (!meaningful(f[k])) add('warn', `'${LABELS[k]}' 칸이 비어 있어요.`);
    },
    interview(f, add, spec, opts) {
      for (const [k, [min, max]] of Object.entries(spec.checkboxes)) {
        const v = f[k] || '';
        const n = countChecks(v);
        if (!ANY_BOX.test(v) && meaningful(v)) {
          add('warn', `${LABELS[k]}: 네모 칸에 ☑ 표시로 체크해 주세요.`);
        } else if (n < min) {
          add('error', `${LABELS[k]}에 체크(☑)가 없어요. 해당하는 칸에 ☑ 표시를 해 주세요.`);
        } else if (n > max) {
          add('error', `${LABELS[k]}에 체크가 ${n}개예요. 하나만 골라 주세요.`);
        }
      }
      const gpa = norm(f.gpa);
      if (gpa && !GRADE_RE.test(gpa)) add('error', `전교과 내신에는 숫자만 적어 주세요. (지금: "${f.gpa}")`);
      if (norm(f.procedure) && !/[→>➝➔⇒]/.test(f.procedure)) {
        add('warn', '면접 절차는 화살표(→)로 이어서 흐름도로 적어 주세요.');
      }
      const lines = (f.qa || '').split('\n').map((l) => l.trim());
      const q = lines.filter((l) => /^[◦•○●·]/.test(l) && meaningful(l.slice(1))).length;
      const a = lines.filter((l) => /^[-–—]/.test(l) && meaningful(l.slice(1))).length;
      const minQA = opts.minQA || 2;
      if (q < minQA || a < minQA) {
        add('error', `질문(◦)과 답변(-)을 각각 ${minQA}개 이상 써 주세요. (지금: 질문 ${q}개, 답변 ${a}개)`);
      }
      for (const k of ['iTime', 'iPanel', 'why', 'tips']) {
        if (!meaningful(f[k])) add('warn', `'${LABELS[k]}' 칸이 비어 있어요.`);
      }
      checkUniv(f, add);
    },
  };

  /* ---------- 공개 함수 ---------- */

  function validate(typeId, cells, opts) {
    opts = opts || {};
    const spec = TYPES[typeId];
    const errors = [];
    const warnings = [];
    const add = (level, msg) => (level === 'error' ? errors : warnings).push(msg);
    const result = { errors, warnings, summary: {}, instances: 0 };

    const year = opts.year || TARGET_YEAR;
    const years = cells.map((c) => (/(\d{4})\s*학년도/.exec(c) || [])[1]).filter(Boolean);
    if (years.length && !years.includes(String(year))) {
      add('error', `${years[0]}학년도 양식이에요. 반드시 ${year}학년도 양식에 작성해 주세요.`);
      return result;
    }

    const detected = detectType(cells);
    if (!detected) {
      add('error', '배포된 양식을 찾을 수 없어요. 선생님이 준 양식 파일에 작성해서 제출해 주세요.');
      return result;
    }
    if (detected !== typeId) {
      add('error', `이 파일은 '${TYPES[detected].name}' 양식이에요. '${TYPES[detected].short}' 칸의 버튼으로 제출해 주세요.`);
      return result;
    }

    const all = parseInstances(cells, spec);
    const mine = all.filter((i) => !spec.exampleHashes.includes(i.hash) && isFilled(i, spec));
    result.instances = mine.length;
    result.hashes = all.map((i) => i.hash);
    if (!mine.length) {
      add('error', '작성된 내용이 없어요. 예시만 있거나 빈 양식이에요.');
      return result;
    }
    if (mine.length > 1 && !spec.multiple) {
      add('warn', `작성된 표가 ${mine.length}개예요. 한 파일에 1개만 작성하는 게 원칙이에요.`);
    }

    mine.forEach((inst, idx) => {
      const f = inst.fields;
      const prefix = mine.length > 1 ? `[${idx + 1}번째 표${norm(f.univ) ? ' · ' + f.univ.trim() : ''}] ` : '';
      const addP = (level, msg) => add(level, prefix + msg);
      const missingRows = new Set(Object.values(spec.fields).filter((k) => !inst.seen.has(k)));
      for (const k of missingRows) {
        addP('error', `양식에서 '${LABELS[k]}' 항목이 지워졌어요. 양식을 바꾸지 말고 작성해 주세요.`);
      }
      for (const k of spec.required) {
        if (!missingRows.has(k) && !meaningful(f[k])) addP('error', `'${LABELS[k]}' 칸이 비어 있어요.`);
      }
      if (typeId === 'hakjong' && !['setuk', 'changche', 'strengths'].some((k) => meaningful(f[k]))) {
        addP('error', '세특·창체·우수한 점이 모두 비어 있어요.');
      }
      RULES[typeId](f, addP, spec, opts);
    });

    const words = (opts.forbiddenWords || []).map((w) => w.trim()).filter(Boolean);
    const text = mine.map((i) => Object.values(i.fields).join('\n')).join('\n');
    const found = words.filter((w) => text.includes(w));
    if (found.length) {
      add('warn', `학교·지역 등이 드러나는 이름(${found.join(', ')})은 'OO'으로 바꿔 주세요.`);
    }

    const first = mine[0].fields;
    result.summary = { univ: (first.univ || '').trim(), dept: (first.dept || first.unit || '').trim() };
    // 칸 비교를 단순하게 하기 위해 중복 메시지 제거
    result.errors = [...new Set(errors)];
    result.warnings = [...new Set(warnings)];
    return result;
  }

  global.Validators = { validate, TYPES, parseInstances, detectType, fnv1a, TARGET_YEAR };
})(typeof window !== 'undefined' ? window : globalThis);
