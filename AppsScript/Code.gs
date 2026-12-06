const BASE_YEAR = 2026;
const MAX_CLASS_TEAMS = 99;
const LEGACY_TEAMS = Array.from({ length: 18 }, (_, index) => 'team-' + String(index + 1).padStart(2, '0'));
const ADMIN_CODE_PROPERTY = 'ARCHIVE_ADMIN_CODE';
const ADMIN_HASH_PROPERTY = 'ARCHIVE_ADMIN_PASSWORD_HASH';
const ADMIN_SALT_PROPERTY = 'ARCHIVE_ADMIN_PASSWORD_SALT';
const ADMIN_VAULT_PROPERTY = 'ARCHIVE_ADMIN_VAULT_KEY';
const ADMIN_ACTIONS = [
  'dashboard', 'createYear', 'projectBatch', 'access', 'editCode', 'registerEditCode',
  'adminComments', 'deleteComment', 'adminVault', 'rotateAdminPassword',
  'accessBatch', 'editCodeList',
];
const COVER_CHUNK_SIZE = 6000;
const COVER_CHUNKS = 3;
const PROJECT_REQUEST_LIMIT = 28000;
const PROPERTY_STORAGE_LIMIT = 500 * 1024;
const PROJECT_ACTIONS = ['project', 'githubSubmission', 'submissions'];
const COMMENT_LIMIT = 300;
const JUNIOR_MESSAGE_LIMIT = 500;

function newAdminKey_() {
  return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
}

function legacyAdminKey_(value) {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
}

function importedPassword_(value) {
  return typeof value === 'string' && value.length >= 8 && value.length <= 128 && !!value.trim() && !legacyAdminKey_(value);
}

function setupArchive() {
  const properties = PropertiesService.getScriptProperties();
  const lock = LockService.getScriptLock();
  lock.waitLock(5000);
  try {
    if (!properties.getProperty(ADMIN_CODE_PROPERTY) && !properties.getProperty(ADMIN_HASH_PROPERTY)) {
      properties.setProperty(ADMIN_CODE_PROPERTY, newAdminKey_());
    }
  } finally {
    lock.releaseLock();
  }
}

function doGet(event) {
  try {
    const { id, year, latest, detail, adminPassword } = (event && event.parameter) || {};
    const properties = PropertiesService.getScriptProperties();
    const values = properties.getProperties();
    if (adminPassword === '1') {
      const salt = values[ADMIN_SALT_PROPERTY] || '';
      const imported = !salt && importedPassword_(values[ADMIN_CODE_PROPERTY]);
      return json_({ ok: true, salt, ...(imported ? { imported: true } : {}) });
    }
    const archive = archive_(values, year, latest === '1');
    if (id && !archive.teams.some(team => team.id === id)) fail_('invalid', '이 연도에서 팀을 찾을 수 없습니다.');
    const projects = {};
    for (const team of archive.teams) {
      if (id && id !== team.id) continue;
      const key = projectKey_(archive.year, team.id);
      const record = recordFrom_(values[key]);
      if (!record.projectRevision) continue;
      projects[team.id] = publicProject_(record, key, values);
      if (id && detail === '1') Object.assign(projects[team.id], submissionLinks_(record));
    }
    const selected = year !== undefined || latest === '1' || detail === '1';
    const selection = selected ? { ...archive, activity: projectActivity_(archive.year, values, id) } : {};
    return json_({ ok: true, ...selection, projects });
  } catch (error) {
    return errorResponse_(error);
  }
}

