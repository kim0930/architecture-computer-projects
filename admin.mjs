import { connectArchive } from './archive-backend.mjs?v=2026-8'
import { ADMIN_SESSION_KEY, keepEditToken, newTeamCode, readEditToken, showTeamCode } from './editor.mjs?v=2026-8'
import { CODE_SUBMISSION, PPT_SUBMISSION } from './project-rules.mjs'
import { submissionFields } from './project-data.mjs?v=2026-8'

const content = document.querySelector('#admin-content')
const logout = document.querySelector('#admin-logout')
const groups = { front: '앞반', back: '뒷반' }

function el(tag, className, text) {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

function statusCell(text, active) {
  const cell = el('td')
  cell.append(el('span', active ? 'dashboard-status active' : 'dashboard-status', text))
  return cell
}

function statusSelect(label, options, value) {
  const select = el('select', 'dashboard-select')
  select.setAttribute('aria-label', label)
  for (const [key, name] of Object.entries(options)) {
    const option = el('option', '', name)
    option.value = key
    select.append(option)
  }
  select.value = value
  return select
}

function getSubmissionStatus(team) {
  return submissionFields({
    codeSubmission: team.codeSubmission ?? 'unknown',
    pptSubmission: team.pptSubmission ?? 'unknown',
  })
}

function sameStatus(a, b) {
  return a.codeSubmission === b.codeSubmission && a.pptSubmission === b.pptSubmission
}

function renderRow(team, backend, token, onChange) {
  const label = `${groups[team.section]} ${team.number}팀`
  const row = el('tr')
  const heading = el('th')
  heading.scope = 'row'
  const link = el('a', '', `${team.number}팀`)
  link.href = `team.html?id=${encodeURIComponent(team.id)}&v=2026-8`
  link.setAttribute('aria-label', `${label} 상세 페이지`)
  heading.append(link, el('small', 'dashboard-team-title', team.title))

  const accessCell = statusCell('', false)
  let savedStatus = getSubmissionStatus(team)
  const code = statusSelect(`${label} 코드 제출 상태`, CODE_SUBMISSION, savedStatus.codeSubmission)
  const ppt = statusSelect(`${label} PPT 제출 상태`, PPT_SUBMISSION, savedStatus.pptSubmission)
  const codeCell = el('td')
  const pptCell = el('td')
  const saveCell = el('td')
  const saveStatus = el('button', 'project-action secondary dashboard-save', '저장')
  saveStatus.type = 'button'
  saveStatus.setAttribute('aria-label', `${label} 제출 상태 저장`)
  codeCell.append(code)
  pptCell.append(ppt)
  saveCell.append(saveStatus)
  const controls = el('td')
  const buttons = el('div', 'dashboard-actions')
  const open = el('button', 'project-action')
  const close = el('button', 'project-action secondary', '닫기')
  open.type = close.type = 'button'
  close.setAttribute('aria-label', `${label} 편집 닫기`)
  buttons.append(open, close)
  controls.append(buttons)
  row.append(heading, accessCell, codeCell, pptCell, saveCell, controls)

  const responseRow = el('tr', 'dashboard-response')
  responseRow.hidden = true
  const responseCell = el('td')
  responseCell.colSpan = 6
  const status = el('p', 'request-status')
  status.setAttribute('role', 'status')
  const codePanel = el('div', 'team-code-panel')
  responseCell.append(status, codePanel)
  responseRow.append(responseCell)

  function selectedStatus() {
    return { codeSubmission: code.value, pptSubmission: ppt.value }
  }

  function updateStatusControls(busy = false) {
    const changed = !sameStatus(savedStatus, selectedStatus())
    code.disabled = ppt.disabled = open.disabled = close.disabled = busy
    saveStatus.disabled = busy || !changed
    saveStatus.classList.toggle('pending', changed)
    code.classList.toggle('active', ['github', 'folder'].includes(code.value))
    ppt.classList.toggle('active', ppt.value === 'submitted')
  }

  function updateAccess() {
    accessCell.firstChild.textContent = team.access.enabled ? '열림' : '닫힘'
    accessCell.firstChild.classList.toggle('active', team.access.enabled)
    open.textContent = team.access.enabled ? '재발급' : '열기'
    open.setAttribute('aria-label', `${label} ${team.access.enabled ? '편집 코드 재발급' : '편집 열기'}`)
    close.hidden = !team.access.enabled
  }

  async function saveAccess(enabled) {
    updateStatusControls(true)
    responseRow.hidden = false
    status.textContent = '편집 권한을 저장하는 중…'
    let closed = false
    try {
      const code = enabled ? newTeamCode() : ''
      const replaced = team.access.enabled
      team.access = await backend.saveAccess(team.id, token, team.access.revision, enabled, code)
      codePanel.replaceChildren()
      updateAccess()
      onChange()
      if (enabled) {
        status.textContent = replaced ? '편집 코드를 재발급했습니다. 기존 코드는 만료되었습니다.' : '편집을 열고 코드를 발급했습니다.'
        showTeamCode(el, codePanel, code, status)
      } else {
        status.textContent = '편집을 닫았습니다. 기존 코드는 만료되었습니다.'
        closed = true
      }
    } catch (error) {
      if (error.code === 'conflict') codePanel.replaceChildren()
      status.textContent = error.message
    } finally {
      updateStatusControls()
      if (closed) open.focus()
    }
  }

  async function saveSubmissionStatus() {
    const next = selectedStatus()
    if (sameStatus(next, savedStatus)) return
    updateStatusControls(true)
    responseRow.hidden = false
    status.textContent = '제출 상태를 저장하는 중…'
    try {
      const latest = await backend.readProject(team.id)
      const latestStatus = getSubmissionStatus({ ...team.submissionDefaults, ...latest })
      if (!sameStatus(latestStatus, savedStatus)) {
        throw new Error('제출 상태가 다른 곳에서 변경되었습니다. 페이지를 새로고침해 확인해 주세요.')
      }
      const stored = await backend.saveProject({ id: team.id, liveRevision: latest?.revision }, token, 'submission', submissionFields(next))
      savedStatus = submissionFields(stored)
      code.value = savedStatus.codeSubmission
      ppt.value = savedStatus.pptSubmission
      status.textContent = '제출 상태를 저장했습니다.'
    } catch (error) {
      status.textContent = error.message
    } finally {
      updateStatusControls()
    }
  }

  updateAccess()
  updateStatusControls()
  open.addEventListener('click', () => void saveAccess(true))
  close.addEventListener('click', () => void saveAccess(false))
  code.addEventListener('change', () => updateStatusControls())
  ppt.addEventListener('change', () => updateStatusControls())
  saveStatus.addEventListener('click', () => void saveSubmissionStatus())
  return [row, responseRow]
}

function dashboard(teams, backend, token) {
  const summary = el('p', 'dashboard-summary')
  summary.setAttribute('role', 'status')
  const updateSummary = () => {
    const openCount = teams.filter(team => team.access.enabled).length
    summary.textContent = `총 ${teams.length}팀 · 편집 열림 ${openCount}팀 · 닫힘 ${teams.length - openCount}팀`
  }
  updateSummary()
  const tables = el('div', 'dashboard-grid')

  for (const [key, name] of Object.entries(groups)) {
    const section = el('section', 'dashboard-class')
    const groupTitle = el('h2', '', name)
    groupTitle.id = `dashboard-${key}`
    section.setAttribute('aria-labelledby', groupTitle.id)
    section.append(groupTitle)
    const scroll = el('div', 'dashboard-table-scroll')
    scroll.tabIndex = 0
    scroll.setAttribute('role', 'region')
    scroll.setAttribute('aria-label', `${name} 팀 현황표`)
    const table = el('table', 'dashboard-table')
    table.setAttribute('aria-labelledby', groupTitle.id)
    const head = el('thead')
    const header = el('tr')
    for (const title of ['팀', '편집 권한', '코드 제출', 'PPT 제출', '제출 저장', '편집 관리']) {
      const column = el('th', '', title)
      column.scope = 'col'
      header.append(column)
    }
    head.append(header)
    const body = el('tbody')
    for (const team of teams.filter(team => team.section === key)) {
      body.append(...renderRow(team, backend, token, updateSummary))
    }
    table.append(head, body)
    scroll.append(table)
    section.append(scroll)
    tables.append(section)
  }
  logout.hidden = false
  content.replaceChildren(summary, tables)
}

function loginForm(login, message = '') {
  logout.hidden = true
  const form = el('form', 'project-form dashboard-login')
  const label = el('label', 'project-field', '관리자 키')
  const input = el('input')
  input.type = 'password'
  input.required = true
  input.maxLength = 64
  input.autocomplete = 'off'
  label.append(input)
  const submit = el('button', 'project-action', '관리자 로그인')
  submit.type = 'submit'
  const status = el('p', 'request-status', message)
  status.setAttribute('role', 'status')
  form.append(label, submit, status)
  form.addEventListener('submit', async event => {
    event.preventDefault()
    submit.disabled = true
    status.textContent = '관리자 키를 확인하는 중…'
    try {
      await login(input.value.trim().toLowerCase())
    } catch (error) {
      status.textContent = error.message
    } finally {
      submit.disabled = false
    }
  })
  content.replaceChildren(form)
}

async function start() {
  const [backend, response] = await Promise.all([connectArchive(), fetch('projects.json?v=2026-8', { cache: 'no-cache' })])
  if (!backend || !response.ok) throw new Error('관리자 화면을 불러올 수 없습니다. 새로고침해 주세요.')
  const { teams } = await response.json()
  const login = async token => {
    if (!/^[a-f0-9]{64}$/.test(token)) throw Object.assign(new Error('관리자 키를 확인해 주세요.'), { code: 'forbidden' })
    const remote = new Map((await backend.readDashboard(token)).map(team => [team.id, team]))
    if (teams.some(team => !remote.has(team.id))) throw new Error('팀 현황을 모두 불러오지 못했습니다. 새로고침해 주세요.')
    const data = teams.map(team => ({ ...team, ...remote.get(team.id), submissionDefaults: getSubmissionStatus(team) }))
    keepEditToken(ADMIN_SESSION_KEY, token)
    dashboard(data, backend, token)
  }
  logout.addEventListener('click', () => {
    keepEditToken(ADMIN_SESSION_KEY, '')
    loginForm(login)
  })
  const token = readEditToken(ADMIN_SESSION_KEY)
  if (token) {
    try {
      await login(token)
    } catch (error) {
      if (error.code === 'forbidden') keepEditToken(ADMIN_SESSION_KEY, '')
      loginForm(login, error.message)
    }
  } else {
    loginForm(login)
  }
}

start().catch(error => {
  const status = el('p', 'request-status', error.message)
  status.setAttribute('role', 'status')
  content.replaceChildren(status)
})
