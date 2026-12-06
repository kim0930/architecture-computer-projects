import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { runInNewContext } from 'node:vm'

const source = await readFile(new URL('../AppsScript/Code.gs', import.meta.url), 'utf8')
const id = 'team-01'
const invalidKey = 'ab'.repeat(32)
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
  assert.equal(site.post({ action: 'access', revision: 0, enabled: true }, invalidKey).code, 'forbidden')
  assert.deepEqual(site.post({ action: 'access', revision: 0, enabled: true }).access, { enabled: true, revision: 1 })
  assert.equal(site.post({ action: 'session' }).access.enabled, true)
  assert.equal(site.post({ action: 'session', id: 'team-02' }).access.enabled, false)
  assert.equal(site.post({ action: 'project', revision: 0, fields: teamFields }, invalidKey).code, 'forbidden')
  assert.equal(site.post({ action: 'access', revision: 0, enabled: false }).code, 'conflict')
  assert.equal(site.post({ action: 'access', revision: 1, enabled: false }).access.enabled, false)
  assert.equal(site.post({ action: 'project', revision: 0, fields: teamFields }).code, 'forbidden')
})

test('the administrator can publish all fields for the last team and stale writes cannot overwrite them', () => {
  const site = fixture()
  const id = 'team-18'
  site.post({ action: 'access', id, revision: 0, enabled: true })
  assert.deepEqual(site.post({ action: 'project', id, revision: 0, fields: teamFields }).project, {
    ...teamFields, sample: false, revision: 1,
  })
  assert.equal(site.post({ action: 'project', id, revision: 0, fields: teamFields }).code, 'conflict')
  assert.equal(site.get().projects[id].title, teamFields.title)
  assert.equal(JSON.stringify(site.get()).includes(site.admin), false)
})

test('submission records contain only administrator-set status values', () => {
  const site = fixture()
  const request = { action: 'submission', revision: 0, fields: {
    codeSubmission: 'folder', pptSubmission: 'submitted', codeFile: 'do not store', pptFile: 'do not store',
  } }
  assert.equal(site.post(request, invalidKey).code, 'forbidden')
  assert.deepEqual(site.post(request).project, { codeSubmission: 'folder', pptSubmission: 'submitted', revision: 1 })
  assert.equal(JSON.stringify(site.get()).includes('do not store'), false)
})

test('invalid links leave the selected project unchanged', () => {
  const site = fixture()
  site.post({ action: 'access', revision: 0, enabled: true })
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
