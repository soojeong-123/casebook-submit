/**
 * 대입 사례집 수합 - 서버 (Google Apps Script)
 *
 * 반마다 담임 선생님이 각자 이 서버를 하나씩 배포해서 씁니다. (화면은 모든 반이 같이 씀)
 * 1) 템플릿 시트를 [파일 → 사본 만들기] 하거나, 빈 구글 시트의 [확장 프로그램 → Apps Script]에 이 파일을 붙여넣기
 * 2) [배포 → 새 배포 → 웹 앱], 실행 사용자: 나, 액세스 권한: 모든 사용자 → 권한 허용
 * 3) 나온 웹 앱 주소를 사이트의 [교사용 페이지 → 시작하기]에 붙여넣고 관리자 비밀번호를 정하면 끝
 * 비밀번호를 잊었다면: 위쪽 함수 선택에서 resetAdminPassword 를 골라 ▶실행 → 교사용 페이지에서 새로 정하기
 */

// 화면(사이트)이 이 번호보다 새 서버를 요구하면 교사용 페이지에 "서버 업데이트" 안내가 나옵니다.
const SERVER_VERSION = 2;

const TYPES = {
  hakjong: { name: '학생부종합전형 사례', file: '학종사례', multiple: false },
  foreign: { name: '외국인전형 사례', file: '외국인전형사례', multiple: false },
  interview: { name: '면접후기', file: '면접후기', multiple: true },
};
const TYPE_IDS = Object.keys(TYPES);
const MAX_BYTES = 20 * 1024 * 1024;
const SPREADSHEET_NAME = '대입사례집_제출관리';
const SHEET_STUDENTS = '명렬표';
const SHEET_SUBS = '제출기록';
const SHEET_SETTINGS = '설정';
const STUDENT_HEADER = ['학번', '이름', '학종대상', '외국인대상', '면접대상'];
const SUB_HEADER = ['제출ID', '제출시각', '학번', '이름', '종류', '파일명', '파일ID', '대학명', '학과', '경고'];
const DEFAULT_SETTINGS = {
  title: '2027학년도 대입 사례집 제출',
  deadline: '',          // 마감 시각 (밀리초 숫자, 비어 있으면 마감 없음)
  minQA: '2',            // 면접후기 최소 질문 수
  forbiddenWords: '',    // 쉼표로 구분
  folderRoot: '',        // 기본 저장 폴더 ID
  folder_hakjong: '',
  folder_foreign: '',
  folder_interview: '',
};

/* =================== 최초 설정 =================== */

/** (선택) 미리 실행해 두면 권한 허용과 시트 준비를 한 번에 합니다. 안 해도 첫 접속 때 자동으로 준비돼요. */
function setup() {
  ensureReady_(true);
  DriveApp.getRootFolder().getName(); // 드라이브 권한을 미리 받아 둡니다.
  Logger.log('준비 완료! 기록용 시트: ' + ss_().getUrl());
}

/** 시트·설정 탭이 없으면 만든다. (서버 버전마다 한 번) */
function ensureReady_(force) {
  const props = PropertiesService.getScriptProperties();
  if (!force && props.getProperty('READY') === String(SERVER_VERSION)) return;
  const ss = findOrCreateSpreadsheet_();
  ensureSheet_(ss, SHEET_STUDENTS, STUDENT_HEADER);
  ensureSheet_(ss, SHEET_SUBS, SUB_HEADER);
  const st = ensureSheet_(ss, SHEET_SETTINGS, ['항목', '값']);
  const existing = readSettings_();
  Object.keys(DEFAULT_SETTINGS).forEach(function (k) {
    if (!(k in existing)) st.appendRow([k, DEFAULT_SETTINGS[k]]);
  });
  props.setProperty('READY', String(SERVER_VERSION));
}

/**
 * 기록용 스프레드시트를 찾는다.
 * 시트에 붙은 스크립트면 그 시트, 아니면 저장해 둔 시트 → 같은 이름의 내 시트 → 새로 만들기 순서.
 */