function doPost(event) {
  try {
    const body = event && event.postData && event.postData.contents;
    if (typeof body !== 'string' || body.length > PROJECT_REQUEST_LIMIT * MAX_CLASS_TEAMS * 2) {
      fail_('invalid', '요청 내용을 확인해 주세요.');
    }
    let request;
    try {
      request = JSON.parse(body);
    } catch {
      fail_('invalid', '요청 내용을 읽을 수 없습니다.');
    }
    const action = request?.action;
    const limit = action === 'accessBatch' ? MAX_CLASS_TEAMS * 2 * 320 : PROJECT_REQUEST_LIMIT;
    if (action !== 'projectBatch' && body.length > limit) {
      fail_('invalid', '요청 내용을 확인해 주세요.');
    }
    const properties = PropertiesService.getScriptProperties();
    if (['session', 'dashboard', 'editCode', 'adminComments', 'adminVault', 'editCodeList'].includes(action)) {
      return json_({ ok: true, ...dispatch_(request, properties) });
    }
    const lock = LockService.getScriptLock();
    lock.waitLock(5000);
    try {
      return json_({ ok: true, ...dispatch_(request, properties) });
    } finally {
      lock.releaseLock();
    }
  } catch (error) {
    return errorResponse_(error);
  }
}

function yearProperty_(year) {
  return 'archive-year:' + year;
}

function projectKey_(year, id) {
  return year === BASE_YEAR ? id : year + ':' + id;
}

function archive_(values, selection, latest = false) {
  const years = Object.keys(values)
    .map(key => /^archive-year:(\d{4})$/.exec(key))
    .filter(Boolean)
    .map(match => Number(match[1]));
  years.push(BASE_YEAR);
  years.sort((left, right) => right - left);
  if (selection !== undefined && !/^\d{4}$/.test(String(selection))) {
    fail_('invalid', '연도를 확인해 주세요.');
  }
  const year = selection === undefined ? (latest ? years[0] : BASE_YEAR) : Number(selection);
  if (!years.includes(year)) fail_('invalid', '등록된 연도가 아닙니다.');
  if (year === BASE_YEAR) return { year, years, teams: LEGACY_TEAMS.map(id => ({ id })) };

  const { front, back } = JSON.parse(values[yearProperty_(year)]);
  const teams = [];
  for (const [section, count] of [['front', front], ['back', back]]) {
    for (let number = 1; number <= count; number += 1) {
      teams.push({ id: 'team-' + String(teams.length + 1).padStart(2, '0'), section, number });
    }
  }
  return { year, years, teams };
}

function dashboard_(archive, values) {
  const teams = archive.teams.map(team => {
    const key = projectKey_(archive.year, team.id);
    const record = recordFrom_(values[key]);
    return {
      ...team, title: record.project.title, ...submissionLinks_(record),
      liveRevision: record.projectRevision, access: accessState_(record),
      ...(record.projectRevision ? { project: publicProject_(record, key, values) } : {}),
    };
  });
  return { ...archive, teams, activity: projectActivity_(archive.year, values) };
}

function validRoster_(front, back) {
  return [front, back].every(count => Number.isInteger(count) && count >= 0 && count <= MAX_CLASS_TEAMS) && front + back > 0;
}

function createYear_(request, properties, values) {
  const { year, front, back } = request;
  if (!Number.isInteger(year) || year <= BASE_YEAR || year > 9999) {
    fail_('invalid', '추가할 연도를 네 자리 숫자로 입력해 주세요.');
  }
  if (!validRoster_(front, back)) {
    fail_('invalid', '분반별 팀 수를 0~99팀 범위에서 입력해 주세요. 한 팀 이상이 필요합니다.');
  }
  const key = yearProperty_(year);
  if (Object.prototype.hasOwnProperty.call(values, key)) fail_('conflict', '이미 등록된 연도입니다.');
  saveEntries_(properties, values, { [key]: JSON.stringify({ front, back }) });
  return dashboard_(archive_(values, year), values);
}

function rotateAdminPassword_(request, properties, values) {
  const { nextToken, salt } = request;
  if (typeof nextToken !== 'string' || !/^[a-f0-9]{64}$/.test(nextToken) || equal_(request.token, nextToken)
    || typeof salt !== 'string' || !/^[a-f0-9]{32}$/.test(salt) || salt === values[ADMIN_SALT_PROPERTY]) {
    fail_('invalid', '새 관리자 비밀번호를 다시 입력해 주세요.');
  }
  // Keep the original encryption key for previously issued team codes.
  const originalKey = values[ADMIN_CODE_PROPERTY];
  const vaultKey = values[ADMIN_VAULT_PROPERTY] || (legacyAdminKey_(originalKey) ? originalKey : newAdminKey_());
  saveEntries_(properties, values, {
    [ADMIN_VAULT_PROPERTY]: vaultKey,
    [ADMIN_HASH_PROPERTY]: hash_(nextToken),
    [ADMIN_SALT_PROPERTY]: salt,
    [ADMIN_CODE_PROPERTY]: '',
  });
  return {};
}

