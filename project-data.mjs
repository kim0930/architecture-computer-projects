import { CODE_SUBMISSION, PPT_SUBMISSION, LIMITS, projectUrl } from './project-rules.mjs'

export function projectFields(input) {
  const title = input.title.trim()
  if (!title || title.length > LIMITS.title) throw new Error('프로젝트 제목을 입력해 주세요.')
  const description = input.description.trim()
  if (description.length > LIMITS.description) throw new Error('프로젝트 소개는 2,400자 이내로 입력해 주세요.')
  const names = input.members.split(/\r?\n/).map(name => name.trim()).filter(Boolean)
  if (names.length > LIMITS.members || names.some(name => name.length > LIMITS.member)) {
    throw new Error('팀 구성원은 이름당 70자, 최대 20명까지 입력할 수 있습니다.')
  }
  const output = projectUrl(input.projectUrl)
  const image = projectUrl(input.imageUrl, true)
  if (input.projectUrl.trim() && (!output || output.length > LIMITS.url)) {
    throw new Error('결과물 링크에 유효한 HTTP 또는 HTTPS 주소를 입력해 주세요.')
  }
  if (input.imageUrl.trim() && (!image || image.length > LIMITS.url)) {
    throw new Error('대표 이미지 링크에 유효한 HTTPS 주소를 입력해 주세요.')
  }
  return { title, description, members: [...new Set(names)].join('\n'), projectUrl: output, imageUrl: image, sample: false }
}

export function submissionFields(input) {
  if (!Object.hasOwn(CODE_SUBMISSION, input.codeSubmission) || !Object.hasOwn(PPT_SUBMISSION, input.pptSubmission)) {
    throw new Error('제출 상태를 선택해 주세요.')
  }
  return { codeSubmission: input.codeSubmission, pptSubmission: input.pptSubmission }
}

export function mergeProject(team, stored) {
  if (!stored) return team
  const { revision, members, ...fields } = stored
  const names = typeof members === 'string' ? members.split('\n').filter(Boolean) : team.members
  return { ...team, ...fields, liveRevision: revision, members: names }
}
