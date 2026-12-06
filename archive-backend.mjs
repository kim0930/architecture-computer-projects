import { archiveEndpoint } from './backend-config.mjs'

export async function connectArchive() {
  if (!archiveEndpoint) return null

  async function api(payload, query = {}) {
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
      for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value)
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
    async readArchive(year, id) {
      const query = year === undefined ? { latest: '1' } : { year }
      if (id) Object.assign(query, { id, detail: '1' })
      return api(null, query)
    },
    async recordActivity({ id, year }, token, action, comment) {
      const { activity, already } = await api({ action, id, year, token, comment })
      return { activity, already }
    },
    async readAdminConfig() {
      const { salt, imported = false } = await api(null, { adminPassword: '1' })
      return { salt, imported }
    },
    async rotateAdminPassword(token, nextToken, salt) {
      await api({ action: 'rotateAdminPassword', token, nextToken, salt })
    },
    async readVaultKey(token) {
      return (await api({ action: 'adminVault', token })).vaultKey
    },
    async openTeams(token, year, changes) {
      return (await api({ action: 'accessBatch', token, year, changes })).accesses
    },
    async readEditCodes(token, year) {
      return api({ action: 'editCodeList', token, year })
    },
    async readComments({ id, year }, token) {
      return (await api({ action: 'adminComments', id, year, token })).activity
    },
    async deleteComment({ id, year }, token, commentId) {
      return (await api({ action: 'deleteComment', id, year, token, commentId })).activity
    },
    async readDashboard(token, year) {
      return api({ action: 'dashboard', token, year, latest: year === undefined })
    },
    async createYear(token, year, front, back) {
      return api({ action: 'createYear', token, year, front, back })
    },
    async getSession({ id, year }, token) {
      const { role, access, githubUrl, pptUrl } = await api({ action: 'session', id, year, token })
      return { role, access, githubUrl, pptUrl }
    },
    async saveAccess({ id, year }, token, revision, enabled, code, codeBox) {
      return (await api({ action: 'access', id, year, token, revision, enabled, code, codeBox })).access
    },
    async readEditCode({ id, year }, token, revision) {
      const { codeBox, vaultKey } = await api({ action: 'editCode', id, year, token, revision })
      return { codeBox, vaultKey }
    },
    async registerEditCode({ id, year }, token, revision, code, codeBox) {
      await api({ action: 'registerEditCode', id, year, token, revision, code, codeBox })
    },
    async saveProjects(year, token, changes) {
      return (await api({ action: 'projectBatch', year, token, changes })).projects
    },
    async saveProject(team, token, action, fields) {
      const { id, year, liveRevision = 0 } = team
      const { project, githubUrl, pptUrl } = await api({ action, id, year, token, revision: liveRevision, fields })
      return { ...project, githubUrl, pptUrl }
    },
  }
}
