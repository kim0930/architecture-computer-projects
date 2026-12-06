import { GITHUB_URL_MAX, LIMITS, coverSource } from './project-rules.mjs?v=2026-21'
import { mergeProject, projectFields } from './project-data.mjs?v=2026-21'
import { compressCover } from './cover-image.mjs?v=2026-21'
import { adminHref, BASE_YEAR } from './archive-years.mjs?v=2026-21'
import { openTeamCode, sealTeamCode, TEAM_CODE_FORMAT, updateTeamAccess } from './archive-team-codes.mjs?v=2026-21'
import { ADMIN_PASSWORD_MAX, prepareAdminToken } from './archive-admin-auth.mjs?v=2026-21'

export const ADMIN_SESSION_KEY = 'architectureArchive:admin'

export function readEditToken(key) {
  try {
    return sessionStorage.getItem(key)
  } catch {
    return null
  }
}

export function keepEditToken(key, value) {
  try {
    if (value) sessionStorage.setItem(key, value)
    else sessionStorage.removeItem(key)
  } catch {
    // The active editor stays usable in browsers that block session storage.
  }
}

function field(el, form, label, name, value, { rows, type = 'text', maxLength, required = false } = {}) {
  const wrapper = el('label', 'project-field')
  const input = el(rows ? 'textarea' : 'input')
  if (rows) {
    input.rows = rows
  } else {
    input.type = type
  }
  input.name = name
  input.value = value
  input.required = required
  if (maxLength) input.maxLength = maxLength
  wrapper.append(el('span', '', label), input)
  form.append(wrapper)
}

function feedback(el, form) {
  const status = el('p', 'request-status')
  status.setAttribute('role', 'status')
  form.append(status)
  return status
}

function messageFor(error) {
  if (error.code === 'forbidden') return error.message || '관리자 권한을 확인해 주세요.'
  if (error.code === 'unavailable') return '저장 서버에 연결할 수 없습니다. 인터넷 연결을 확인하고 다시 시도해 주세요.'
  return error.message
}

function handleSave(form, status, save) {
  form.addEventListener('submit', async event => {
    event.preventDefault()
    const buttons = Array.from(form.querySelectorAll('button[type="submit"]'))
    buttons.forEach(button => { button.disabled = true })
    status.textContent = '저장하는 중…'
    try {
      status.textContent = await save(Object.fromEntries(new FormData(form)), event.submitter)
    } catch (error) {
      status.textContent = messageFor(error)
    } finally {
      buttons.forEach(button => { button.disabled = false })
    }
  })
}

function submitButton(el, label, secondary = false) {
  const button = el('button', secondary ? 'project-action secondary' : 'project-action', label)
  button.type = 'submit'
  return button
}

function coverField(el, form, team, onChange) {
  let choice
  let saved = coverSource(team)
  const label = el('label', 'project-field', '대표 이미지 파일')
  const input = el('input')
  input.type = 'file'
  input.accept = 'image/jpeg,image/png,image/webp,image/gif,image/avif'
  label.append(input)
  const preview = el('img', 'cover-preview')
  preview.alt = '대표 이미지 미리보기'
  const remove = el('button', 'project-action secondary', '대표 이미지 제거')
  remove.type = 'button'
  const status = el('p', 'request-status')
  status.setAttribute('role', 'status')

  function show(source) {
    if (source) preview.src = source
    else preview.removeAttribute('src')
    preview.hidden = remove.hidden = !source
  }

  input.addEventListener('change', () => {
    const file = input.files[0]
    if (!file) return
    const pending = compressCover(file).then(data => ({ data }), error => ({ error }))
    choice = pending
    onChange()
    status.textContent = '이미지를 준비하는 중…'
    const local = URL.createObjectURL(file)
    const revoke = () => URL.revokeObjectURL(local)
    preview.addEventListener('load', revoke, { once: true })
    preview.addEventListener('error', revoke, { once: true })
    show(local)
    pending.then(result => {
      if (choice !== pending) return
      status.textContent = result.error?.message || ''
      show(result.data || saved)
    })
  })
  remove.addEventListener('click', () => {
    choice = null
    input.value = ''
    status.textContent = ''
    show('')
    onChange()
  })
  form.append(label, el('p', 'form-help', '24MB 이하의 이미지 파일을 선택하세요. 업로드할 때 웹용으로 자동 압축됩니다.'), status, preview, remove)
  show(saved)

  return {
    changed: () => choice !== undefined,
    async capture() {
      const pending = choice
      if (pending === undefined) return { pending, fields: {} }
      if (pending === null) return { pending, fields: { coverImage: null } }
      const { data, error } = await pending
      if (error) throw error
      return { pending, fields: { coverImage: data } }
    },
    saved(project, pending) {
      saved = coverSource(project)
      if (choice === pending) {
        choice = undefined
        input.value = ''
        show(saved)
      }
    },
  }
}

