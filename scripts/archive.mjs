import { readFile } from 'node:fs/promises'
import { editorLogins, LIMITS, projectUrl, REQUEST_PREFIX, validLogin } from '../project-rules.mjs'

const dataPath = 'projects.json'
const imageAttachment = /https:\/\/github\.com\/user-attachments\/assets\/[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}\b/gi

class RejectedRequest extends Error {}

function requireThat(condition, message) {
  if (!condition) throw new RejectedRequest(message)
}

export function parseRequest(body) {
  const match = /^\s*```json\r?\n([\s\S]+?)\r?\n```([\s\S]*)$/i.exec(body ?? '')
  requireThat(match, '양식이 올바르지 않습니다. 웹사이트의 양식에서 새 요청을 만들어 주세요.')
  let request
  try {
    request = JSON.parse(match[1])
  } catch {
    throw new RejectedRequest('요청 내용을 읽을 수 없습니다. 웹사이트에서 양식을 다시 작성해 주세요.')
  }
  requireThat(request && typeof request === 'object' && !Array.isArray(request), '요청이 올바르지 않습니다.')
  const attachments = [...new Set(match[2].match(imageAttachment) ?? [])]
  requireThat(attachments.length <= 1, '대표 이미지는 한 장만 첨부할 수 있습니다.')
  if (attachments.length) {
    requireThat(request.action === 'edit', '이미지는 프로젝트 편집 요청에만 첨부할 수 있습니다.')
    request.imageUrl = attachments[0]
  }
  return request
}

function textField(value, title, limit, required = false) {
  requireThat(typeof value === 'string', `${title} 항목을 확인해 주세요.`)
  const text = value.trim()
  requireThat(text.length <= limit && (!required || text), `${title} 항목의 길이를 확인해 주세요.`)
  return text
}

function urlField(value, title, image = false) {
  const text = textField(value, title, LIMITS.url)
  const url = projectUrl(text, image)
  requireThat(!text || (url && url.length <= LIMITS.url), `${title}에 올바른 주소를 입력해 주세요.`)
  return url
}

export async function applyRequest(archive, event, resolveAccount) {
  const { issue, repository, sender } = event
  try {
    requireThat(issue?.title?.startsWith(REQUEST_PREFIX) && !issue.pull_request, '지원하지 않는 요청입니다.')
    requireThat(sender?.type === 'User' && sender.id === issue.user?.id, 'GitHub 사용자 계정으로 요청을 등록해 주세요.')
    const request = parseRequest(issue.body)
    const team = archive.teams.find(item => item.id === request.id)
    requireThat(team, '프로젝트를 찾을 수 없습니다.')
    requireThat(['access', 'edit'].includes(request.action), '지원하지 않는 요청입니다.')
    if (request.action === 'access') {
      requireThat(sender.id === repository.owner.id, '저장소 소유자만 프로젝트 편집 권한을 변경할 수 있습니다.')
    } else {
      requireThat(team.editors.some(editor => editor.id === sender.id), '이 프로젝트의 편집 권한이 없습니다.')
    }
    if (team.lastIssue === issue.number) {
      return { status: 'replay', message: '이미 저장된 변경을 다시 게시했습니다.' }
    }
    requireThat(request.revision === team.revision, '작성하는 동안 프로젝트가 변경되었습니다. 웹사이트를 새로고침하고 다시 제출해 주세요.')

    let updates
    if (request.action === 'access') {
      requireThat(typeof request.editors === 'string' && request.editors.length <= 500, 'GitHub 사용자명을 확인해 주세요.')
      const logins = editorLogins(request.editors.replace(/(^|[\s,])@/g, '$1'))
      requireThat(logins.length <= 10 && logins.every(validLogin), '유효한 GitHub 사용자명을 최대 10개 입력해 주세요.')
      const editors = await Promise.all(logins.map(async login => {
        const account = await resolveAccount(login)
        requireThat(account?.type === 'User' && Number.isSafeInteger(account.id), `GitHub 사용자 @${login} 계정을 찾을 수 없습니다.`)
        return { id: account.id, login: account.login }
      }))
      updates = { editors: [...new Map(editors.map(editor => [editor.id, editor])).values()].sort((a, b) => a.id - b.id) }
    } else {
      requireThat(Array.isArray(request.members) && request.members.length <= LIMITS.members, '팀 구성원은 최대 20명까지 입력할 수 있습니다.')
      updates = {
        title: textField(request.title, '프로젝트 제목', LIMITS.title, true),
        description: textField(request.description, '프로젝트 소개', LIMITS.description),
        members: [...new Set(request.members.map(item => textField(item, '팀 구성원', LIMITS.member, true)))],
        projectUrl: urlField(request.projectUrl, '프로젝트 결과물 링크'),
        imageUrl: urlField(request.imageUrl, '대표 이미지 링크', true),
      }
    }
    if (Object.keys(updates).every(key => JSON.stringify(team[key]) === JSON.stringify(updates[key]))) {
      return { status: 'unchanged', message: '이미 같은 내용이 저장되어 있습니다.' }
    }
    if (request.action === 'edit') updates.sample = false
    Object.assign(team, updates, { revision: team.revision + 1, lastIssue: issue.number })
    const message = request.action !== 'access'
      ? '프로젝트 정보를 게시했습니다.'
      : team.editors.length ? '지정한 GitHub 계정의 프로젝트 편집을 열었습니다.' : '프로젝트 편집을 닫았습니다.'
    return { status: 'updated', message }
  } catch (error) {
    if (!(error instanceof RejectedRequest)) throw error
    return { status: 'rejected', message: error.message }
  }
}

async function api(path, options = {}) {
  const response = await fetch(`${process.env.GITHUB_API_URL}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${process.env.GH_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
    },
  })
  if (response.status === 404 && path.startsWith('/users/')) return null
  if (!response.ok) throw new Error(`GitHub API request failed with status ${response.status}`)
  return response.json()
}

export async function processIssue(event) {
  const contentPath = `/repos/${process.env.GITHUB_REPOSITORY}/contents/${dataPath}`
  const file = await api(`${contentPath}?ref=main`)
  const archive = JSON.parse(Buffer.from(file.content, 'base64').toString('utf8'))
  const result = await applyRequest(archive, event, login => api(`/users/${encodeURIComponent(login)}`))
  if (result.status === 'updated') {
    await api(contentPath, {
      method: 'PUT',
      body: JSON.stringify({
        branch: 'main',
        sha: file.sha,
        message: `Update project archive from issue #${event.issue.number}`,
        content: Buffer.from(JSON.stringify(archive, null, 2) + '\n').toString('base64'),
      }),
    })
  }
  return result
}

export async function readEvent() {
  return JSON.parse(await readFile(process.env.GITHUB_EVENT_PATH, 'utf8'))
}

export async function reportIssue(event, message, close) {
  const path = `/repos/${process.env.GITHUB_REPOSITORY}/issues/${event.issue.number}`
  await api(`${path}/comments`, { method: 'POST', body: JSON.stringify({ body: message }) })
  if (close) await api(path, { method: 'PATCH', body: JSON.stringify({ state: 'closed' }) })
}