function dispatch_(request, properties) {
  if (!request || typeof request !== 'object') fail_('invalid', '요청 내용을 확인해 주세요.');
  if (typeof request.token !== 'string' || !/^(?:[a-f0-9]{64}|[a-f0-9]{48})$/.test(request.token)) {
    fail_('forbidden', '관리자 키 또는 이 팀의 편집 코드를 확인해 주세요.');
  }

  const values = properties.getProperties();
  const adminHash = values[ADMIN_HASH_PROPERTY];
  const adminCode = values[ADMIN_CODE_PROPERTY];
  const admin = request.token.length === 64 && (adminHash
    ? equal_(adminHash, hash_(request.token))
    : !!adminCode && equal_(importedPassword_(adminCode) ? hash_(adminCode) : adminCode, request.token));
  if (ADMIN_ACTIONS.includes(request.action) && !admin) {
    fail_('forbidden', '관리자 비밀번호가 올바르지 않습니다.');
  }
  if (request.action === 'rotateAdminPassword') return rotateAdminPassword_(request, properties, values);
  if (request.action === 'adminVault') return { vaultKey: values[ADMIN_VAULT_PROPERTY] || '' };
  if (request.action === 'createYear') return createYear_(request, properties, values);

  const archive = archive_(values, request.year, request.action === 'dashboard' && request.latest === true);
  if (request.action === 'dashboard') return dashboard_(archive, values);
  if (request.action === 'projectBatch') return saveProjects_(properties, values, archive, request.changes);
  if (request.action === 'accessBatch') return openTeams_(request, archive, properties, values);
  if (request.action === 'editCodeList') return teamCodeList_(archive, values);

  if (!archive.teams.some(team => team.id === request.id)) fail_('invalid', '이 연도에서 팀을 찾을 수 없습니다.');
  if (request.action === 'adminComments') return { activity: projectActivity_(archive.year, values, request.id, true) };
  if (request.action === 'deleteComment') return deleteComment_(request, archive, properties, values);
  if (request.action === 'comment' || request.action === 'like') {
    return saveActivity_(request, archive, properties, values);
  }
  const key = projectKey_(archive.year, request.id);
  const record = recordFrom_(values[key]);
  const editor = !admin && teamEditingOpen_(record) && /^[a-f0-9]{48}$/.test(request.token)
    && equal_(record.editHash, hash_(request.token));
  if (!admin && !editor) fail_('forbidden', '이 팀의 편집 코드가 올바르지 않거나 만료되었습니다.');

  if (request.action === 'session') {
    const session = { role: admin ? 'admin' : 'editor', ...submissionLinks_(record) };
    if (admin) session.access = accessState_(record);
    return session;
  }
  if (['access', 'editCode', 'registerEditCode'].includes(request.action) && request.revision !== record.accessRevision) {
    fail_('conflict', '권한이 변경되었습니다. 페이지를 새로고침해 주세요.');
  }

  if (request.action === 'editCode' || request.action === 'registerEditCode') {
    if (!teamEditingOpen_(record)) fail_('invalid', '팀 편집 권한을 먼저 열어 주세요.');
    if (request.action === 'editCode') {
      const vaultKey = values[ADMIN_VAULT_PROPERTY];
      return { codeBox: record.editCodeBox || '', ...(vaultKey ? { vaultKey } : {}) };
    }

    if (typeof request.code !== 'string' || !/^[a-f0-9]{48}$/.test(request.code)
      || !equal_(record.editHash, hash_(request.code))) {
      fail_('invalid', '현재 발급된 편집 코드와 일치하는지 확인해 주세요.');
    }
    record.editCodeBox = editCodeBox_(request.codeBox);
    saveEntries_(properties, values, recordEntries_(key, record, null));
    return {};
  }

  if (request.action === 'access') {
    if (typeof request.enabled !== 'boolean') fail_('invalid', '편집 권한 상태를 확인해 주세요.');
    if (request.enabled && (typeof request.code !== 'string' || !/^[a-f0-9]{48}$/.test(request.code))) {
      fail_('invalid', '최신 페이지에서 새 팀 편집 코드를 발급해 주세요.');
    }
    setTeamAccess_(record, request.enabled, request.code, request.codeBox);
    saveEntries_(properties, values, recordEntries_(key, record, null));
    return { access: accessState_(record) };
  }

  if (!PROJECT_ACTIONS.includes(request.action)) fail_('invalid', '지원하지 않는 요청입니다.');
  if (request.action !== 'project' && !admin) fail_('forbidden', '관리자만 대시보드에서 제출 링크를 변경할 수 있습니다.');
  const coverChange = updateProject_(record, request);
  saveEntries_(properties, values, recordEntries_(key, record, coverChange));
  const project = request.action === 'project'
    ? publicProject_(record, key, values)
    : { ...submissionStatus_(record), revision: record.projectRevision };
  if (request.action === 'submissions' && Object.prototype.hasOwnProperty.call(request.fields, 'projectUrl')) {
    project.projectUrl = record.project.projectUrl;
  }
  return { project, ...submissionLinks_(record) };
}