export function projectInputs(el, form, team, { includeSubmissions = true, onCoverChange = () => {} } = {}) {
  field(el, form, '프로젝트 제목', 'title', team.title, { required: true, maxLength: LIMITS.title })
  field(el, form, '프로젝트 소개', 'description', team.description, { rows: 6, maxLength: LIMITS.description })
  field(el, form, '팀 구성원 (한 줄에 한 명)', 'members', team.members.join('\n'), { rows: 3, maxLength: LIMITS.members * (LIMITS.member + 1) })
  field(el, form, '후배들에게 한마디', 'messageToJuniors', team.messageToJuniors ?? '', { rows: 3, maxLength: LIMITS.juniorMessage })
  if (includeSubmissions) {
    field(el, form, '프로젝트 결과물 링크', 'projectUrl', team.projectUrl, { type: 'url', maxLength: LIMITS.url })
    field(el, form, 'GitHub 저장소 주소', 'githubUrl', team.githubUrl ?? '', { type: 'url', maxLength: GITHUB_URL_MAX })
    field(el, form, 'PPT 파일 링크', 'pptUrl', team.pptUrl ?? '', { type: 'url', maxLength: LIMITS.url })
  }
  return coverField(el, form, team, onCoverChange)
}

function projectForm(el, team, save) {
  const details = el('details', 'project-form-panel')
  details.open = true
  details.append(el('summary', '', '프로젝트 정보 수정'))
  const form = el('form', 'project-form')
  const cover = projectInputs(el, form, team)
  form.append(submitButton(el, '프로젝트 정보 저장'))
  handleSave(form, feedback(el, form), async data => {
    const captured = await cover.capture()
    const saved = await save('project', { ...projectFields(data), ...captured.fields })
    cover.saved(saved, captured.pending)
    return '프로젝트 정보를 저장했습니다.'
  })
  details.append(form)
  return details
}

export function showTeamCode(el, panel, code, status) {
  const label = el('label', 'project-field', '팀 편집 코드')
  const value = el('input')
  value.readOnly = true
  value.autocomplete = 'off'
  value.value = code
  label.append(value)
  const copy = el('button', 'project-action secondary', '편집 코드 복사')
  copy.type = 'button'
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(code)
      status.textContent = '편집 코드를 복사했습니다.'
    } catch {
      value.select()
      status.textContent = '선택된 편집 코드를 복사해 주세요.'
    }
  })
  const hide = el('button', 'project-action secondary', '코드 숨기기')
  hide.type = 'button'
  hide.addEventListener('click', () => {
    const active = document.querySelector(`[data-view-code][aria-controls="${panel.id}"]`)
    panel.replaceChildren()
    status.textContent = '편집 코드를 숨겼습니다.'
    active?.focus({ preventScroll: true })
  })
  const actions = el('div', 'form-actions')
  actions.append(copy, hide)
  panel.replaceChildren(el('p', 'form-help', '이 팀의 팀원에게만 코드를 전달하세요.'), label, actions)
}

function showCodeRegistration(el, panel, status, backend, team, token, revision, vaultKey) {
  const label = el('label', 'project-field', '기존 편집 코드')
  const input = el('input')
  input.type = 'password'
  input.maxLength = 48
  input.autocomplete = 'off'
  label.append(input)
  const save = el('button', 'project-action secondary', '기존 코드 등록')
  save.type = 'button'
  panel.append(label, save)

  input.addEventListener('keydown', event => {
    if (event.key === 'Enter') {
      event.preventDefault()
      save.click()
    }
  })
  save.addEventListener('click', async () => {
    const code = input.value.trim().toLowerCase()
    if (!TEAM_CODE_FORMAT.test(code)) {
      status.textContent = '현재 사용 중인 팀 편집 코드 48자를 입력해 주세요.'
      input.focus()
      return
    }
    save.disabled = input.disabled = true
    status.textContent = '기존 편집 코드를 등록하는 중…'
    const current = () => panel.isConnected && panel.contains(input)
    try {
      const box = await sealTeamCode(team, vaultKey, revision, code)
      if (!current()) return
      await backend.registerEditCode(team, token, revision, code, box)
      if (!current()) return
      status.textContent = '기존 편집 코드를 등록했습니다.'
      showTeamCode(el, panel, code, status)
    } catch (error) {
      if (current()) status.textContent = messageFor(error)
    } finally {
      save.disabled = input.disabled = false
    }
  })
}

export async function revealTeamCode(el, panel, status, backend, team, token, revision) {
  panel.replaceChildren()
  status.textContent = '편집 코드를 불러오는 중…'
  const { codeBox, vaultKey = token } = await backend.readEditCode(team, token, revision)
  if (codeBox) {
    try {
      const code = await openTeamCode(team, vaultKey, revision, codeBox)
      showTeamCode(el, panel, code, status)
      return '현재 발급된 편집 코드입니다.'
    } catch {
      // The original code can be re-registered after the administrator key changes.
    }
  }
  showCodeRegistration(el, panel, status, backend, team, token, revision, vaultKey)
  return '기존 코드 원문을 입력해 등록하거나, 코드를 찾을 수 없으면 재발급해 주세요.'
}

