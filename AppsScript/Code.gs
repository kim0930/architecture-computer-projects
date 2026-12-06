const ARCHIVE_TEAMS = Array.from({ length: 18 }, (_, index) => 'team-' + String(index + 1).padStart(2, '0'));
const ADMIN_CODE_PROPERTY = 'ARCHIVE_ADMIN_CODE';
const COVER_CHUNK_SIZE = 6000;
const COVER_CHUNKS = 3;
const PROJECT_REQUEST_LIMIT = 28000;

function setupArchive() {
  const properties = PropertiesService.getScriptProperties();
  const lock = LockService.getScriptLock();
  lock.waitLock(5000);
  try {
    if (!properties.getProperty(ADMIN_CODE_PROPERTY)) {
      properties.setProperty(ADMIN_CODE_PROPERTY, (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''));
    }
  } finally {
    lock.releaseLock();
  }
}

function doGet(event) {
  try {
    const id = event && event.parameter && event.parameter.id;
    if (id && !ARCHIVE_TEAMS.includes(id)) fail_('invalid', '프로젝트가 올바르지 않습니다.');
    const values = PropertiesService.getScriptProperties().getProperties();
    const projects = {};
    for (const teamId of id ? [id] : ARCHIVE_TEAMS) {
      const record = recordFrom_(values[teamId]);
      if (record.projectRevision) projects[teamId] = publicProject_(record, teamId, values);
    }
    return json_({ ok: true, projects });
  } catch (error) {
    return errorResponse_(error);
  }
}

