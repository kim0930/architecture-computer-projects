import { GITHUB_URL_MAX, LIMITS, projectUrl } from './project-rules.mjs'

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
  if (input.projectUrl.trim() && (!output || output.length > LIMITS.url)) {
    throw new Error('결과물 링크에 유효한 HTTP 또는 HTTPS 주소를 입력해 주세요.')
  }
  return { title, description, members: [...new Set(names)].join('\n'), projectUrl: output, ...submissionFields(input), sample: false }
}

export function submissionFields(input) {
  const links = githubSubmission(input)
  if (input.pptUrl === undefined) return links

  const address = input.pptUrl.trim()
  const pptUrl = projectUrl(address)
  if (address && (!pptUrl || pptUrl.length > LIMITS.url)) {
    throw new Error('PPT 파일 링크에 유효한 HTTP 또는 HTTPS 주소를 입력해 주세요.')
  }
  return { ...links, pptUrl }
}

export function githubSubmission(input) {
  const address = input.githubUrl.trim()
  if (!address) return { githubUrl: '' }
  const match = /^https:\/\/(?:www\.)?github\.com\/([a-z\d-]{1,39})\/([a-z\d_.-]+)(?:\/[^\s?#\\]*)?(?:[?#][^\s\\]*)?$/i.exec(address)
  if (!match || ['.', '..'].includes(match[2]) || address.length > GITHUB_URL_MAX) {
    throw new Error('GitHub 저장소 주소를 입력해 주세요.')
  }
  return { githubUrl: address }
}

export function mergeProject(team, stored) {
  if (!stored) return team
  const { revision, members, ...fields } = stored
  const names = typeof members === 'string' ? members.split('\n').filter(Boolean) : team.members
  return { ...team, ...fields, liveRevision: revision, members: names }
}