function findOrCreateSpreadsheet_() {
  const props = PropertiesService.getScriptProperties();
  let ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss && props.getProperty('SHEET_ID')) ss = SpreadsheetApp.openById(props.getProperty('SHEET_ID'));
  if (!ss) {
    const it = DriveApp.getFilesByName(SPREADSHEET_NAME);
    while (it.hasNext()) {
      const f = it.next();
      if (f.getMimeType() === MimeType.GOOGLE_SHEETS && !f.isTrashed()) { ss = SpreadsheetApp.openById(f.getId()); break; }
    }
  }
  if (!ss) ss = SpreadsheetApp.create(SPREADSHEET_NAME);
  props.setProperty('SHEET_ID', ss.getId());
  return ss;
}

/** 기록용 스프레드시트 (setup 이후) */
function ss_() {
  const active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) return active;
  const id = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
  if (!id) throw new UserError('서버 설정이 끝나지 않았습니다. setup 함수를 먼저 실행해 주세요.');
  return SpreadsheetApp.openById(id);
}

/** 비밀번호를 잊었을 때: 이 함수를 ▶실행한 뒤 교사용 페이지에서 새 비밀번호를 정하세요. */
function resetAdminPassword() {
  PropertiesService.getScriptProperties().deleteProperty('ADMIN_PASSWORD');
  Logger.log('비밀번호를 지웠습니다. 교사용 페이지에서 새 비밀번호를 정하세요.');
}

function ensureSheet_(ss, name, header) {
  let sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  if (sh.getLastRow() === 0) {
    sh.appendRow(header);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, header.length).setFontWeight('bold');
  }
  return sh;
}

/* =================== 요청 처리 =================== */

function doGet(e) {
  return handle_(function () {
    ensureReady_();
    const action = (e && e.parameter && e.parameter.action) || 'status';
    if (action === 'status') return publicStatus_();
    throw new UserError('알 수 없는 요청입니다.');
  });
}

function doPost(e) {
  return handle_(function () {
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    ensureReady_();
    if (body.action === 'submit') return submit_(body);
    if (body.action === 'initPassword') return withLock_(function () { return initPassword_(body.password); });
    if (body.action === 'template') return template_(body.type);
    checkAdmin_(body.password);
    switch (body.action) {
      case 'adminData': return adminData_();
      case 'saveRoster': return withLock_(function () { return saveRoster_(body.rows || []); });
      case 'saveTargets': return withLock_(function () { return saveTargets_(body.targets || {}); });
      case 'saveSettings': return withLock_(function () { return saveSettings_(body.settings || {}); });
      case 'deleteSubmission': return withLock_(function () { return deleteSubmission_(body.subId); });
      case 'uploadTemplate': return withLock_(function () { return uploadTemplate_(body); });
      case 'deleteTemplate': return withLock_(function () { return deleteTemplate_(body.type); });
      case 'login': return { ok: true };
      case 'changePassword': return withLock_(function () { return setPassword_(body.newPassword); });
    }
    throw new UserError('알 수 없는 요청입니다.');
  });
}

function UserError(message) { this.message = message; this.userError = true; }