function setTeamAccess_(record, enabled, code, codeBox) {
  record.editingEnabled = enabled;
  record.editHash = enabled ? hash_(code) : '';
  if (enabled && codeBox !== undefined) record.editCodeBox = editCodeBox_(codeBox);
  else delete record.editCodeBox;
  record.accessRevision += 1;
}

function openTeams_(request, archive, properties, values) {
  const { changes } = request;
  if (!Array.isArray(changes) || changes.length < 1 || changes.length > archive.teams.length) {
    fail_('invalid', '편집을 열 팀을 확인해 주세요.');
  }
  const teamIds = new Set(archive.teams.map(team => team.id));
  const seen = new Set();
  const entries = {};
  const accesses = [];
  for (const change of changes) {
    if (!change || !teamIds.has(change.id) || seen.has(change.id)
      || typeof change.code !== 'string' || !/^[a-f0-9]{48}$/.test(change.code) || typeof change.codeBox !== 'string') {
      fail_('invalid', '일괄 발급할 팀 편집 코드를 확인해 주세요.');
    }
    const { id, revision, code, codeBox } = change;
    const key = projectKey_(archive.year, id);
    const record = recordFrom_(values[key]);
    if (revision !== record.accessRevision || teamEditingOpen_(record)) {
      fail_('conflict', '팀 권한이 먼저 변경되었습니다. 새로고침한 뒤 다시 시도해 주세요.');
    }
    seen.add(id);
    setTeamAccess_(record, true, code, codeBox);
    Object.assign(entries, recordEntries_(key, record, null));
    accesses.push({ id, access: accessState_(record) });
  }
  saveEntries_(properties, values, entries);
  return { accesses };
}

function teamCodeList_(archive, values) {
  const codes = archive.teams.map(({ id }) => {
    const record = recordFrom_(values[projectKey_(archive.year, id)]);
    const { enabled, revision } = accessState_(record);
    return { id, enabled, revision, codeBox: enabled ? record.editCodeBox || '' : '' };
  });
  return { codes, vaultKey: values[ADMIN_VAULT_PROPERTY] || '' };
}

function reactionActor_(years, values, token) {
  if (!/^[a-f0-9]{48}$/.test(token)) fail_('forbidden', '사용 중인 팀 편집 코드를 입력해 주세요.');
  const hash = hash_(token);
  let actor;
  for (const [key, value] of Object.entries(values)) {
    const match = /^(?:(\d{4}):)?(team-\d{2,3})$/.exec(key);
    if (!match) continue;
    const year = match[1] ? Number(match[1]) : BASE_YEAR;
    if (!years.includes(year)) continue;
    const record = recordFrom_(value);
    if (teamEditingOpen_(record) && equal_(record.editHash, hash)) {
      if (actor) fail_('conflict', '같은 코드가 여러 팀에 연결되어 있습니다. 관리자에게 문의해 주세요.');
      actor = { year, id: match[2] };
    }
  }
  if (!actor) fail_('forbidden', '사용 중인 팀 편집 코드를 확인해 주세요.');
  return actor;
}

