import { connectArchive } from './archive-backend.mjs?v=2026-7'
import { ADMIN_SESSION_KEY, keepEditToken, newTeamCode, readEditToken, showTeamCode } from './editor.mjs?v=2026-7'
import { CODE_SUBMISSION, PPT_SUBMISSION } from './project-rules.mjs'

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

function renderRow(team, backend, token, onChange) {
  const label = `${groups[team.section]} ${team.number}팀`
  const row = el('tr')
  const heading = el('th')
  heading.scope = 'row'
  const link = el('a', '', `${team.number}팀`)
  link.href = `team.html?id=${encodeURIComponent(team.id)}&v=2026-7`
  link.setAttribute('aria-label', `${label} 상세 페이지`)
  heading.append(link, el('small', 'dashboard-team-title', team.title))

  const accessCell = statusCell('', false)
  const code = statusCell(CODE_SUBMISSION[team.codeSubmission] ?? CODE_SUBMISSION.unknown,
    ['github', 'folder'].includes(team.codeSubmission))
  const ppt = statusCell(PPT_SUBMISSION[team.pptSubmission] ?? PPT_SUBMISSION.unknown,
    team.pptSubmission === 'submitted')
  const controls = el('td')
  const buttons = el('div', 'dashboard-actions')
  const open = el('button', 'project-action')
  const close = el('button', 'project-action secondary', '닫기')
  open.type = close.type = 'button'
  close.setAttribute('aria-label', `${label} 편집 닫기`)
  buttons.append(open, close)
  controls.append(buttons)
  row.append(heading, accessCell, code, ppt, controls)

  const responseRow = el('tr', 'dashboard-response')
  responseRow.hidden = true
  const responseCell = el('td')
  responseCell.colSpan = 5
  const status = el('p', 'request-status')
  status.setAttribute('role', 'status')
  const codePanel = el('div', 'team-code-panel')
  responseCell.append(status, codePanel)
  responseRow.append(responseCell)

  function updateAccess() {
    accessCell.firstChild.textContent = team.access.enabled ? '열림' : '닫힘'
    accessCell.firstChild.classList.toggle('active', team.access.enabled)
    open.textContent = team.access.enabled ? '재발급' : '열기'
    open.setAttribute('aria-label', `${label} ${team.access.enabled ? '편집 코드 재발급' : '편집 열기'}`)
    close.hidden = !team.access.enabled
  }

  async function saveAccess(enabled) {
    open.disabled = close.disabled = true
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
      open.disabled = close.disabled = false
      if (closed) open.focus()
    }
  }

  updateAccess()
  open.addEventListener('click', () => void saveAccess(true))
  close.addEventListener('click', () => void saveAccess(false))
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
    for (const title of ['팀', '편집 권한', '코드 제출', 'PPT 제출', '편집 관리']) {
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
  const [backend, response] = await Promise.all([connectArchive(), fetch('projects.json?v=2026-7', { cache: 'no-cache' })])
  if (!backend || !response.ok) throw new Error('관리자 화면을 불러올 수 없습니다. 새로고침해 주세요.')
  const { teams } = await response.json()
  const login = async token => {
    if (!/^[a-f0-9]{64}$/.test(token)) throw Object.assign(new Error('관리자 키를 확인해 주세요.'), { code: 'forbidden' })
    const remote = new Map((await backend.readDashboard(token)).map(team => [team.id, team]))
    if (teams.some(team => !remote.has(team.id))) throw new Error('팀 현황을 모두 불러오지 못했습니다. 새로고침해 주세요.')
    const data = teams.map(team => ({ ...team, ...remote.get(team.id) }))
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
