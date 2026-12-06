const encoder = new TextEncoder()
const boxFormat = /^v1:([a-f0-9]{24}):([a-f0-9]{80})$/
export const TEAM_CODE_FORMAT = /^[a-f0-9]{48}$/

const encodeHex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
const decodeHex = hex => Uint8Array.from(hex.match(/../g), pair => Number.parseInt(pair, 16))

async function boxKey(token) {
  if (!/^[a-f0-9]{64}$/.test(token) || !globalThis.crypto?.subtle) {
    throw new Error('HTTPS 관리자 화면에서 관리자 키로 다시 로그인해 주세요.')
  }
  const root = await crypto.subtle.importKey('raw', decodeHex(token), 'HKDF', false, ['deriveKey'])
  return crypto.subtle.deriveKey({
    name: 'HKDF',
    hash: 'SHA-256',
    salt: encoder.encode('architecture-archive'),
    info: encoder.encode('team-edit-code-v1'),
  }, root, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}

function encryptionOptions({ year, id }, revision, iv) {
  return {
    name: 'AES-GCM',
    iv,
    additionalData: encoder.encode(JSON.stringify([year, id, revision])),
  }
}

export async function sealTeamCode(team, token, revision, code) {
  if (!TEAM_CODE_FORMAT.test(code)) throw new Error('팀 편집 코드 48자리를 입력해 주세요.')
  const key = await boxKey(token)
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const data = await crypto.subtle.encrypt(encryptionOptions(team, revision, iv), key, decodeHex(code))
  return `v1:${encodeHex(iv)}:${encodeHex(new Uint8Array(data))}`
}

export async function openTeamCode(team, token, revision, box) {
  const match = boxFormat.exec(box)
  if (!match) throw new Error('저장된 편집 코드를 읽을 수 없습니다.')
  const key = await boxKey(token)
  const options = encryptionOptions(team, revision, decodeHex(match[1]))
  return encodeHex(new Uint8Array(await crypto.subtle.decrypt(options, key, decodeHex(match[2]))))
}

async function issueTeamCode(team, vaultKey, revision) {
  const code = encodeHex(crypto.getRandomValues(new Uint8Array(24)))
  return { code, codeBox: await sealTeamCode(team, vaultKey, revision + 1, code) }
}

export async function updateTeamAccess(backend, team, token, revision, enabled) {
  const { code, codeBox } = enabled
    ? await issueTeamCode(team, await backend.readVaultKey(token) || token, revision)
    : { code: '' }
  const access = await backend.saveAccess(team, token, revision, enabled, code, codeBox)
  return { access, code }
}

export async function openClosedTeams(backend, teams, token, year) {
  const vaultKey = await backend.readVaultKey(token) || token
  const changes = await Promise.all(teams.map(async team => ({
    id: team.id,
    revision: team.access.revision,
    ...await issueTeamCode(team, vaultKey, team.access.revision),
  })))
  return backend.openTeams(token, year, changes)
}

export async function readIssuedTeamCodes(backend, token, year) {
  const { codes, vaultKey } = await backend.readEditCodes(token, year)
  return Promise.all(codes.map(async ({ id, enabled, revision, codeBox }) => {
    if (!enabled || !codeBox) return { id, enabled, code: '' }
    try {
      const code = await openTeamCode({ id, year }, vaultKey || token, revision, codeBox)
      return { id, enabled, code }
    } catch {
      return { id, enabled, code: '' }
    }
  }))
}
