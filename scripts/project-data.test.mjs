import assert from 'node:assert/strict'
import test from 'node:test'
import { mergeProject, projectFields, submissionFields } from '../project-data.mjs'

const sample = {
  id: 'team-01', section: 'front', sample: true,
  title: '예시 프로젝트', description: '', members: [], projectUrl: '', imageUrl: '',
}

test('editor input only includes project information', () => {
  const actual = projectFields({
    ...sample, title: ' 수정한 제목 ', members: '팀원 A\r\n팀원 B\n팀원 A',
    projectUrl: 'https://example.com/result', imageUrl: 'https://example.com/cover.png',
    codeSubmission: 'github', pptSubmission: 'submitted',
  })
  assert.deepEqual(actual, {
    title: '수정한 제목', description: '', members: '팀원 A\n팀원 B',
    projectUrl: 'https://example.com/result', imageUrl: 'https://example.com/cover.png', sample: false,
  })
})

test('only the allowed submission states are accepted', () => {
  assert.deepEqual(submissionFields({
    codeSubmission: 'folder', pptSubmission: 'submitted', attachment: 'https://example.com/material.pptx',
  }), { codeSubmission: 'folder', pptSubmission: 'submitted' })
  assert.throws(() => submissionFields({ codeSubmission: 'zip', pptSubmission: 'submitted' }))
  assert.throws(() => submissionFields({ codeSubmission: 'github', pptSubmission: true }))
})

test('team identities are retained and unknown submission statuses are separate from none', () => {
  const baseline = { ...sample, codeSubmission: 'unknown', pptSubmission: 'unknown' }
  const statusOnly = mergeProject(baseline, { codeSubmission: 'none', revision: 1 })
  assert.equal(statusOnly.title, sample.title)
  assert.deepEqual(statusOnly.members, [])
  assert.equal(statusOnly.pptSubmission, 'unknown')
  const next = mergeProject(statusOnly, { members: '팀원 A\n팀원 B', revision: 2 })
  assert.equal(next.section, 'front')
  assert.equal(next.id, 'team-01')
  assert.equal(next.liveRevision, 2)
  assert.equal(next.codeSubmission, 'none')
  assert.deepEqual(next.members, ['팀원 A', '팀원 B'])
})

test('a project cannot save executable URLs or arbitrary data as the representative image', () => {
  assert.throws(() => projectFields({ ...sample, members: '', projectUrl: 'javascript:alert(1)' }))
  assert.throws(() => projectFields({ ...sample, members: '', imageUrl: 'data:image/png;base64,AAAA' }))
})
