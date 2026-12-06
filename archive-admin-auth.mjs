const encoder = new TextEncoder()
export const ADMIN_PASSWORD_MIN = 8
export const ADMIN_PASSWORD_MAX = 128

const encodeHex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')

async function deriveToken(password, salt) {
  if (!globalThis.crypto?.subtle) throw new Error('HTTPS 관리자 화면에서 다시 시도해 주세요.')
  if (!/^[a-f0-9]{32}$/.test(salt)) throw new Error('관리자 로그인 설정을 불러오지 못했습니다.')
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits'])
  const saltBytes = Uint8Array.from(salt.match(/../g), pair => Number.parseInt(pair, 16))
  const bits = await crypto.subtle.deriveBits({
    name: 'PBKDF2',
    hash: 'SHA-256',
    iterations: 600_000,
    salt: saltBytes,
  }, key, 256)
  return encodeHex(new Uint8Array(bits))
}

export async function prepareAdminToken(backend, credential) {
  const { salt, imported } = await backend.readAdminConfig()
  if (salt) return deriveToken(credential, salt)
  if (!imported) return credential.trim().toLowerCase()

  const upgraded = await makeAdminCredential(credential, credential)
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(credential))
  try {
    await backend.rotateAdminPassword(encodeHex(new Uint8Array(digest)), upgraded.nextToken, upgraded.salt)
    return upgraded.nextToken
  } catch (error) {
    if (error.code !== 'forbidden' && error.code !== 'unavailable') throw error
    const current = await backend.readAdminConfig()
    if (current.salt) return deriveToken(credential, current.salt)
    throw error
  }
}

export async function makeAdminCredential(password, confirmation) {
  if (password.length < ADMIN_PASSWORD_MIN || password.length > ADMIN_PASSWORD_MAX || !password.trim()) {
    throw new Error('새 비밀번호를 8~128자로 입력해 주세요.')
  }
  if (password !== confirmation) throw new Error('새 비밀번호와 확인 입력이 일치하지 않습니다.')
  const salt = encodeHex(crypto.getRandomValues(new Uint8Array(16)))
  return { salt, nextToken: await deriveToken(password, salt) }
}
