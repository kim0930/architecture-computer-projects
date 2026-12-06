export const REQUEST_PREFIX = '[Archive] '
export const LIMITS = { title: 120, description: 2400, members: 20, member: 70, url: 1200 }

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

export function editorLogins(value) {
  return [...new Set(value.split(/[\s,]+/).filter(Boolean).map(login => login.toLowerCase()))]
}

export function validLogin(login) {
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(login) && login.length <= 39
}
