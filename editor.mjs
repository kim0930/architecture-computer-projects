import { CODE_SUBMISSION, PPT_SUBMISSION, LIMITS } from './project-rules.mjs'
import { mergeProject, projectFields, submissionFields } from './project-data.mjs?v=2026-5'

function field(el, form, label, name, value, { rows, type = 'text', maxLength, options, required = false } = {}) {
  const wrapper = el('label', 'project-field')
  const input = el(options ? 'select' : rows ? 'textarea' : 'input')
  if (options) {
    for (const [key, text] of Object.entries(options)) {
      const choice = el('option', '', text)
      choice.value = key
      input.append(choice)
    }
  } else if (rows) {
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

function projectForm(el, team, save) {
  const details = el('details', 'project-form-panel')
  details.open = true
  details.append(el('summary', '', '프로젝트 정보 수정'))
  const form = el('form', 'project-form')
  field(el, form, '프로젝트 제목', 'title', team.title, { required: true, maxLength: LIMITS.title })
  field(el, form, '프로젝트 소개', 'description', team.description, { rows: 6, maxLength: LIMITS.description })
  field(el, form, '팀 구성원 (한 줄에 한 명)', 'members', team.members.join('\n'), { rows: 3, maxLength: LIMITS.members * (LIMITS.member + 1) })
  field(el, form, '프로젝트 결과물 링크', 'projectUrl', team.projectUrl, { type: 'url', maxLength: LIMITS.url })
  field(el, form, '대표 이미지 링크 (HTTPS)', 'imageUrl', team.imageUrl, { type: 'url', maxLength: LIMITS.url })
  form.append(submitButton(el, '프로젝트 정보 저장'))
  handleSave(form, feedback(el, form), async data => {
    await save('project', projectFields(data))
    return '프로젝트 정보를 저장했습니다.'
  })
  details.append(form)
  return details
}

function submissionForm(el, team, save) {
  const details = el('details', 'project-form-panel')
  details.append(el('summary', '', '관리자 제출 상태 확인'))
  const form = el('form', 'project-form')
  field(el, form, '코드 제출 상태', 'codeSubmission', team.codeSubmission ?? 'unknown', { options: CODE_SUBMISSION })
  field(el, form, 'PPT 제출 상태', 'pptSubmission', team.pptSubmission ?? 'unknown', { options: PPT_SUBMISSION })
  form.append(submitButton(el, '제출 상태 저장'))
  handleSave(form, feedback(el, form), async data => {
    await save('submission', submissionFields(data))
    return '제출 상태를 저장했습니다.'
  })
  details.append(form)
  return details
}

function accessForm(el, team, token, initial, backend, onAccessChanged) {
  const details = el('details', 'project-form-panel')
  details.append(el('summary', '', '관리자 권한 설정'))
  const form = el('form', 'project-form')
  const state = el('p', 'edit-state')
  form.append(state)
  const actions = el('div', 'form-actions')
  const open = submitButton(el, '편집 열기')
  const close = submitButton(el, '편집 닫기', true)
  actions.append(open, close)
  form.append(actions)
  let active = initial
  function update() {
    state.textContent = active.enabled ? '편집 열림' : '편집 닫힘'
    state.classList.toggle('is-open', active.enabled)
    open.hidden = active.enabled
    close.hidden = !active.enabled
  }
  update()
  const status = feedback(el, form)
  handleSave(form, status, async (_data, button) => {
    const enabled = button !== close
    active = await backend.saveAccess(team.id, token, active.revision, enabled)
    update()
    onAccessChanged(active.enabled)
    return enabled ? '이 팀의 편집을 열었습니다.' : '이 팀의 편집 권한을 닫았습니다.'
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
  const adminStorage = 'architectureArchive:admin'

  function remember(value) {
    try {
      if (value) sessionStorage.setItem(adminStorage, value)
      else sessionStorage.removeItem(adminStorage)
    } catch {
      // A browser can block storage. The active editor stays usable in this tab.
    }
  }

  function lastSession() {
    try {
      return sessionStorage.getItem(adminStorage)
    } catch {
      return null
    }
  }

  function signedOut(notice = '') {
    view.replaceChildren()
    session.replaceChildren()
    const form = el('form', 'project-form')
    field(el, form, '관리자 키', 'token', '', { type: 'password', required: true, maxLength: 64 })
    form.elements.token.autocomplete = 'off'
    form.append(submitButton(el, '편집 시작'))
    const status = feedback(el, form)
    status.textContent = notice
    handleSave(form, status, async data => {
      await signedIn(data.token.trim().toLowerCase())
      return ''
    })
    session.append(form)
  }

  async function signedIn(token) {
    const access = await backend.getAccess(team.id, token)
    remember(token)
    const logout = el('button', 'project-action secondary', '편집 종료')
    logout.type = 'button'
    logout.addEventListener('click', () => {
      remember('')
      signedOut()
    })
    session.replaceChildren(el('p', 'form-help', '관리자로 편집 중'), logout)

    const save = async (action, fields) => {
      const updated = await backend.saveProject(current, token, action, fields)
      current = mergeProject(current, updated)
      onSaved(current)
    }
    view.replaceChildren()
    const editor = projectForm(el, current, save)
    editor.hidden = !access.enabled
    view.append(
      accessForm(el, current, token, access, backend, enabled => { editor.hidden = !enabled }),
      editor,
      submissionForm(el, current, save),
    )
  }

  const saved = lastSession()
  if (saved) {
    session.append(el('p', 'form-help', '이 팀의 편집 권한을 확인하는 중…'))
    signedIn(saved).catch(error => {
      if (error.code === 'forbidden') remember('')
      signedOut(messageFor(error))
    })
  } else {
    signedOut()
  }
  return section
}