function accessForm(el, team, token, initial, backend) {
  const details = el('details', 'project-form-panel')
  details.append(el('summary', '', '관리자 권한 설정'))
  const form = el('form', 'project-form')
  const state = el('p', 'edit-state')
  form.append(state)
  const actions = el('div', 'form-actions')
  const open = submitButton(el, '편집 열기')
  const close = submitButton(el, '편집 닫기', true)
  const view = submitButton(el, '편집 코드 보기', true)
  view.dataset.viewCode = ''
  actions.append(view, open, close)
  const codePanel = el('div', 'team-code-panel')
  codePanel.id = 'team-edit-code'
  view.setAttribute('aria-controls', codePanel.id)
  form.append(actions, codePanel)
  let active = initial
  function update() {
    state.textContent = active.enabled ? '편집 열림' : '편집 닫힘'
    state.classList.toggle('is-open', active.enabled)
    open.textContent = active.enabled ? '새 편집 코드 발급' : '편집 열기'
    view.hidden = close.hidden = !active.enabled
  }
  update()
  const status = feedback(el, form)
  handleSave(form, status, async (_data, button) => {
    if (button === view) return revealTeamCode(el, codePanel, status, backend, team, token, active.revision)
    const enabled = button !== close
    const { access, code } = await updateTeamAccess(backend, team, token, active.revision, enabled)
    active = access
    update()
    codePanel.replaceChildren()
    if (enabled) showTeamCode(el, codePanel, code, status)
    return enabled ? '이 팀의 편집 코드를 발급했습니다.' : '이 팀의 편집을 닫았습니다. 기존 코드는 만료되었습니다.'
  })
  details.append(form)
  return details
}

export function projectControls(el, team, backend, onSaved) {
  const section = el('section', 'project-controls')
  section.id = 'project-editing'
  const heading = el('h2', '', '프로젝트 편집')
  heading.id = 'project-editing-title'
  section.setAttribute('aria-labelledby', heading.id)
  const session = el('div', 'editing-session')
  const view = el('div')
  section.append(heading, session, view)
  if (!backend) {
    view.append(el('p', 'form-help', '편집 서비스에 연결할 수 없습니다. 페이지를 새로고침해 주세요.'))
    return section
  }

  let current = team
  const teamStorage = 'architectureArchive:editor:' + (team.year === BASE_YEAR ? team.id : `${team.year}:${team.id}`)

  function lastSession() {
    for (const key of [ADMIN_SESSION_KEY, teamStorage]) {
      const token = readEditToken(key)
      if (token) return { key, token }
    }
    return null
  }

  function signedOut(notice = '') {
    view.replaceChildren()
    session.replaceChildren()
    const form = el('form', 'project-form')
    field(el, form, '관리자 비밀번호 또는 팀 편집 코드', 'token', '', { type: 'password', required: true, maxLength: ADMIN_PASSWORD_MAX })
    form.elements.token.autocomplete = 'off'
    form.append(submitButton(el, '편집 시작'))
    const status = feedback(el, form)
    status.textContent = notice
    handleSave(form, status, async data => {
      const teamCode = data.token.trim().toLowerCase()
      if (TEAM_CODE_FORMAT.test(teamCode)) {
        try {
          await signedIn(teamCode)
          return ''
        } catch (error) {
          if (error.code !== 'forbidden') throw error
          const adminToken = await prepareAdminToken(backend, data.token)
          if (adminToken === teamCode) throw error
          await signedIn(adminToken)
          return ''
        }
      }
      await signedIn(await prepareAdminToken(backend, data.token))
      return ''
    })
    session.append(form)
  }

  async function signedIn(token) {
    const { role, access, githubUrl, pptUrl } = await backend.getSession(team, token)
    if (role !== 'admin' && role !== 'editor') throw new Error('페이지를 새로고침한 뒤 다시 로그인해 주세요.')
    const admin = role === 'admin'
    const storageKey = admin ? ADMIN_SESSION_KEY : teamStorage
    keepEditToken(storageKey, token)
    const logout = el('button', 'project-action secondary', '편집 종료')
    logout.type = 'button'
    logout.addEventListener('click', () => {
      keepEditToken(storageKey, '')
      signedOut()
    })
    session.replaceChildren(el('p', 'form-help', admin ? '관리자로 편집 중' : '팀원으로 편집 중'), logout)
    if (admin) {
      const dashboard = el('a', 'project-action secondary', '전체 팀 관리')
      dashboard.href = adminHref(team.year)
      session.append(dashboard)
    }

    const save = async (action, fields) => {
      const updated = await backend.saveProject(current, token, action, fields)
      current = mergeProject(current, updated)
      onSaved(current)
      return current
    }
    current = { ...current, githubUrl, pptUrl }
    view.replaceChildren()
    if (admin) view.append(accessForm(el, current, token, access, backend))
    view.append(projectForm(el, current, save))
  }

  const saved = lastSession()
  if (saved) {
    session.append(el('p', 'form-help', '이 팀의 편집 권한을 확인하는 중…'))
    signedIn(saved.token).catch(error => {
      if (error.code === 'forbidden') keepEditToken(saved.key, '')
      signedOut(messageFor(error))
    })
  } else {
    signedOut()
  }
  return section
}
