import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { runInNewContext } from 'node:vm'

const source = await readFile(new URL('../AppsScript/Code.gs', import.meta.url), 'utf8')
const id = 'team-01'
const invalidKey = 'ab'.repeat(32)
const teamCode = 'cd'.repeat(24)
const newCode = 'ef'.repeat(24)
const teamFields = {
  title: '건축 팀 프로젝트', description: '소개', members: '팀원 1\n팀원 2',
  projectUrl: 'https://example.com/project', imageUrl: 'https://example.com/photo.png',
}

function fixture() {
  const store = new Map()
  const props = {
    getProperty: key => store.get(key) ?? null,
    getProperties: () => Object.fromEntries(store),
    setProperty: (key, value) => store.set(key, value),
  }
  const globals = {
    PropertiesService: { getScriptProperties: () => props },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    Utilities: {
      getUuid: randomUUID,
      computeDigest: (_, value) => Array.from(createHash('sha256').update(value).digest()),
      DigestAlgorithm: { SHA_256: 'sha256' },
      Charset: { UTF_8: 'utf8' },
      newBlob: value => ({ getBytes: () => Buffer.from(value) }),
    },
    ContentService: { createTextOutput: value => ({ setMimeType: () => JSON.parse(value) }), MimeType: { JSON: 'json' } },
  }
  const api = runInNewContext(source + '\n({setupArchive, doGet, doPost})', globals)
  api.setupArchive()
  const admin = props.getProperty('ARCHIVE_ADMIN_CODE')
  const post = (request, token = admin) => api.doPost({ postData: { contents: JSON.stringify({ id, token, ...request }) } })
  return { store, admin, post, get: api.doGet, setup: api.setupArchive }
}

test('admin initialization is persistent and public reads omit credentials', () => {
  const site = fixture()
  assert.match(site.admin, /^[a-f0-9]{64}$/)
  site.setup()
  assert.equal(site.store.get('ARCHIVE_ADMIN_CODE'), site.admin)
  assert.deepEqual(site.get(), { ok: true, projects: {} })
  assert.equal(site.post({ action: 'session' }, 'ff'.repeat(32)).code, 'forbidden')
})

test('only the administrator can open and close editing for a specific project', () => {
  const site = fixture()
  assert.equal(site.post({ action: 'access', revision: 0, enabled: true, code: teamCode }, invalidKey).code, 'forbidden')
  assert.equal(site.post({ action: 'access', revision: 0, enabled: true }).code, 'invalid')
  assert.deepEqual(site.post({ action: 'access', revision: 0, enabled: true, code: teamCode }).access, { enabled: true, revision: 1 })
  assert.equal(site.post({ action: 'session' }).access.enabled, true)
  assert.equal(site.post({ action: 'session', id: 'team-02' }).access.enabled, false)
  assert.equal(site.post({ action: 'project', revision: 0, fields: teamFields }, invalidKey).code, 'forbidden')
  assert.equal(site.post({ action: 'access', revision: 0, enabled: false }).code, 'conflict')
  assert.equal(site.post({ action: 'access', revision: 1, enabled: false }).access.enabled, false)
  assert.equal(site.post({ action: 'project', revision: 0, fields: teamFields }, teamCode).code, 'forbidden')
  assert.equal(site.post({ action: 'project', revision: 0, fields: teamFields }).ok, true)
})

test('the administrator can publish all fields for the last team and stale writes cannot overwrite them', () => {
  const site = fixture()
  const id = 'team-18'
  assert.deepEqual(site.post({ action: 'project', id, revision: 0, fields: teamFields }).project, {
    ...teamFields, sample: false, revision: 1,
  })
  assert.equal(site.post({ action: 'project', id, revision: 0, fields: teamFields }).code, 'conflict')
  assert.equal(site.get().projects[id].title, teamFields.title)
  assert.equal(JSON.stringify(site.get()).includes(site.admin), false)
})