function projectActivity_(year, values, id, includeCommentIds = false) {
  const counts = {};
  const comments = [];
  const prefix = 'engagement:' + year + ':';
  for (const [key, value] of Object.entries(values)) {
    if (!key.startsWith(prefix)) continue;
    const teamId = key.split(':')[2];
    if (id && teamId !== id) continue;
    const entry = JSON.parse(value);
    const total = counts[teamId] || (counts[teamId] = { likes: 0, comments: 0 });
    if (entry.liked) total.likes += 1;
    if (entry.comment) {
      total.comments += 1;
      if (id) {
        const comment = { text: entry.comment, date: entry.date };
        if (includeCommentIds) comment.id = key.slice(prefix.length + id.length + 1);
        comments.push(comment);
      }
    }
  }
  if (id) return { counts, comments: comments.sort((left, right) => right.date.localeCompare(left.date)) };
  return { counts };
}

function deleteComment_(request, archive, properties, values) {
  const { id, commentId } = request;
  if (typeof commentId !== 'string' || !/^\d{4}:team-\d{2,3}$/.test(commentId)) {
    fail_('invalid', '삭제할 댓글을 확인해 주세요.');
  }
  const key = ['engagement', archive.year, id, commentId].join(':');
  const entry = values[key] ? JSON.parse(values[key]) : {};
  if (entry.comment) {
    delete entry.comment;
    delete entry.date;
    entry.commentRemoved = true;
    saveEntries_(properties, values, { [key]: JSON.stringify(entry) });
  }
  return { activity: projectActivity_(archive.year, values, id, true) };
}

function saveActivity_(request, archive, properties, values) {
  const actor = reactionActor_(archive.years, values, request.token);
  const key = ['engagement', archive.year, request.id, actor.year, actor.id].join(':');
  const entry = values[key] ? JSON.parse(values[key]) : {};
  let already;
  if (request.action === 'like') {
    already = entry.liked === true;
    entry.liked = true;
  } else {
    const comment = text_(request.comment, COMMENT_LIMIT, true);
    already = entry.comment === comment;
    if (entry.commentRemoved || (entry.comment && !already)) {
      fail_('duplicate', '이 팀의 편집 코드로 이미 댓글을 남겼습니다.');
    }
    entry.comment = comment;
    if (!already) entry.date = new Date().toISOString();
  }
  if (!already) saveEntries_(properties, values, { [key]: JSON.stringify(entry) });
  return { already, activity: projectActivity_(archive.year, values, request.id) };
}

function saveProjects_(properties, values, archive, changes) {
  if (!Array.isArray(changes) || changes.length < 1 || changes.length > archive.teams.length) {
    fail_('invalid', '저장할 팀을 확인해 주세요.');
  }
  const ids = new Set(archive.teams.map(team => team.id));
  const pending = {};
  const records = new Map();
  for (const change of changes) {
    if (!change || !ids.has(change.id) || records.has(change.id)
      || !PROJECT_ACTIONS.includes(change.action)) {
      fail_('invalid', '저장할 팀 정보를 확인해 주세요.');
    }
    const key = projectKey_(archive.year, change.id);
    const record = recordFrom_(values[key]);
    try {
      const coverChange = updateProject_(record, change);
      Object.assign(pending, recordEntries_(key, record, coverChange));
    } catch (error) {
      error.archiveTeamId = change.id;
      throw error;
    }
    records.set(change.id, record);
  }
  saveEntries_(properties, values, pending);
  const projects = [...records].map(([id, record]) => ({
    id, project: publicProject_(record, projectKey_(archive.year, id), values), ...submissionLinks_(record),
  }));
  return { projects };
}

