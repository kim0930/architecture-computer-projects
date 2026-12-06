export const LIMITS = { title: 120, description: 2400, members: 20, member: 70, url: 1200, juniorMessage: 500, comment: 300 }
export const GITHUB_URL_MAX = 500
export const COVER_DATA_LIMIT = 18000

export function projectUrl(value, image = false) {
  if (typeof value !== 'string' || !value.trim() || value.length > LIMITS.url) return ''
  try {
    const url = new URL(value.trim())
    if (url.username || url.password) return ''
    if (url.protocol === 'https:' || (!image && url.protocol === 'http:')) return url.href
  } catch {
    return ''
  }
  return ''
}

export function coverSource(team) {
  const data = team.imageData
  if (typeof data === 'string' && data.length <= COVER_DATA_LIMIT
    && /^data:image\/(webp|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/.test(data)) return data
  return projectUrl(team.imageUrl, true)
}