test('a code saves only its own team, and replacement invalidates the old code', () => {
  const site = fixture()
  assert.equal(site.post({ action: 'access', revision: 0, enabled: true, code: teamCode }).ok, true)
  assert.deepEqual(site.post({ action: 'session' }, teamCode), { ok: true, role: 'editor' })
  assert.equal(site.post({ action: 'session', id: 'team-02' }, teamCode).code, 'forbidden')
  assert.equal(site.post({ action: 'project', id: 'team-02', revision: 0, fields: teamFields }, teamCode).code, 'forbidden')
  assert.equal(site.post({ action: 'access', revision: 1, enabled: false }, teamCode).code, 'forbidden')
  assert.equal(site.post({ action: 'project', revision: 0, fields: teamFields }, teamCode).project.title, teamFields.title)
  assert.equal(site.post({ action: 'access', revision: 1, enabled: true, code: newCode }).ok, true)
  assert.equal(site.post({ action: 'project', revision: 1, fields: teamFields }, teamCode).code, 'forbidden')
  assert.equal(site.post({ action: 'project', revision: 1, fields: teamFields }, newCode).ok, true)
  assert.equal(site.store.get(id).includes(newCode), false)
  assert.equal(JSON.stringify(site.get()).includes('editHash'), false)
})

test('a previously opened project without a team code still needs admin authorization', () => {
  const site = fixture()
  site.store.set(id, JSON.stringify({ editingEnabled: true, accessRevision: 2, projectRevision: 4, project: teamFields }))
  assert.equal(site.post({ action: 'session' }).access.enabled, false)
  assert.equal(site.post({ action: 'session' }, teamCode).code, 'forbidden')
  assert.equal(site.get().projects[id].title, teamFields.title)
  assert.equal(site.post({ action: 'project', revision: 4, fields: teamFields }).ok, true)
})

test('submission records contain only administrator-set status values', () => {
  const site = fixture()
  site.post({ action: 'access', revision: 0, enabled: true, code: teamCode })
  const request = { action: 'submission', revision: 0, fields: {
    codeSubmission: 'folder', pptSubmission: 'submitted', codeFile: 'do not store', pptFile: 'do not store',
  } }
  assert.equal(site.post(request, invalidKey).code, 'forbidden')
  assert.equal(site.post(request, teamCode).code, 'forbidden')
  assert.deepEqual(site.post(request).project, { codeSubmission: 'folder', pptSubmission: 'submitted', revision: 1 })
  assert.equal(JSON.stringify(site.get()).includes('do not store'), false)
})

test('only the administrator receives dashboard data for all teams, without any credentials', () => {
  const site = fixture()
  site.post({ action: 'access', revision: 0, enabled: true, code: teamCode })
  site.post({
    action: 'submission', revision: 0,
    fields: { codeSubmission: 'github', pptSubmission: 'submitted' },
  })
  assert.equal(site.post({ action: 'dashboard' }, teamCode).code, 'forbidden')
  assert.equal(site.post({ action: 'dashboard' }, invalidKey).code, 'forbidden')
  const response = site.post({ action: 'dashboard' })
  assert.equal(response.teams.length, 18)
  assert.deepEqual(response.teams.find(team => team.id === id), {
    id, codeSubmission: 'github', pptSubmission: 'submitted', access: { enabled: true, revision: 1 },
  })
  assert.deepEqual(response.teams.find(team => team.id === 'team-18').access, { enabled: false, revision: 0 })
  const serialized = JSON.stringify(response)
  assert.ok(!serialized.includes(site.admin) && !serialized.includes(teamCode) && !serialized.includes('editHash'))
  site.post({ action: 'access', revision: 1, enabled: false })
  assert.deepEqual(site.post({ action: 'dashboard' }).teams.find(team => team.id === id).access, { enabled: false, revision: 2 })
})

test('invalid links leave the selected project unchanged', () => {
  const site = fixture()
  const result = site.post({ action: 'project', revision: 0, fields: { ...teamFields, projectUrl: 'javascript:alert(1)' } })
  assert.equal(result.code, 'invalid')
  assert.deepEqual(site.get(), { ok: true, projects: {} })
})

test('both class sections have project numbers 1 through 9 and unique supported IDs', async () => {
  const { teams } = JSON.parse(await readFile(new URL('../projects.json', import.meta.url), 'utf8'))
  const site = fixture()
  assert.equal(new Set(teams.map(team => team.id)).size, 18)
  for (const section of ['front', 'back']) {
    assert.deepEqual(teams.filter(team => team.section === section).map(team => team.number), [1, 2, 3, 4, 5, 6, 7, 8, 9])
  }
  for (const team of teams) assert.equal(site.post({ action: 'session', id: team.id }).ok, true)
})