function handle_(fn) {
  let out;
  try {
    out = fn();
    if (!out || out.ok === undefined) out = Object.assign({ ok: true }, out || {});
  } catch (err) {
    if (!err.userError) console.error(err && err.stack || err);
    out = { ok: false, error: err.userError ? err.message : '서버 오류가 났습니다. 잠시 후 다시 시도해 주세요. (' + (err && err.message) + ')' };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new UserError('지금 제출하는 사람이 많아요. 잠시 후 다시 시도해 주세요.');
  try { return fn(); } finally { lock.releaseLock(); }
}

function hasPassword_() { return !!PropertiesService.getScriptProperties().getProperty('ADMIN_PASSWORD'); }

/** 처음 한 번: 관리자 비밀번호 정하기 (이미 있으면 거절) */
function initPassword_(password) {
  if (hasPassword_()) throw new UserError('이미 비밀번호가 정해져 있어요. 비밀번호로 들어가세요.');
  return setPassword_(password);
}

function setPassword_(password) {
  password = String(password || '');
  if (password.length < 6) throw new UserError('비밀번호는 6자 이상으로 정해 주세요.');
  PropertiesService.getScriptProperties().setProperty('ADMIN_PASSWORD', password);
  return {};
}

function checkAdmin_(password) {
  const real = PropertiesService.getScriptProperties().getProperty('ADMIN_PASSWORD');
  if (!real) throw new UserError('관리자 비밀번호를 아직 정하지 않았어요. 교사용 페이지에서 먼저 정해 주세요.');
  if (!password || password !== real) {
    Utilities.sleep(1500);
    throw new UserError('비밀번호가 틀렸습니다.');
  }
}

/* =================== 데이터 읽기 =================== */

function sheet_(name) {
  const sh = ss_().getSheetByName(name);
  if (!sh) throw new UserError('서버 설정이 끝나지 않았습니다. setup 함수를 먼저 실행해 주세요.');
  return sh;
}

function rows_(name) {
  const sh = sheet_(name);
  const n = sh.getLastRow();
  if (n < 2) return [];
  return sh.getRange(2, 1, n - 1, sh.getLastColumn()).getValues();
}

function readSettings_() {
  const sh = ss_().getSheetByName(SHEET_SETTINGS);
  const out = {};
  if (!sh || sh.getLastRow() < 2) return out;
  sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().forEach(function (r) {
    if (r[0]) out[String(r[0])] = String(r[1]);
  });
  return out;
}

function settings_() { return Object.assign({}, DEFAULT_SETTINGS, readSettings_()); }

const truthy_ = function (v) { return v === true || String(v).toUpperCase() === 'TRUE' || v === 'O' || v === 1; };

function students_() {
  return rows_(SHEET_STUDENTS).filter(function (r) { return String(r[0]).trim(); }).map(function (r) {
    return {
      id: String(r[0]).trim(),
      name: String(r[1]).trim(),
      targets: { hakjong: truthy_(r[2]), foreign: truthy_(r[3]), interview: truthy_(r[4]) },
    };
  });
}

function submissions_() {
  return rows_(SHEET_SUBS).filter(function (r) { return r[0]; }).map(function (r) {
    return {
      subId: String(r[0]), time: r[1] instanceof Date ? r[1].getTime() : Number(r[1]) || 0,
      studentId: String(r[2]), name: String(r[3]), type: String(r[4]), fileName: String(r[5]),
      fileId: String(r[6]), univ: String(r[7]), dept: String(r[8]), warnings: String(r[9] || ''),
    };
  });
}

function publicSettings_(s) {
  return {
    title: s.title, deadline: s.deadline ? Number(s.deadline) : null,
    minQA: Number(s.minQA) || 2,
    forbiddenWords: String(s.forbiddenWords || '').split(',').map(function (w) { return w.trim(); }).filter(String),
    folderReady: !!(s.folderRoot || (s.folder_hakjong && s.folder_foreign && s.folder_interview)),
    templates: templateNames_(s),
    version: SERVER_VERSION,
  };
}

/** 공개 현황용 이름 가리기: 김하늘 → 김*늘, 이도 → 이* */
function maskName_(name) {
  const c = Array.from(String(name || ''));
  if (c.length <= 1) return c.join('');
  if (c.length === 2) return c[0] + '*';
  return c[0] + new Array(c.length - 1).join('*') + c[c.length - 1];
}

/** 종류별 양식 파일 이름 (없으면 null) */
function templateNames_(s) {
  const out = {};
  TYPE_IDS.forEach(function (t) { out[t] = s['template_' + t] ? (s['templateName_' + t] || '양식') : null; });
  return out;
}

function publicStatus_() {
  const subs = submissions_();
  const students = students_().map(function (st) {
    const mine = subs.filter(function (s) { return s.studentId === st.id; });
    const status = {};
    TYPE_IDS.forEach(function (t) {
      const list = mine.filter(function (s) { return s.type === t; });
      status[t] = { count: list.length, last: list.length ? Math.max.apply(null, list.map(function (s) { return s.time; })) : null };
    });
    return { id: st.id, name: maskName_(st.name), targets: st.targets, status: status };
  });
  return { settings: publicSettings_(settings_()), students: students, needsPassword: !hasPassword_(), now: Date.now() };
}

/* =================== 학생 제출 =================== */

function submit_(b) {
  const type = String(b.type || '');
  if (!TYPES[type]) throw new UserError('제출 종류가 올바르지 않습니다.');
  const s = settings_();
  if (s.deadline && Date.now() > Number(s.deadline)) throw new UserError('제출 마감 시간이 지났습니다. 선생님께 문의하세요.');
  if (!hasPassword_()) throw new UserError('선생님이 아직 제출 준비를 마치지 않았어요.');

  const student = students_().filter(function (x) { return x.id === String(b.studentId || '').trim(); })[0];
  if (!student) throw new UserError('명렬표에 없는 학번입니다.');

  const fileName = String(b.fileName || '');
  const ext = (/\.(hwpx?)$/i.exec(fileName) || [])[1];
  if (!ext) throw new UserError('한글 파일(.hwp, .hwpx)만 제출할 수 있어요.');
  const bytes = Utilities.base64Decode(String(b.data || ''));
  if (!bytes.length) throw new UserError('파일이 비어 있어요.');
  if (bytes.length > MAX_BYTES) throw new UserError('파일이 너무 커요. (최대 20MB)');
  const isOle = (bytes[0] & 0xff) === 0xd0 && (bytes[1] & 0xff) === 0xcf;
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  if (!isOle && !isZip) throw new UserError('한글 파일이 아니에요. 확장자만 바꾼 파일은 받을 수 없어요.');

  return withLock_(function () {
    const folder = targetFolder_(s, type);
    const check = b.check || {};
    const univ = String(check.univ || '').slice(0, 60);
    const dept = String(check.dept || '').slice(0, 60);
    const warnings = (check.warnings || []).map(String).join('\n').slice(0, 2000);
    const existing = submissions_().filter(function (x) { return x.studentId === student.id && x.type === type; });

    let name = student.id + '_' + student.name + '_' + TYPES[type].file;
    if (TYPES[type].multiple) name += '_' + (univ || '대학명없음') + '_' + (existing.length + 1);
    name = name.replace(/[\\/:*?"<>|\n\r]/g, '').trim() + '.' + ext.toLowerCase();

    const mime = ext.toLowerCase() === 'hwp' ? 'application/x-hwp' : 'application/hwp+zip';
    const file = folder.createFile(Utilities.newBlob(bytes, mime, name));

    const sh = sheet_(SHEET_SUBS);
    if (!TYPES[type].multiple && existing.length) {
      // 다시 제출: 이전 파일은 휴지통으로 (30일간 복구 가능), 기록은 덮어쓰기
      existing.forEach(function (old) {
        try { DriveApp.getFileById(old.fileId).setTrashed(true); } catch (err) { /* 이미 지워짐 */ }
      });
      deleteSubRows_(existing.map(function (x) { return x.subId; }));
    }
    const subId = Utilities.getUuid().slice(0, 8);
    sh.appendRow([subId, new Date(), "'" + student.id, student.name, type, name, file.getId(), univ, dept, warnings]);
    return { fileName: name, replaced: !TYPES[type].multiple && existing.length > 0 };
  });
}

function targetFolder_(s, type) {
  const id = s['folder_' + type];
  if (id) return DriveApp.getFolderById(id);
  if (!s.folderRoot) throw new UserError('선생님이 아직 저장 폴더를 지정하지 않았어요. 선생님께 알려 주세요.');
  const root = DriveApp.getFolderById(s.folderRoot);
  const it = root.getFoldersByName(TYPES[type].name);
  return it.hasNext() ? it.next() : root.createFolder(TYPES[type].name);
}

function deleteSubRows_(ids) {
  const sh = sheet_(SHEET_SUBS);
  const values = sh.getRange(1, 1, sh.getLastRow(), 1).getValues();
  for (let i = values.length - 1; i >= 1; i--) {
    if (ids.indexOf(String(values[i][0])) >= 0) sh.deleteRow(i + 1);
  }
}

/* =================== 관리자 =================== */

function adminData_() {
  const s = settings_();
  const folders = {};
  ['folderRoot', 'folder_hakjong', 'folder_foreign', 'folder_interview'].forEach(function (k) {
    if (!s[k]) return;
    try {
      const f = DriveApp.getFolderById(s[k]);
      folders[k] = { id: s[k], name: f.getName(), url: f.getUrl() };
    } catch (err) {
      folders[k] = { id: s[k], name: '(폴더에 접근할 수 없음)', url: '' };
    }
  });
  const subs = submissions_().map(function (x) {
    return Object.assign(x, { url: 'https://drive.google.com/file/d/' + x.fileId + '/view' });
  });
  return {
    settings: Object.assign(publicSettings_(s), { forbiddenWordsText: s.forbiddenWords }),
    folders: folders,
    students: students_(),
    submissions: subs,
    sheetUrl: ss_().getUrl(),
  };
}

function saveRoster_(rows) {
  const clean = [];
  const seen = {};
  rows.forEach(function (r) {
    const id = String(r.id || '').trim();
    const name = String(r.name || '').trim();
    if (!id || !name || seen[id]) return;
    seen[id] = true;
    clean.push({ id: id, name: name });
  });
  if (!clean.length) throw new UserError('명렬표에 학생이 없어요. 학번과 이름을 확인해 주세요.');
  const old = {};
  students_().forEach(function (st) { old[st.id] = st; });
  clean.sort(function (a, b) { return a.id.localeCompare(b.id, 'ko', { numeric: true }); });
  const values = clean.map(function (r) {
    const o = old[r.id];
    const t = o ? o.targets : { hakjong: false, foreign: false, interview: false };
    return ["'" + r.id, r.name, t.hakjong, t.foreign, t.interview];
  });
  const sh = sheet_(SHEET_STUDENTS);
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, STUDENT_HEADER.length).clearContent();
  sh.getRange(2, 1, values.length, STUDENT_HEADER.length).setValues(values);
  return { count: values.length };
}

function saveTargets_(targets) {
  const sh = sheet_(SHEET_STUDENTS);
  const n = sh.getLastRow();
  if (n < 2) return { count: 0 };
  const range = sh.getRange(2, 1, n - 1, STUDENT_HEADER.length);
  const values = range.getValues();
  values.forEach(function (r) {
    const t = targets[String(r[0]).trim()];
    if (!t) return;
    r[2] = !!t.hakjong; r[3] = !!t.foreign; r[4] = !!t.interview;
  });
  // 학번이 숫자로 바뀌지 않게 다시 텍스트로
  values.forEach(function (r) { r[0] = "'" + String(r[0]); });
  range.setValues(values);
  return { count: values.length };
}

function folderIdFromLink_(link) {
  link = String(link || '').trim();
  if (!link) return '';
  const m = /\/folders\/([\w-]{10,})/.exec(link) || /[?&]id=([\w-]{10,})/.exec(link) || /^([\w-]{10,})$/.exec(link);
  if (!m) throw new UserError('드라이브 폴더 링크가 올바르지 않아요: ' + link);
  try {
    DriveApp.getFolderById(m[1]).getName();
  } catch (err) {
    throw new UserError('이 폴더에 접근할 수 없어요. 선생님 계정의 드라이브 폴더인지 확인해 주세요: ' + link);
  }
  return m[1];
}

function saveSettings_(input) {
  const s = readSettings_();
  const allowed = ['title', 'deadline', 'minQA', 'forbiddenWords'];
  allowed.forEach(function (k) { if (k in input) s[k] = String(input[k] == null ? '' : input[k]); });
  ['folderRoot', 'folder_hakjong', 'folder_foreign', 'folder_interview'].forEach(function (k) {
    if (k in input) s[k] = folderIdFromLink_(input[k]);
  });
  writeSettings_(s);
  return {};
}

/** 설정 시트에 값 덮어쓰기 (주어진 항목만 바꾸고 나머지는 그대로) */
function writeSettings_(changes) {
  const s = Object.assign(readSettings_(), changes);
  const sh = sheet_(SHEET_SETTINGS);
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 2).clearContent();
  const keys = Object.keys(Object.assign({}, DEFAULT_SETTINGS, s));
  sh.getRange(2, 1, keys.length, 2).setValues(keys.map(function (k) {
    return [k, "'" + (k in s ? s[k] : DEFAULT_SETTINGS[k])];
  }));
}

function deleteSubmission_(subId) {
  const sub = submissions_().filter(function (x) { return x.subId === String(subId); })[0];
  if (!sub) throw new UserError('제출 기록을 찾을 수 없어요.');
  try { DriveApp.getFileById(sub.fileId).setTrashed(true); } catch (err) { /* 이미 지워짐 */ }
  deleteSubRows_([sub.subId]);
  return {};
}

/* =================== 양식 파일 =================== */

const TEMPLATE_FOLDER = '양식 (학생 배포용)';

/** 학생이 양식을 내려받기: 공유 설정 없이 서버가 파일 내용을 대신 보내 줍니다. */
function template_(type) {
  type = String(type || '');
  if (!TYPES[type]) throw new UserError('양식 종류가 올바르지 않습니다.');
  const s = settings_();
  const id = s['template_' + type];
  if (!id) throw new UserError('선생님이 아직 이 양식을 올리지 않았어요.');
  let file;
  try { file = DriveApp.getFileById(id); } catch (err) { throw new UserError('양식 파일을 찾을 수 없어요. 선생님께 알려 주세요.'); }
  return { fileName: s['templateName_' + type] || file.getName(), data: Utilities.base64Encode(file.getBlob().getBytes()) };
}

function templateFolder_(s, type) {
  const parent = s.folderRoot ? DriveApp.getFolderById(s.folderRoot)
    : s['folder_' + type] ? DriveApp.getFolderById(s['folder_' + type]) : null;
  if (!parent) throw new UserError('저장 폴더를 먼저 지정해 주세요.');
  const it = parent.getFoldersByName(TEMPLATE_FOLDER);
  return it.hasNext() ? it.next() : parent.createFolder(TEMPLATE_FOLDER);
}

function uploadTemplate_(b) {
  const type = String(b.type || '');
  if (!TYPES[type]) throw new UserError('양식 종류가 올바르지 않습니다.');
  const fileName = String(b.fileName || '').replace(/[\\/:*?"<>|\n\r]/g, '').trim();
  const ext = (/\.(hwpx?)$/i.exec(fileName) || [])[1];
  if (!ext) throw new UserError('한글 파일(.hwp, .hwpx)만 올릴 수 있어요.');
  const bytes = Utilities.base64Decode(String(b.data || ''));
  if (!bytes.length) throw new UserError('파일이 비어 있어요.');
  if (bytes.length > MAX_BYTES) throw new UserError('파일이 너무 커요. (최대 20MB)');
  const s = settings_();
  const mime = ext.toLowerCase() === 'hwp' ? 'application/x-hwp' : 'application/hwp+zip';
  const file = templateFolder_(s, type).createFile(Utilities.newBlob(bytes, mime, fileName));
  if (s['template_' + type]) {
    try { DriveApp.getFileById(s['template_' + type]).setTrashed(true); } catch (err) { /* 이미 지워짐 */ }
  }
  writeSettings_({ ['template_' + type]: file.getId(), ['templateName_' + type]: fileName });
  return { fileName: fileName };
}

function deleteTemplate_(type) {
  type = String(type || '');
  if (!TYPES[type]) throw new UserError('양식 종류가 올바르지 않습니다.');
  const id = settings_()['template_' + type];
  if (id) { try { DriveApp.getFileById(id).setTrashed(true); } catch (err) { /* 이미 지워짐 */ } }
  writeSettings_({ ['template_' + type]: '', ['templateName_' + type]: '' });
  return {};
}

