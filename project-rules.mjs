export const REQUEST_PREFIX = '[Archive] '
export const LIMITS = { title: 120, description: 2400, members: 20, member: 70, url: 1200 }
export const CODE_SUBMISSION = { unknown: '미확인', none: '미제출', github: 'GitHub', folder: '코드 폴더' }
export const PPT_SUBMISSION = { unknown: '미확인', none: '미제출', submitted: '제출' }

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