function doPost(event) {
  try {
    const body = event && event.postData && event.postData.contents;
    if (typeof body !== 'string' || body.length > PROJECT_REQUEST_LIMIT * ARCHIVE_TEAMS.length) fail_('invalid', '요청 내용을 확인해 주세요.');
    let request;
    try {
      request = JSON.parse(body);
    } catch {
      fail_('invalid', '요청 내용을 읽을 수 없습니다.');
    }
    if (request && request.action !== 'projectBatch' && body.length > PROJECT_REQUEST_LIMIT) {
      fail_('invalid', '요청 내용을 확인해 주세요.');
    }
    const properties = PropertiesService.getScriptProperties();
    if (request && ['session', 'dashboard'].includes(request.action)) {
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

function dispatch_(request, properties) {
  if (!request || typeof request !== 'object') fail_('invalid', '요청 내용을 확인해 주세요.');
  const adminCode = properties.getProperty(ADMIN_CODE_PROPERTY);
  if (typeof request.token !== 'string' || !/^(?:[a-f0-9]{64}|[a-f0-9]{48})$/.test(request.token)) {
    fail_('forbidden', '관리자 키 또는 이 팀의 편집 코드를 확인해 주세요.');
  }
  const admin = !!adminCode && equal_(adminCode, request.token);
  if (request.action === 'dashboard') {
    if (!admin) fail_('forbidden', '관리자 키가 올바르지 않습니다.');
    const values = properties.getProperties();
    return {
      teams: ARCHIVE_TEAMS.map(id => {
        const record = recordFrom_(values[id]);
        return {
          id, title: record.project.title, githubUrl: record.githubUrl || '',
          liveRevision: record.projectRevision, access: accessState_(record),
          ...(record.projectRevision ? { project: publicProject_(record, id, values) } : {}),
        };
      }),
    };
  }
  if (request.action === 'projectBatch') {
    if (!admin) fail_('forbidden', '관리자만 여러 팀의 정보를 저장할 수 있습니다.');
    return saveProjects_(properties, request.changes);
  }
  if (!ARCHIVE_TEAMS.includes(request.id)) fail_('invalid', '프로젝트가 올바르지 않습니다.');
  const record = recordFrom_(properties.getProperty(request.id));
  const editor = !admin && teamEditingOpen_(record) && /^[a-f0-9]{48}$/.test(request.token)
    && equal_(record.editHash, hash_(request.token));
  if (!admin && !editor) fail_('forbidden', '이 팀의 편집 코드가 올바르지 않거나 만료되었습니다.');

  if (request.action === 'session') {
    const session = { role: admin ? 'admin' : 'editor', githubUrl: record.githubUrl || '' };
    if (admin) session.access = accessState_(record);
    return session;
  }
  if (request.action === 'access') {
    if (!admin) fail_('forbidden', '관리자만 팀 편집 권한을 변경할 수 있습니다.');
    if (request.revision !== record.accessRevision) fail_('conflict', '권한이 변경되었습니다. 페이지를 새로고침해 주세요.');
    if (typeof request.enabled !== 'boolean') fail_('invalid', '편집 권한 상태를 확인해 주세요.');
    if (request.enabled && (typeof request.code !== 'string' || !/^[a-f0-9]{48}$/.test(request.code))) {
      fail_('invalid', '최신 페이지에서 새 팀 편집 코드를 발급해 주세요.');
    }
    record.editingEnabled = request.enabled;
    record.editHash = request.enabled ? hash_(request.code) : '';
    record.accessRevision += 1;
    saveRecord_(properties, request.id, record);
    return { access: accessState_(record) };
  }

  if (!['project', 'githubSubmission'].includes(request.action)) fail_('invalid', '지원하지 않는 요청입니다.');
  if (request.action === 'githubSubmission' && !admin) fail_('forbidden', '관리자만 대시보드에서 주소를 변경할 수 있습니다.');
  const coverChange = updateProject_(record, request);
  saveRecord_(properties, request.id, record, coverChange);
  if (request.action === 'githubSubmission') {
    return { project: { githubSubmitted: !!record.githubUrl, revision: record.projectRevision }, githubUrl: record.githubUrl };
  }
  const values = record.coverParts ? properties.getProperties() : {};
  return { project: publicProject_(record, request.id, values), githubUrl: record.githubUrl || '' };
}

function saveProjects_(properties, changes) {
  if (!Array.isArray(changes) || changes.length < 1 || changes.length > ARCHIVE_TEAMS.length) {
    fail_('invalid', '저장할 팀을 확인해 주세요.');
  }
  const values = properties.getProperties();
  const pending = {};
  const records = new Map();
  for (const change of changes) {
    if (!change || !ARCHIVE_TEAMS.includes(change.id) || records.has(change.id)
      || !['project', 'githubSubmission'].includes(change.action)) {
      fail_('invalid', '저장할 팀 정보를 확인해 주세요.');
    }
    const record = recordFrom_(values[change.id]);
    try {
      const coverChange = updateProject_(record, change);
      Object.assign(pending, recordEntries_(change.id, record, coverChange));
    } catch (error) {
      error.archiveTeamId = change.id;
      throw error;
    }
    records.set(change.id, record);
  }
  properties.setProperties(pending);
  Object.assign(values, pending);
  const projects = [...records].map(([id, record]) => ({
    id, project: publicProject_(record, id, values), githubUrl: record.githubUrl || '',
  }));
  return { projects };
}

function updateProject_(record, request) {
  if (request.revision !== record.projectRevision) fail_('conflict', '다른 변경이 먼저 저장되었습니다. 페이지를 새로고침해 주세요.');
  const fields = request.fields;
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)) fail_('invalid', '저장할 내용을 확인해 주세요.');
  if (request.action === 'githubSubmission' || Object.prototype.hasOwnProperty.call(fields, 'githubUrl')) {
    record.githubUrl = githubUrl_(fields.githubUrl);
  }

  let coverChange = null;
  if (request.action === 'project') {
    record.project.title = text_(fields.title, 120, true);
    record.project.description = text_(fields.description, 2400);
    const members = text_(fields.members, 1420);
    if (members && (members.split('\n').length > 20 || members.split('\n').some(name => !name || name.length > 70))) {
      fail_('invalid', '팀 구성원은 이름당 70자, 최대 20명까지 입력할 수 있습니다.');
    }
    record.project.members = members;
    record.project.projectUrl = url_(fields.projectUrl);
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

function text_(value, limit, required) {
  if (typeof value !== 'string' || value.length > limit || (required && !value.trim())) {
    fail_('invalid', '입력 내용과 글자 수를 확인해 주세요.');
  }
  return value.trim();
}

function url_(value, image) {
  const text = text_(value, 1200, false);
  if (!text) return '';
  const parts = /^(https?):\/\/([^/?#\s]+)(?:[/?#][^\s]*)?$/i.exec(text);
  if (!parts || parts[2].includes('@') || text.includes('\\') || (image && parts[1].toLowerCase() !== 'https')) {
    fail_('invalid', '프로젝트 링크 또는 대표 이미지 주소를 확인해 주세요.');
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

function publicProject_(record, id, values) {
  const { codeSubmission, pptSubmission, ...project } = record.project;
  const image = [];
  for (let index = 0; index < (record.coverParts || 0); index += 1) {
    image.push(values[coverKey_(id, index)] || '');
  }
  return {
    ...project, imageData: image.join(''), githubSubmitted: !!record.githubUrl, revision: record.projectRevision,
  };
}

function coverKey_(id, index) {
  return 'cover:' + id + ':' + index;
}

function saveRecord_(properties, id, record, coverChange = null) {
  properties.setProperties(recordEntries_(id, record, coverChange));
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
  if (Utilities.newBlob(value, 'application/json').getBytes().length > 8500) {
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
