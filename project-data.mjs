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
  const extra = {}
  if (input.messageToJuniors !== undefined) {
    const message = input.messageToJuniors.trim()
    if (message.length > LIMITS.juniorMessage) throw new Error('후배들에게 한마디는 500자 이내로 입력해 주세요.')
    extra.messageToJuniors = message
  }
  return { title, description, members: [...new Set(names)].join('\n'), ...extra, ...submissionFields(input), sample: false }
}

function sharedLink(value, label) {
  const address = value.trim()
  const url = projectUrl(address)
  if (address && (!url || url.length > LIMITS.url)) {
    throw new Error(`${label}에 유효한 HTTP 또는 HTTPS 주소를 입력해 주세요.`)
  }
  return url
}

export function submissionFields(input) {
  const links = input.githubUrl === undefined ? {} : githubSubmission(input)
  if (input.pptUrl !== undefined) links.pptUrl = sharedLink(input.pptUrl, 'PPT 파일 링크')
  if (input.projectUrl !== undefined) links.projectUrl = sharedLink(input.projectUrl, '결과물 링크')
  return links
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