function updateProject_(record, request) {
  if (request.revision !== record.projectRevision) fail_('conflict', '다른 변경이 먼저 저장되었습니다. 페이지를 새로고침해 주세요.');
  const fields = request.fields;
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)) fail_('invalid', '저장할 내용을 확인해 주세요.');
  const hasGitHub = Object.prototype.hasOwnProperty.call(fields, 'githubUrl');
  const hasPpt = Object.prototype.hasOwnProperty.call(fields, 'pptUrl');
  const hasResult = Object.prototype.hasOwnProperty.call(fields, 'projectUrl');
  if (request.action === 'submissions' && !hasGitHub && !hasPpt && !hasResult) {
    fail_('invalid', '제출할 링크를 확인해 주세요.');
  }
  if (request.action === 'githubSubmission' || hasGitHub) record.githubUrl = githubUrl_(fields.githubUrl);
  if (request.action !== 'githubSubmission' && hasPpt) {
    record.pptUrl = url_(fields.pptUrl, false, 'PPT 파일 링크에 유효한 HTTP 또는 HTTPS 주소를 입력해 주세요.');
  }
  if (request.action === 'project' || (request.action === 'submissions' && hasResult)) {
    record.project.projectUrl = url_(fields.projectUrl, false, '결과물 링크에 유효한 HTTP 또는 HTTPS 주소를 입력해 주세요.');
  }

  let coverChange = null;
  if (request.action === 'project') {
    record.project.title = text_(fields.title, 120, true);
    record.project.description = text_(fields.description, 2400);
    if (Object.prototype.hasOwnProperty.call(fields, 'messageToJuniors')) {
      record.project.messageToJuniors = text_(fields.messageToJuniors, JUNIOR_MESSAGE_LIMIT);
    }
    record.project.members = members_(fields.members);
    if (Object.prototype.hasOwnProperty.call(fields, 'coverImage')) {
      coverChange = coverImage_(fields.coverImage);
      record.project.imageUrl = '';
    } else if (!record.coverParts && typeof fields.imageUrl === 'string') {
      record.project.imageUrl = url_(fields.imageUrl, true);
    }
    record.project.sample = false;
  }
  record.projectRevision += 1;
  return coverChange;
}

function members_(value) {
  const members = text_(value, 1420);
  if (members && (members.split('\n').length > 20 || members.split('\n').some(name => !name || name.length > 70))) {
    fail_('invalid', '팀 구성원은 이름당 70자, 최대 20명까지 입력할 수 있습니다.');
  }
  return members;
}

function text_(value, limit, required) {
  if (typeof value !== 'string' || value.length > limit || (required && !value.trim())) {
    fail_('invalid', '입력 내용과 글자 수를 확인해 주세요.');
  }
  return value.trim();
}

