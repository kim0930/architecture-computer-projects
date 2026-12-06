import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { applyRequest, parseRequest } from './archive.mjs'

const { teams, course } = JSON.parse(await readFile(new URL('../projects.json', import.meta.url), 'utf8'))
const owner = 101
const student = 202
const anotherStudent = 303
const findAccount = async login => login === 'team-member' ? { id: student, login, type: 'User' } : null
const payload = {
  action: 'edit', id: 'team-01', revision: 0,
  title: '설계 스튜디오', description: '팀 프로젝트입니다.\n두 번째 줄입니다.',
  members: ['팀원 1', '팀원 2'], projectUrl: 'https://example.com/project',
  imageUrl: 'https://example.com/cover.png',
}

function issueEvent(request, userId, number = 17, attachment = '') {
  return {
    repository: { owner: { id: owner } },
    sender: { id: userId, type: 'User' },
    issue: {
      number,
      user: { id: userId, login: 'team-member' },
      title: '[Archive] project request',
      body: ['```json', JSON.stringify(request, null, 2), '```', attachment].join('\n'),
    },
  }
}

function fixture() {
  const sample = structuredClone(teams[0])
  return {
    course,
    teams: [
      { ...sample, id: 'team-01', editors: [], revision: 0 },
      { ...sample, id: 'team-02', editors: [], revision: 0 },
    ],
  }
}

test('archive data uses valid classes and project identities', () => {
  assert.ok(course.term && course.repository)
  assert.equal(new Set(teams.map(team => team.id)).size, teams.length)
  for (const team of teams) {
    assert.ok(team.id && team.title && Number.isInteger(team.revision))
    assert.ok(['front', 'back'].includes(team.section))
    assert.ok(Array.isArray(team.editors) && Array.isArray(team.members))
  }
})

test('only the owner can grant access and the grant applies to one team', async () => {
  const archive = fixture()
  const request = { action: 'access', id: 'team-01', revision: 0, editors: '@team-member' }
  assert.equal((await applyRequest(archive, issueEvent(request, student), findAccount)).status, 'rejected')
  assert.equal((await applyRequest(archive, issueEvent(request, owner), findAccount)).status, 'updated')
  assert.deepEqual(archive.teams[0].editors, [{ id: student, login: 'team-member' }])
  assert.deepEqual(archive.teams[1].editors, [])
  assert.equal((await applyRequest(archive, issueEvent({ ...payload, id: 'team-02' }, student), findAccount)).status, 'rejected')
})

test('the authorized editor can publish all five fields and recover an interrupted deployment', async () => {
  const archive = fixture()
  archive.teams[0].editors = [{ id: student, login: 'team-member' }]
  const request = issueEvent(payload, student)
  assert.equal((await applyRequest(archive, request, findAccount)).status, 'updated')
  for (const field of ['title', 'description', 'members', 'projectUrl', 'imageUrl']) {
    assert.deepEqual(archive.teams[0][field], payload[field])
  }
  assert.equal(archive.teams[0].sample, false)
  assert.equal((await applyRequest(archive, request, findAccount)).status, 'replay')
  assert.equal(archive.teams[0].revision, 1)
  assert.equal((await applyRequest(archive, issueEvent(payload, student, 18), findAccount)).status, 'rejected')
})

test('different GitHub account IDs cannot impersonate editors and revocation blocks further edits', async () => {
  const archive = fixture()
  archive.teams[0].editors = [{ id: student, login: 'team-member' }]
  assert.equal((await applyRequest(archive, issueEvent(payload, anotherStudent), findAccount)).status, 'rejected')
  const close = { action: 'access', id: 'team-01', revision: 0, editors: '' }
  assert.equal((await applyRequest(archive, issueEvent(close, owner), findAccount)).status, 'updated')
  assert.equal((await applyRequest(archive, issueEvent({ ...payload, revision: 1 }, student, 19), findAccount)).status, 'rejected')
})

test('invalid addresses and nonexistent accounts leave the stored project unchanged', async () => {
  const archive = fixture()
  archive.teams[0].editors = [{ id: student, login: 'team-member' }]
  const baseline = structuredClone(archive)
  const invalid = { ...payload, imageUrl: 'javascript:alert(1)' }
  assert.equal((await applyRequest(archive, issueEvent(invalid, student), findAccount)).status, 'rejected')
  const grant = { action: 'access', id: 'team-01', revision: 0, editors: 'unknown-user' }
  assert.equal((await applyRequest(archive, issueEvent(grant, owner), findAccount)).status, 'rejected')
  assert.deepEqual(archive, baseline)
})

test('an attached GitHub image takes precedence over the image link', () => {
  const url = 'https://github.com/user-attachments/assets/1a2b3c4d-0123-4567-89ab-123456abcdef'
  const { issue } = issueEvent(payload, student, 17, `![cover](${url})`)
  assert.equal(parseRequest(issue.body).imageUrl, url)
})
