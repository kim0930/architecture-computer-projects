import assert from 'node:assert/strict'
import test from 'node:test'
import { githubSubmission, mergeProject, projectFields, submissionFields } from '../project-data.mjs'
import { coverSource } from '../project-rules.mjs'

const sample = {
  id: 'team-01', section: 'front', sample: true,
  title: '예시 프로젝트', description: '', members: [], projectUrl: '', githubUrl: '',
}

test('editor input only includes project information', () => {
  const actual = projectFields({
    ...sample, title: ' 수정한 제목 ', members: '팀원 A\r\n팀원 B\n팀원 A',
    projectUrl: 'https://example.com/result', githubUrl: 'https://github.com/team/repo',
  })
  assert.deepEqual(actual, {
    title: '수정한 제목', description: '', members: '팀원 A\n팀원 B',
    projectUrl: 'https://example.com/result', githubUrl: 'https://github.com/team/repo', sample: false,
  })
})

test('a GitHub submission accepts a repository address or a blank value', () => {
  assert.deepEqual(githubSubmission({ githubUrl: ' https://github.com/team/repo/tree/main ' }), { githubUrl: 'https://github.com/team/repo/tree/main' })
  assert.deepEqual(githubSubmission({ githubUrl: ' ' }), { githubUrl: '' })
  assert.throws(() => githubSubmission({ githubUrl: 'https://github.com.evil.example/team/repo' }))
  assert.throws(() => githubSubmission({ githubUrl: 'https://github.com/team' }))
})

test('team identities are retained when merging a new submission flag', () => {
  const baseline = { ...sample, githubSubmitted: false }
  const statusOnly = mergeProject(baseline, { githubSubmitted: true, revision: 1 })
  assert.equal(statusOnly.title, sample.title)
  assert.deepEqual(statusOnly.members, [])
  assert.equal(statusOnly.githubSubmitted, true)
  const next = mergeProject(statusOnly, { members: '팀원 A\n팀원 B', revision: 2 })
  assert.equal(next.section, 'front')
  assert.equal(next.id, 'team-01')
  assert.equal(next.liveRevision, 2)
  assert.equal(next.githubSubmitted, true)
  assert.deepEqual(next.members, ['팀원 A', '팀원 B'])
})

test('project links reject executable URLs and image previews allow only raster data', () => {
  assert.throws(() => projectFields({ ...sample, members: '', projectUrl: 'javascript:alert(1)' }))
  assert.equal(coverSource({ imageData: 'data:image/svg+xml;base64,AAAA' }), '')
  assert.equal(coverSource({ imageUrl: 'https://example.com/legacy-cover.png' }), 'https://example.com/legacy-cover.png')
  assert.equal(coverSource({ imageData: 'data:image/webp;base64,AAAA' }), 'data:image/webp;base64,AAAA')
})

test('PPT submissions accept a direct file URL or a sharing URL, and a blank clears the link', () => {
  const input = { githubUrl: '' }
  for (const pptUrl of ['https://example.com/lecture.pptx', 'https://drive.google.com/file/d/example/view?usp=sharing']) {
    assert.equal(submissionFields({ ...input, pptUrl }).pptUrl, pptUrl)
    assert.equal(projectFields({ ...sample, members: '', pptUrl }).pptUrl, pptUrl)
  }
  assert.deepEqual(submissionFields({ ...input, pptUrl: ' ' }), { githubUrl: '', pptUrl: '' })
  assert.deepEqual(submissionFields(input), input)
  for (const pptUrl of ['javascript:alert(1)', 'file:///slides.pptx', 'https://user@example.com/slides', 'https://example.com/' + 'a'.repeat(1200)]) {
    assert.throws(() => submissionFields({ ...input, pptUrl }), /PPT 파일 링크/)
  }
})

test('the submission-only save validates a standalone result link and omits other links', () => {
  assert.deepEqual(submissionFields({ projectUrl: ' https://example.com/result ' }), {
    projectUrl: 'https://example.com/result',
  })
  assert.deepEqual(submissionFields({ projectUrl: ' ' }), { projectUrl: '' })
  assert.throws(() => submissionFields({ projectUrl: 'file:///result.html' }), /결과물 링크/)
})

test('the junior message is optional, trimmed, and limited to 500 characters', () => {
  const input = { ...sample, members: '' }
  assert.equal(projectFields({ ...input, messageToJuniors: '  작은 모형부터 실험해 보세요. ' }).messageToJuniors, '작은 모형부터 실험해 보세요.')
  assert.equal(projectFields({ ...input, messageToJuniors: '' }).messageToJuniors, '')
  assert.equal(projectFields(input).messageToJuniors, undefined)
  assert.throws(() => projectFields({ ...input, messageToJuniors: '예'.repeat(501) }), /500자/)
})
