import assert from 'node:assert/strict'
import { createHash, randomUUID, webcrypto } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import { makeAdminCredential, prepareAdminToken } from '../archive-admin-auth.mjs'
import { openTeamCode, sealTeamCode, updateTeamAccess } from '../archive-team-codes.mjs'

globalThis.crypto ??= webcrypto

const source = await readFile(new URL('../AppsScript/Code.gs', import.meta.url), 'utf8')
const id = 'team-01'
const invalidKey = 'ab'.repeat(32)
const teamCode = 'cd'.repeat(24)
const newCode = 'ef'.repeat(24)
const githubUrl = 'https://github.com/example/private-course-project'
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
    setProperties: values => Object.entries(values).forEach(([key, value]) => store.set(key, value)),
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
      base64Decode: value => Array.from(Buffer.from(value, 'base64')),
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
    ...teamFields, sample: false, githubSubmitted: false, pptSubmitted: false, imageData: '', revision: 1,
  })
  assert.equal(site.post({ action: 'project', id, revision: 0, fields: teamFields }).code, 'conflict')
  assert.equal(site.get().projects[id].title, teamFields.title)
  assert.equal(JSON.stringify(site.get()).includes(site.admin), false)
})

test('a code saves only its own team, and replacement invalidates the old code', () => {
  const site = fixture()
  assert.equal(site.post({ action: 'access', revision: 0, enabled: true, code: teamCode }).ok, true)
  assert.deepEqual(site.post({ action: 'session' }, teamCode), { ok: true, role: 'editor', githubUrl: '', pptUrl: '' })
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

test('GitHub address submission exposes only the status on public reads', () => {
  const site = fixture()
  site.post({ action: 'access', revision: 0, enabled: true, code: teamCode })
  const request = { action: 'githubSubmission', revision: 0, fields: { githubUrl, codeFile: 'do not store', pptFile: 'do not store' } }
  assert.equal(site.post(request, invalidKey).code, 'forbidden')
  assert.equal(site.post(request, teamCode).code, 'forbidden')
  assert.deepEqual(site.post(request).project, { githubSubmitted: true, pptSubmitted: false, revision: 1 })
  assert.equal(site.post({ action: 'session' }, teamCode).githubUrl, githubUrl)
  assert.equal(site.post({ action: 'session', id: 'team-02' }, teamCode).code, 'forbidden')
  assert.equal(site.get().projects[id].githubSubmitted, true)
  assert.ok(!JSON.stringify(site.get()).includes(githubUrl) && !site.store.get(id).includes('do not store'))
  assert.equal(site.post({ action: 'project', revision: 1, fields: { ...teamFields, githubUrl: '' } }, teamCode).ok, true)
  assert.equal(site.get().projects[id].githubSubmitted, false)
})

test('only the administrator receives dashboard data for all teams, without any credentials', () => {
  const site = fixture()
  site.post({ action: 'access', revision: 0, enabled: true, code: teamCode })
  site.post({
    action: 'githubSubmission', revision: 0, fields: { githubUrl },
  })
  assert.equal(site.post({ action: 'dashboard' }, teamCode).code, 'forbidden')
  assert.equal(site.post({ action: 'dashboard' }, invalidKey).code, 'forbidden')
  const response = site.post({ action: 'dashboard' })
  assert.equal(response.teams.length, 18)
  assert.deepEqual(response.teams.find(team => team.id === id), {
    id, githubUrl, pptUrl: '', liveRevision: 1, access: { enabled: true, revision: 1 },
    project: { imageData: '', githubSubmitted: true, pptSubmitted: false, revision: 1 },
  })
  assert.deepEqual(response.teams.find(team => team.id === 'team-18').access, { enabled: false, revision: 0 })
  const serialized = JSON.stringify(response)
  assert.ok(!serialized.includes(site.admin) && !serialized.includes(teamCode) && !serialized.includes('editHash'))
  site.post({ action: 'access', revision: 1, enabled: false })
  assert.deepEqual(site.post({ action: 'dashboard' }).teams.find(team => team.id === id).access, { enabled: false, revision: 2 })
})

test('a representative file is read back by team, survives text edits, and can be removed', () => {
  const site = fixture()
  const bytes = Buffer.alloc(9500)
  bytes.write('RIFF')
  bytes.write('WEBP', 8)
  const coverImage = 'data:image/webp;base64,' + bytes.toString('base64')
  assert.equal(site.post({ action: 'project', revision: 0, fields: { ...teamFields, coverImage } }).project.imageData, coverImage)
  for (let i = 0; i < 3; i++) assert.ok(site.store.get('cover:' + id + ':' + i).length <= 6000)
  assert.equal(site.post({ action: 'project', revision: 1, fields: teamFields }).project.imageData, coverImage)
  assert.equal(site.get({parameter:{id}}).projects[id].imageData, coverImage)
  assert.deepEqual(site.get({parameter:{id:'team-02'}}).projects, {})
  assert.equal(site.post({ action: 'project', revision: 2, fields: { ...teamFields, coverImage: null } }).project.imageData, '')
  assert.equal(site.get().projects[id].imageUrl, '')
  assert.equal(site.store.get('cover:' + id + ':0'), '')
})

test('invalid image or GitHub address does not partly update a project', () => {
  const site = fixture()
  const invalidImage = 'data:image/webp;base64,' + Buffer.from('not an image').toString('base64')
  assert.equal(site.post({ action: 'project', revision: 0, fields: { ...teamFields, githubUrl, coverImage: invalidImage } }).code, 'invalid')
  assert.equal(site.post({ action: 'githubSubmission', revision: 0, fields: { githubUrl: 'https://github.com.evil.example/user/repo' } }).code, 'invalid')
  assert.deepEqual(site.get().projects, {})
})

test('invalid links leave the selected project unchanged', () => {
  const site = fixture()
  const result = site.post({ action: 'project', revision: 0, fields: { ...teamFields, projectUrl: 'javascript:alert(1)' } })
  assert.equal(result.code, 'invalid')
  assert.deepEqual(site.get(), { ok: true, projects: {} })
})

test('the front section has 8 teams, the back section has 10, and all IDs remain supported', async () => {
  const { teams } = JSON.parse(await readFile(new URL('../projects.json', import.meta.url), 'utf8'))
  const site = fixture()
  assert.equal(new Set(teams.map(team => team.id)).size, 18)
  for (const [section, count] of [['front', 8], ['back', 10]]) {
    const expected = Array.from({ length: count }, (_, index) => index + 1)
    assert.deepEqual(teams.filter(team => team.section === section).map(team => team.number), expected)
  }
  assert.equal(teams.find(team => team.section === 'back' && team.number === 10).id, 'team-13')
  for (const team of teams) assert.equal(site.post({ action: 'session', id: team.id }).ok, true)
})

test('the dashboard loads the stored editable fields and image in a single snapshot', () => {
  const site = fixture()
  const bytes = Buffer.alloc(123)
  bytes.write('RIFF')
  bytes.write('WEBP', 8)
  const coverImage = 'data:image/webp;base64,' + bytes.toString('base64')
  const saved = site.post({ action: 'project', revision: 0, fields: { ...teamFields, githubUrl, coverImage } })
  const { teams } = site.post({ action: 'dashboard' })
  const entry = teams.find(team => team.id === id)
  assert.deepEqual(entry.project, saved.project)
  assert.equal(entry.project.imageData, coverImage)
  assert.equal(entry.liveRevision, saved.project.revision)
  assert.equal(entry.githubUrl, githubUrl)
  assert.equal(entry.project.githubUrl, undefined)
})

test('a bulk save edits multiple teams and updates address-only entries without replacing their project fields', () => {
  const site = fixture()
  site.post({ action: 'access', revision: 0, enabled: true, code: teamCode })
  site.post({ action: 'project', id: 'team-18', revision: 0, fields: teamFields })
  const bytes = Buffer.alloc(200)
  bytes.write('RIFF')
  bytes.write('WEBP', 8)
  const coverImage = 'data:image/webp;base64,' + bytes.toString('base64')
  const changes = [
    { id, action: 'project', revision: 0, fields: { ...teamFields, coverImage, title: '앞반 첫 팀' } },
    { id: 'team-18', action: 'githubSubmission', revision: 1, fields: { githubUrl } },
  ]
  const request = { action: 'projectBatch', changes }
  assert.equal(site.post(request, teamCode).code, 'forbidden')
  const result = site.post(request)
  assert.equal(result.ok, true)
  assert.equal(result.projects[0].project.imageData, coverImage)
  assert.equal(result.projects[1].project.title, teamFields.title)
  assert.equal(result.projects[1].githubUrl, githubUrl)
  assert.equal(site.get().projects[id].title, '앞반 첫 팀')
  assert.equal(site.get().projects['team-18'].githubSubmitted, true)
  assert.equal(site.post({ action: 'session' }, teamCode).role, 'editor')
  assert.ok(!JSON.stringify(site.get()).includes(githubUrl))
})

test('a validation error, a conflict, or a duplicate team prevents all writes in a bulk request', () => {
  const site = fixture()
  const first = { id, action: 'project', revision: 0, fields: teamFields }
  const second = { ...first, id: 'team-18' }
  const save = item => site.post({ action: 'projectBatch', changes: [first, item] })
  const invalid = save({ ...second, fields: { ...teamFields, projectUrl: 'javascript:alert(1)' } })
  assert.equal(invalid.code, 'invalid')
  assert.equal(invalid.teamId, second.id)
  assert.equal(save(first).code, 'invalid')
  assert.deepEqual(site.get().projects, {})
  site.post({ ...second })
  const conflict = save(second)
  assert.equal(conflict.code, 'conflict')
  assert.equal(conflict.teamId, second.id)
  assert.equal(site.get().projects[id], undefined)
  assert.equal(site.get().projects[second.id].revision, 1)
})

test('only an administrator can add valid future years, and the newest year can be selected', () => {
  const site = fixture()
  const create = { action: 'createYear', year: 2027, front: 2, back: 3 }
  assert.equal(site.post(create, invalidKey).code, 'forbidden')
  assert.equal(site.post({ ...create, year: 2026 }).code, 'invalid')
  assert.equal(site.post({ ...create, front: 0, back: 0 }).code, 'invalid')
  assert.equal(site.post({ ...create, front: -1 }).code, 'invalid')
  assert.equal(site.post({ ...create, back: 100 }).code, 'invalid')
  const next = site.post(create)
  assert.equal(next.year, 2027)
  assert.deepEqual(next.years, [2027, 2026])
  assert.deepEqual(next.teams.map(({ id, section, number }) => [id, section, number]), [
    ['team-01', 'front', 1], ['team-02', 'front', 2], ['team-03', 'back', 1],
    ['team-04', 'back', 2], ['team-05', 'back', 3],
  ])
  assert.equal(site.post({ ...create, front: 9 }).code, 'conflict')
  assert.equal(site.post({ ...create, year: 2028, front: 0, back: 10 }).teams.length, 10)
  const latest = site.get({ parameter: { latest: '1' } })
  assert.equal(latest.year, 2028)
  assert.deepEqual(latest.years, [2028, 2027, 2026])
  assert.equal(latest.teams.every(team => team.section === 'back'), true)
  assert.deepEqual(latest.projects, {})
  assert.equal(site.post({ action: 'dashboard', latest: true }).year, 2028)
  assert.equal(site.post({ action: 'dashboard' }).year, 2026)
  assert.equal(site.get({ parameter: { year: '2029' } }).code, 'invalid')
  assert.equal(site.post({ action: 'dashboard', year: '20x7' }).code, 'invalid')
})

test('legacy links, team codes, covers, and private addresses stay isolated when a team ID repeats across years', () => {
  const site = fixture()
  site.post({ action: 'access', revision: 0, enabled: true, code: teamCode })
  const bytes = Buffer.alloc(50)
  bytes.write('RIFF')
  bytes.write('WEBP', 8)
  const coverImage = 'data:image/webp;base64,' + bytes.toString('base64')
  const legacy = { ...teamFields, title: '2026년 기존 프로젝트', coverImage }
  assert.equal(site.post({ action: 'project', revision: 0, fields: legacy }, teamCode).ok, true)

  site.post({ action: 'createYear', year: 2027, front: 1, back: 1 })
  assert.equal(site.post({ action: 'session', year: 2027 }, teamCode).code, 'forbidden')
  assert.equal(site.post({ action: 'access', year: 2027, revision: 0, enabled: true, code: newCode }).ok, true)
  assert.equal(site.post({ action: 'session' }, newCode).code, 'forbidden')
  assert.equal(site.post({
    action: 'project', year: 2027, revision: 0, fields: { ...teamFields, title: '2027년 프로젝트', githubUrl },
  }, newCode).ok, true)
  const yearProject = site.get({ parameter: { year: '2027', id } })
  assert.equal(yearProject.projects[id].title, '2027년 프로젝트')
  assert.equal(yearProject.projects[id].githubSubmitted, true)
  assert.equal(yearProject.projects[id].imageData, '')
  assert.equal(site.get({ parameter: { id } }).projects[id].title, legacy.title)
  assert.equal(site.get({ parameter: { year: '2026', id } }).projects[id].imageData, coverImage)
  assert.equal(site.post({ action: 'session' }, teamCode).githubUrl, '')
  assert.equal(site.post({ action: 'session', year: 2027 }, newCode).githubUrl, githubUrl)
  assert.ok(!JSON.stringify(yearProject).includes(githubUrl))
  assert.ok(!JSON.stringify(yearProject).includes(newCode))
  assert.equal(site.get({ parameter: { year: '2027', id: 'team-18' } }).code, 'invalid')
})

test('bulk updates use the selected year without changing another year with the same team IDs', () => {
  const site = fixture()
  site.post({ action: 'createYear', year: 2027, front: 1, back: 1 })
  site.post({ action: 'createYear', year: 2028, front: 1, back: 1 })
  const changed = site.post({ year: 2027, action: 'projectBatch', changes: [
    { id, revision: 0, action: 'project', fields: teamFields },
    { id: 'team-02', revision: 0, action: 'githubSubmission', fields: { githubUrl } },
  ] })
  assert.equal(changed.ok, true)
  assert.equal(site.get({ parameter: { year: '2027' } }).projects[id].title, teamFields.title)
  assert.deepEqual(site.get({ parameter: { year: '2028' } }).projects, {})
  assert.deepEqual(site.get().projects, {})
  assert.equal(site.post({ year: 2027, action: 'dashboard' }).teams[1].githubUrl, githubUrl)
  assert.equal(site.post({ year: 2028, action: 'dashboard' }).teams[1].githubUrl, '')
})

test('the existing storage limit is checked before a save can exceed the property store capacity', () => {
  const site = fixture()
  for (let index = 0; index < 60; index += 1) site.store.set('stored:' + index, 'A'.repeat(8510))
  const response = site.post({
    action: 'project', revision: 0, fields: { ...teamFields, description: '예'.repeat(2400) },
  })
  assert.equal(response.code, 'capacity')
  assert.equal(site.store.has(id), false)
})

test('administrators can register a verified legacy code while keeping its existing access', () => {
  const site = fixture()
  const codeBox = 'v1:' + '1'.repeat(24) + ':' + '2'.repeat(80)
  site.post({ action: 'access', revision: 0, enabled: true, code: teamCode })
  const read = { action: 'editCode', revision: 1 }
  const register = { action: 'registerEditCode', revision: 1, code: teamCode, codeBox }
  assert.equal(site.post(read).codeBox, '')
  assert.equal(site.post(read, teamCode).code, 'forbidden')
  assert.equal(site.post(register, teamCode).code, 'forbidden')
  assert.equal(site.post({ ...register, code: newCode }).code, 'invalid')
  assert.equal(site.post({ ...register, codeBox: teamCode }).code, 'invalid')
  assert.equal(site.post(register).ok, true)
  assert.equal(site.post(read).codeBox, codeBox)
  assert.equal(site.post({ action: 'session' }, teamCode).role, 'editor')
  assert.ok(!site.store.get(id).includes(teamCode))
  assert.ok(!JSON.stringify(site.post({ action: 'dashboard' })).includes(codeBox))
  assert.ok(!JSON.stringify(site.get()).includes(codeBox))
})

test('code lookup remains private, year-specific, and tied to the current access revision', () => {
  const site = fixture()
  const first = 'v1:' + '1'.repeat(24) + ':' + '2'.repeat(80)
  const second = 'v1:' + '3'.repeat(24) + ':' + '4'.repeat(80)
  const issue = { action: 'access', revision: 0, enabled: true, code: teamCode, codeBox: first }

  assert.equal(site.post({ ...issue, codeBox: 'bad' }).code, 'invalid')
  assert.equal(site.store.has(id), false)
  assert.equal(site.post(issue).access.revision, 1)
  site.post({ action: 'createYear', year: 2027, front: 1, back: 0 })
  assert.equal(site.post({ ...issue, year: 2027, code: newCode, codeBox: second }).access.revision, 1)
  const read = { action: 'editCode', revision: 1 }
  assert.equal(site.post(read, invalidKey).code, 'forbidden')
  assert.equal(site.post({ ...read, year: 2027 }, newCode).code, 'forbidden')
  assert.equal(site.post(read).codeBox, first)
  assert.equal(site.post({ ...read, year: 2027 }).codeBox, second)

  assert.equal(site.post({ ...issue, revision: 1, code: newCode, codeBox: second }).access.revision, 2)
  assert.equal(site.post(read).code, 'conflict')
  assert.equal(site.post({ ...read, revision: 2 }).codeBox, second)
  assert.equal(site.post({ action: 'session' }, teamCode).code, 'forbidden')
  assert.equal(site.post({ action: 'access', revision: 2, enabled: false }).access.revision, 3)
  assert.equal(site.post({ ...read, revision: 3 }).code, 'invalid')
  assert.ok(!site.store.get(id).includes(second))
  assert.equal(site.post({ ...read, year: 2027 }).codeBox, second)
})

test('team editors can submit a PPT sharing link and public requests expose only its status', () => {
  const site = fixture()
  const pptUrl = 'https://drive.google.com/file/d/presentation-id/view?usp=sharing'
  site.post({ action: 'access', revision: 0, enabled: true, code: teamCode })
  const submission = { action: 'project', revision: 0, fields: { ...teamFields, githubUrl, pptUrl, pptFile: 'not stored' } }
  assert.equal(site.post(submission, invalidKey).code, 'forbidden')
  assert.equal(site.post({ ...submission, id: 'team-02' }, teamCode).code, 'forbidden')
  const saved = site.post(submission, teamCode)
  assert.equal(saved.pptUrl, pptUrl)
  assert.equal(saved.project.pptSubmitted, true)
  assert.equal(saved.project.pptUrl, undefined)
  assert.equal(site.post({ action: 'session' }, teamCode).pptUrl, pptUrl)
  assert.equal(site.post({ action: 'dashboard' }).teams.find(team => team.id === id).pptUrl, pptUrl)
  assert.equal(site.get({ parameter: { id } }).projects[id].pptSubmitted, true)
  assert.equal(site.get().projects[id].githubSubmitted, true)
  assert.ok(!JSON.stringify(site.get()).includes(pptUrl) && !site.store.get(id).includes('not stored'))

  const oldClient = { action: 'project', revision: 1, fields: { ...teamFields, title: '수정한 프로젝트' } }
  assert.equal(site.post(oldClient, teamCode).pptUrl, pptUrl)
  assert.equal(site.post({ action: 'githubSubmission', revision: 2, fields: { githubUrl: '' } }).pptUrl, pptUrl)
  const clear = site.post({ action: 'project', revision: 3, fields: { ...teamFields, pptUrl: '' } }, teamCode)
  assert.equal(clear.project.pptSubmitted, false)
  assert.equal(clear.pptUrl, '')
})

test('admin can save and clear only the PPT link, including in a selected year’s bulk save', () => {
  const site = fixture()
  const pptUrl = 'https://example.com/slides.pptx'
  site.post({ action: 'createYear', year: 2027, front: 1, back: 1 })
  site.post({ action: 'project', year: 2027, revision: 0, fields: { ...teamFields, githubUrl } })
  site.post({ action: 'access', year: 2027, revision: 0, enabled: true, code: teamCode })
  const request = { action: 'submissions', year: 2027, revision: 1, fields: { pptUrl } }
  assert.equal(site.post(request, teamCode).code, 'forbidden')
  assert.equal(site.post({ ...request, fields: { pptUrl: 'javascript:alert(1)', githubUrl: '' } }).code, 'invalid')
  assert.equal(site.get({ parameter: { year: '2027' } }).projects[id].githubSubmitted, true)
  const saved = site.post(request)
  assert.deepEqual(saved.project, { githubSubmitted: true, pptSubmitted: true, revision: 2 })
  const cleared = site.post({ action: 'projectBatch', year: 2027, changes: [
    { id, action: 'submissions', revision: 2, fields: { pptUrl: '' } },
    { id: 'team-02', action: 'submissions', revision: 0, fields: { pptUrl } },
  ] })
  assert.equal(cleared.projects[0].project.title, teamFields.title)
  assert.equal(cleared.projects[0].project.pptSubmitted, false)
  assert.equal(cleared.projects[0].githubUrl, githubUrl)
  assert.equal(cleared.projects[1].project.pptSubmitted, true)
  assert.equal(cleared.projects[1].project.title, undefined)
  assert.deepEqual(site.get().projects, {})
})

test('administrators can save and clear a result URL alongside the private links without changing project details', () => {
  const site = fixture()
  const pptUrl = 'https://example.com/slides.pptx'
  const projectUrl = 'https://example.org/revised-result/'
  site.post({ action: 'access', revision: 0, enabled: true, code: teamCode })
  site.post({ action: 'project', revision: 0, fields: { ...teamFields, githubUrl, pptUrl } })

  const request = { action: 'submissions', revision: 1, fields: { projectUrl } }
  assert.equal(site.post(request, teamCode).code, 'forbidden')
  assert.equal(site.post({ ...request, fields: { githubUrl: '', projectUrl: 'javascript:alert(1)' } }).code, 'invalid')
  const saved = site.post(request)
  assert.equal(saved.project.projectUrl, projectUrl)
  assert.equal(saved.githubUrl, githubUrl)
  assert.equal(saved.pptUrl, pptUrl)
  assert.equal(site.get().projects[id].title, teamFields.title)
  assert.equal(site.get().projects[id].description, teamFields.description)
  assert.equal(site.get().projects[id].projectUrl, projectUrl)

  const changes = [
    { id, action: 'submissions', revision: 2, fields: { projectUrl: '' } },
    { id: 'team-02', action: 'submissions', revision: 0, fields: { projectUrl } },
  ]
  const bulk = site.post({ action: 'projectBatch', changes })
  assert.equal(bulk.projects[0].project.projectUrl, '')
  assert.equal(bulk.projects[1].project.projectUrl, projectUrl)
  assert.equal(bulk.projects[1].project.title, undefined)
  assert.equal(bulk.projects[1].project.sample, undefined)
  assert.equal(site.get().projects[id].title, teamFields.title)
  assert.equal(site.get().projects[id].projectUrl, '')
})

test('the opted-in team detail publishes the three links and advice while the archive omits private link fields', () => {
  const site = fixture()
  const pptUrl = 'https://example.org/slides.pptx'
  const messageToJuniors = '작은 모델부터 여러 번 검증하세요.'
  site.post({ action: 'project', revision: 0, fields: { ...teamFields, githubUrl, pptUrl, messageToJuniors } })
  site.post({ action: 'project', revision: 1, fields: teamFields })
  const archive = site.get({ parameter: { year: '2026' } })
  assert.equal(archive.projects[id].githubUrl, undefined)
  assert.equal(archive.projects[id].pptUrl, undefined)
  const detail = site.get({ parameter: { year: '2026', id, detail: '1' } })
  assert.equal(detail.projects[id].githubUrl, githubUrl)
  assert.equal(detail.projects[id].pptUrl, pptUrl)
  assert.equal(detail.projects[id].projectUrl, teamFields.projectUrl)
  assert.equal(detail.projects[id].messageToJuniors, messageToJuniors)
  assert.ok(!JSON.stringify(detail).includes(site.admin))
  assert.deepEqual(detail.activity, { counts: {}, comments: [] })
})

test('each active team can like and comment once per project, including after its code is rotated', () => {
  const site = fixture()
  const actor = 'team-02'
  site.post({ id: actor, action: 'access', revision: 0, enabled: true, code: teamCode })
  const like = { action: 'like' }
  const comment = { action: 'comment', comment: '건축 모형을 더 보고 싶어요.' }
  assert.equal(site.post(like).code, 'forbidden')
  assert.equal(site.post(like, invalidKey).code, 'forbidden')
  assert.equal(site.post({ ...comment, comment: ' ' }, teamCode).code, 'invalid')
  assert.equal(site.post({ ...comment, comment: '가'.repeat(301) }, teamCode).code, 'invalid')
  assert.equal(site.post(like, teamCode).already, false)
  assert.equal(site.post(like, teamCode).already, true)
  assert.equal(site.post(comment, teamCode).already, false)
  assert.equal(site.post(comment, teamCode).already, true)
  assert.equal(site.post({ ...comment, comment: '다른 내용' }, teamCode).code, 'duplicate')

  site.post({ id: actor, action: 'access', revision: 1, enabled: true, code: newCode })
  assert.equal(site.post(like, teamCode).code, 'forbidden')
  assert.equal(site.post(like, newCode).already, true)
  assert.equal(site.post(comment, newCode).already, true)
  assert.equal(site.post({ ...like, id: 'team-03' }, newCode).already, false)
  const home = site.get({ parameter: { latest: '1' } })
  assert.deepEqual(home.activity.counts[id], { likes: 1, comments: 1 })
  assert.deepEqual(home.activity.counts['team-03'], { likes: 1, comments: 0 })
  assert.equal(home.activity.comments, undefined)
  const detail = site.get({ parameter: { id, year: '2026', detail: '1' } })
  assert.equal(detail.activity.comments[0].text, comment.comment)
  assert.deepEqual(Object.keys(detail.activity.comments[0]).sort(), ['date', 'text'])
  assert.ok(!JSON.stringify(detail.activity).includes(teamCode))
  assert.ok(!JSON.stringify(detail.activity).includes(actor))
})

test('comments and likes stay with their target year and can be added from a different registered year', () => {
  const site = fixture()
  site.post({ action: 'createYear', year: 2027, front: 1, back: 1 })
  site.post({ id: 'team-02', action: 'access', year: 2027, revision: 0, enabled: true, code: teamCode })
  assert.equal(site.post({ action: 'like', year: 2026 }, teamCode).already, false)
  assert.equal(site.post({ action: 'like', year: 2027 }, teamCode).already, false)
  assert.equal(site.post({ action: 'comment', year: 2027, comment: '2027년 댓글' }, teamCode).already, false)
  assert.deepEqual(site.get({ parameter: { year: '2026', id } }).activity, {
    counts: { [id]: { likes: 1, comments: 0 } }, comments: [],
  })
  const later = site.get({ parameter: { year: '2027', id } })
  assert.deepEqual(later.activity.counts[id], { likes: 1, comments: 1 })
  assert.equal(later.activity.comments[0].text, '2027년 댓글')
  site.post({ id: 'team-02', action: 'access', year: 2027, revision: 1, enabled: false })
  assert.equal(site.post({ action: 'like', year: 2026 }, teamCode).code, 'forbidden')
})

test('admins can read and delete one comment in one year without removing its like', () => {
  const site = fixture()
  const actor = 'team-02'
  const original = '이 프로젝트의 첫 댓글입니다.'
  const later = '다음 해에 남긴 댓글입니다.'
  site.post({ id: actor, action: 'access', revision: 0, enabled: true, code: teamCode })
  site.post({ action: 'createYear', year: 2027, front: 1, back: 0 })
  site.post({ action: 'like' }, teamCode)
  site.post({ action: 'comment', comment: original }, teamCode)
  site.post({ action: 'comment', year: 2027, comment: later }, teamCode)

  assert.deepEqual(site.post({ action: 'dashboard', year: 2026 }).activity, {
    counts: { [id]: { likes: 1, comments: 1 } },
  })
  assert.deepEqual(site.post({ action: 'dashboard', year: 2027 }).activity, {
    counts: { [id]: { likes: 0, comments: 1 } },
  })
  assert.equal(site.post({ action: 'adminComments' }, teamCode).code, 'forbidden')
  const { activity } = site.post({ action: 'adminComments' })
  assert.equal(activity.comments.length, 1)
  assert.equal(activity.comments[0].text, original)
  assert.ok(activity.comments[0].date)
  const commentId = activity.comments[0].id
  const remove = { action: 'deleteComment', commentId }
  assert.equal(site.post(remove, teamCode).code, 'forbidden')
  assert.equal(site.post({ ...remove, commentId: '2026:team-02:incorrect' }).code, 'invalid')
  assert.equal(site.post({ ...remove, year: 2027, id: actor }).code, 'invalid')
  assert.equal(site.post({ ...remove, id: 'team-03' }).ok, true)
  assert.equal(site.post({ action: 'adminComments' }).activity.comments.length, 1)

  const cleared = { counts: { [id]: { likes: 1, comments: 0 } }, comments: [] }
  assert.deepEqual(site.post(remove).activity, cleared)
  assert.deepEqual(site.post(remove).activity, cleared)
  assert.deepEqual(site.get({ parameter: { id, year: '2026', detail: '1' } }).activity, cleared)
  assert.deepEqual(site.get({ parameter: { year: '2026' } }).activity.counts, cleared.counts)
  assert.equal(site.get({ parameter: { id, year: '2027' } }).activity.comments[0].text, later)
  assert.ok(!site.store.get('engagement:2026:team-01:2026:team-02').includes(original))
  assert.equal(site.post({ action: 'like' }, teamCode).already, true)
  assert.equal(site.post({ action: 'comment', comment: original }, teamCode).code, 'duplicate')
  site.post({ id: actor, action: 'access', revision: 1, enabled: true, code: newCode })
  assert.equal(site.post({ action: 'comment', comment: original }, newCode).code, 'duplicate')
})

test('admin password rotation revokes old login keys and preserves existing and newly issued team codes', async () => {
  const site = fixture()
  const team = { id, year: 2026 }
  const oldBox = await sealTeamCode(team, site.admin, 1, teamCode)
  assert.equal(site.post({ action: 'access', revision: 0, enabled: true, code: teamCode, codeBox: oldBox }).ok, true)
  const params = { parameter: { adminPassword: '1' } }
  const backend = {
    readAdminConfig: async () => site.get(params),
    readVaultKey: async token => site.post({ action: 'adminVault' }, token).vaultKey,
    saveAccess: async (team, token, revision, enabled, code, codeBox) => (
      site.post({ action: 'access', ...team, revision, enabled, code, codeBox }, token).access
    ),
  }
  assert.deepEqual(site.get(params), { ok: true, salt: '' })
  assert.equal(await prepareAdminToken(backend, ` ${site.admin.toUpperCase()} `), site.admin)
  const password = 'Fixture-' + randomUUID()
  await assert.rejects(makeAdminCredential(password, 'different'))
  const { nextToken, salt } = await makeAdminCredential(password, password)
  const rotation = { action: 'rotateAdminPassword', nextToken, salt }
  assert.equal(site.post(rotation, teamCode).code, 'forbidden')
  assert.equal(site.post({ ...rotation, salt: 'invalid' }).code, 'invalid')
  assert.equal(site.post(rotation).ok, true)
  assert.deepEqual(site.get(params), { ok: true, salt })
  assert.equal(await prepareAdminToken(backend, password), nextToken)
  assert.notEqual(await prepareAdminToken(backend, password.toLowerCase()), nextToken)
  assert.equal(site.post({ action: 'dashboard' }).code, 'forbidden')
  assert.equal(site.post({ action: 'dashboard' }, nextToken).ok, true)
  assert.equal(site.post({ action: 'session' }, nextToken).role, 'admin')
  assert.equal(site.post({ action: 'session' }, teamCode).role, 'editor')

  const read = { action: 'editCode', revision: 1 }
  assert.equal(site.post(read, teamCode).code, 'forbidden')
  assert.equal(site.post({ action: 'adminVault' }, teamCode).code, 'forbidden')
  const { vaultKey, codeBox } = site.post(read, nextToken)
  assert.equal(vaultKey, site.admin)
  assert.equal(await openTeamCode(team, vaultKey, 1, codeBox), teamCode)
  assert.ok(!JSON.stringify(site.post({ action: 'dashboard' }, nextToken)).includes(vaultKey))
  assert.ok(!JSON.stringify(site.get({ parameter: { id, year: '2026' } })).includes(vaultKey))
  assert.ok(![...site.store.values()].some(value => value.includes(password) || value.includes(nextToken)))
  site.setup()
  assert.equal(site.store.get('ARCHIVE_ADMIN_CODE'), '')

  const anotherTeam = { id: 'team-02', year: 2026 }
  const issued = await updateTeamAccess(backend, anotherTeam, nextToken, 0, true)
  const modernBox = site.post({ ...read, ...anotherTeam }, nextToken).codeBox
  assert.equal(await openTeamCode(anotherTeam, vaultKey, 1, modernBox), issued.code)

  const second = await makeAdminCredential(password, password)
  assert.notEqual(second.salt, salt)
  assert.notEqual(second.nextToken, nextToken)
  assert.equal(site.post({ ...second, action: 'rotateAdminPassword' }, nextToken).ok, true)
  assert.equal(site.post(read, nextToken).code, 'forbidden')
  assert.equal(site.post({ action: 'adminVault' }, second.nextToken).vaultKey, vaultKey)
  assert.equal(site.post(read, second.nextToken).codeBox, oldBox)
})

test('a password already entered in Script Properties is accepted and secured on first login', async () => {
  const site = fixture()
  const team = { id, year: 2026 }
  const box = await sealTeamCode(team, site.admin, 1, teamCode)
  site.post({ action: 'access', revision: 0, enabled: true, code: teamCode, codeBox: box })
  const password = 'Imported-' + randomUUID()
  site.store.set('ARCHIVE_ADMIN_CODE', password)
  const params = { parameter: { adminPassword: '1' } }
  const backend = {
    readAdminConfig: async () => site.get(params),
    rotateAdminPassword: async (token, nextToken, salt) => {
      const result = site.post({ action: 'rotateAdminPassword', nextToken, salt }, token)
      if (!result.ok) throw Object.assign(new Error(result.message), { code: result.code })
    },
  }

  assert.deepEqual(site.get(params), { ok: true, salt: '', imported: true })
  assert.equal(site.post({ action: 'dashboard' }).code, 'forbidden')
  await assert.rejects(prepareAdminToken(backend, 'Wrong-' + randomUUID()), { code: 'forbidden' })
  assert.equal(site.get(params).imported, true)

  const token = await prepareAdminToken(backend, password)
  assert.equal(site.post({ action: 'dashboard' }, token).ok, true)
  assert.equal(site.post({ action: 'session' }, teamCode).role, 'editor')
  assert.equal(await prepareAdminToken(backend, password), token)
  assert.equal(site.get(params).imported, undefined)
  assert.equal(site.store.get('ARCHIVE_ADMIN_CODE'), '')
  assert.ok(![...site.store.values()].some(value => value.includes(password)))
  const { vaultKey } = site.post({ action: 'adminVault' }, token)
  assert.match(vaultKey, /^[a-f0-9]{64}$/)
  assert.notEqual(vaultKey, site.admin)
  assert.equal(site.post({ action: 'editCode', revision: 1 }, token).codeBox, box)
  await assert.rejects(openTeamCode(team, vaultKey, 1, box))
  const registeredBox = await sealTeamCode(team, vaultKey, 1, teamCode)
  assert.equal(site.post({ action: 'registerEditCode', revision: 1, code: teamCode, codeBox: registeredBox }, token).ok, true)
  const reopened = site.post({ action: 'editCode', revision: 1 }, token)
  assert.equal(await openTeamCode(team, reopened.vaultKey, 1, reopened.codeBox), teamCode)
})

test('an administrator can open multiple closed teams atomically and decode their codes without replacing open teams', async () => {
  const site = fixture()
  const teams = [{ id, year: 2026 }, { id: 'team-02', year: 2026 }, { id: 'team-03', year: 2026 }]
  const firstBox = await sealTeamCode(teams[0], site.admin, 1, teamCode)
  site.post({ action: 'access', revision: 0, enabled: true, code: teamCode, codeBox: firstBox })
  const changes = await Promise.all(teams.slice(1).map(async (team, index) => {
    const code = index === 0 ? newCode : '01'.repeat(24)
    return { id: team.id, revision: 0, code, codeBox: await sealTeamCode(team, site.admin, 1, code) }
  }))
  assert.equal(site.post({ action: 'accessBatch', changes }, teamCode).code, 'forbidden')
  assert.equal(site.post({ action: 'editCodeList' }, teamCode).code, 'forbidden')
  assert.equal(site.post({ action: 'accessBatch', changes: [changes[0], { ...changes[1], revision: 4 }] }).code, 'conflict')
  assert.equal(site.store.has('team-02'), false)
  assert.equal(site.post({ action: 'accessBatch', changes: [changes[0], { ...changes[1], id, revision: 1 }] }).code, 'conflict')
  assert.equal(site.store.has('team-02'), false)
  assert.equal(site.post({ action: 'accessBatch', changes }).accesses.length, 2)
  const list = site.post({ action: 'editCodeList', year: 2026 }).codes
  assert.equal(list.length, 18)
  assert.equal(list.filter(record => record.enabled).length, 3)
  assert.equal(await openTeamCode(teams[0], site.admin, list[0].revision, list[0].codeBox), teamCode)
  assert.equal(await openTeamCode(teams[1], site.admin, list[1].revision, list[1].codeBox), newCode)
  assert.equal(await openTeamCode(teams[2], site.admin, list[2].revision, list[2].codeBox), changes[1].code)
  assert.ok(!JSON.stringify(site.post({ action: 'dashboard' })).includes(firstBox))
})
