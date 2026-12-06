import { archiveEndpoint } from './backend-config.mjs'

export async function connectArchive() {
  if (!archiveEndpoint) return null

  async function api(payload, id) {
    const options = {
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
    }
    if (payload) {
      options.method = 'POST'
      options.headers = { 'Content-Type': 'text/plain;charset=UTF-8' }
      options.body = JSON.stringify(payload)
    }
    let response
    let data
    try {
      const url = new URL(archiveEndpoint)
      if (id) url.searchParams.set('id', id)
      response = await fetch(url, options)
      if (!response.ok) throw new Error('Request failed')
      data = await response.json()
    } catch {
      throw Object.assign(new Error('저장 서비스에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요.'), { code: 'unavailable' })
    }
    if (!data.ok) throw Object.assign(new Error(data.message), { code: data.code, teamId: data.teamId })
    return data
  }

  return {
    async readProjects() {
      return new Map(Object.entries((await api()).projects))
    },
    async readProject(id) {
      return (await api(null, id)).projects[id]
    },
    async readDashboard(token) {
      return (await api({ action: 'dashboard', token })).teams
    },
    async getSession(id, token) {
      const { role, access, githubUrl } = await api({ action: 'session', id, token })
      return { role, access, githubUrl }
    },
    async saveAccess(id, token, revision, enabled, code) {
      return (await api({ action: 'access', id, token, revision, enabled, code })).access
    },
    async saveProjects(token, changes) {
      return (await api({ action: 'projectBatch', token, changes })).projects
    },
    async saveProject(team, token, action, fields) {
      const { project, githubUrl } = await api({ action, id: team.id, token, revision: team.liveRevision ?? 0, fields })
      return { ...project, githubUrl }
    },
  }
}