function url_(value, image, message = '프로젝트 링크 또는 대표 이미지 주소를 확인해 주세요.') {
  const text = text_(value, 1200, false);
  if (!text) return '';
  const parts = /^(https?):\/\/([^/?#\s]+)(?:[/?#][^\s]*)?$/i.exec(text);
  if (!parts || parts[2].includes('@') || text.includes('\\') || (image && parts[1].toLowerCase() !== 'https')) {
    fail_('invalid', message);
  }
  return text;
}

function githubUrl_(value) {
  const address = text_(value, 500, false);
  if (!address) return '';
  const match = /^https:\/\/(?:www\.)?github\.com\/([a-z\d-]{1,39})\/([a-z\d_.-]+)(?:\/[^\s?#\\]*)?(?:[?#][^\s\\]*)?$/i.exec(address);
  if (!match || ['.', '..'].includes(match[2])) fail_('invalid', 'GitHub 저장소 주소를 입력해 주세요.');
  return address;
}

function coverImage_(value) {
  if (value === null) return '';
  const match = typeof value === 'string' && value.length <= COVER_CHUNK_SIZE * COVER_CHUNKS
    && /^data:image\/(webp|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match || match[2].length % 4) fail_('invalid', '대표 이미지 파일 형식 또는 크기를 확인해 주세요.');
  const bytes = Utilities.base64Decode(match[2]).map(byte => byte & 255);
  const webp = bytes.length > 12 && String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF'
    && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP';
  const jpeg = bytes.length > 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  if (match[1] === 'webp' ? !webp : !jpeg) fail_('invalid', '이미지 파일을 다시 선택해 주세요.');
  return value;
}

function editCodeBox_(value) {
  if (typeof value !== 'string' || !/^v1:[a-f0-9]{24}:[a-f0-9]{80}$/.test(value)) {
    fail_('invalid', '편집 코드를 등록하지 못했습니다. 페이지를 새로고침한 뒤 다시 시도해 주세요.');
  }
  return value;
}

function equal_(a, b) {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let index = 0; index < a.length; index += 1) difference |= a.charCodeAt(index) ^ b.charCodeAt(index);
  return difference === 0;
}

function hash_(value) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, value, Utilities.Charset.UTF_8)
    .map(byte => (byte & 255).toString(16).padStart(2, '0')).join('');
}

function recordFrom_(value) {
  return value ? JSON.parse(value) : { editingEnabled: false, accessRevision: 0, projectRevision: 0, project: {} };
}

function teamEditingOpen_(record) {
  return record.editingEnabled === true && typeof record.editHash === 'string' && record.editHash.length === 64;
}

function accessState_(record) {
  return { enabled: teamEditingOpen_(record), revision: record.accessRevision };
}

function submissionLinks_(record) {
  return { githubUrl: record.githubUrl || '', pptUrl: record.pptUrl || '' };
}

function submissionStatus_(record) {
  return { githubSubmitted: !!record.githubUrl, pptSubmitted: !!record.pptUrl };
}

function publicProject_(record, id, values) {
  const { codeSubmission, pptSubmission, pptUrl, ...project } = record.project;
  const image = [];
  for (let index = 0; index < (record.coverParts || 0); index += 1) {
    image.push(values[coverKey_(id, index)] || '');
  }
  return {
    ...project, imageData: image.join(''), ...submissionStatus_(record), revision: record.projectRevision,
  };
}

function coverKey_(id, index) {
  return 'cover:' + id + ':' + index;
}

function saveEntries_(properties, values, entries) {
  const updated = { ...values, ...entries };
  const stored = Object.entries(updated).flat().join('');
  const capacityMessage = '아카이브 저장 공간이 부족합니다. 관리자에게 문의해 주세요.';
  if (Utilities.newBlob(stored).getBytes().length > PROPERTY_STORAGE_LIMIT) fail_('capacity', capacityMessage);
  try {
    properties.setProperties(entries, false);
  } catch (error) {
    if (/storage quota/i.test(String(error))) fail_('capacity', capacityMessage);
    throw error;
  }
  Object.assign(values, entries);
}

function recordEntries_(id, record, coverChange) {
  const entries = {};
  if (coverChange !== null) {
    record.coverParts = Math.ceil(coverChange.length / COVER_CHUNK_SIZE);
    for (let index = 0; index < COVER_CHUNKS; index += 1) {
      const start = index * COVER_CHUNK_SIZE;
      entries[coverKey_(id, index)] = coverChange.slice(start, start + COVER_CHUNK_SIZE);
    }
  }
  const value = JSON.stringify(record);
  if (Utilities.newBlob(value, 'application/json').getBytes().length > 8800) {
    fail_('invalid', '저장할 내용이 너무 깁니다. 프로젝트 소개나 구성원 목록을 줄여 주세요.');
  }
  entries[id] = value;
  return entries;
}

function fail_(code, message) {
  const error = new Error(message);
  error.archiveCode = code;
  throw error;
}

function json_(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}

function errorResponse_(error) {
  return error.archiveCode
    ? json_({ ok: false, code: error.archiveCode, message: error.message, ...(error.archiveTeamId ? { teamId: error.archiveTeamId } : {}) })
    : json_({ ok: false, code: 'unavailable', message: '저장 서비스가 응답하지 않습니다. 잠시 후 다시 시도해 주세요.' });
}
