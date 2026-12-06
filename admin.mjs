import { connectArchive } from './archive-backend.mjs?v=2026-22'
import { ADMIN_SESSION_KEY, keepEditToken, readEditToken, showTeamCode, revealTeamCode, projectInputs } from './editor.mjs?v=2026-22'
import { GITHUB_URL_MAX, LIMITS, projectUrl } from './project-rules.mjs?v=2026-22'
import { mergeProject, projectFields, submissionFields } from './project-data.mjs?v=2026-22'
import { adminHref, archiveHref, BASE_YEAR, teamHref, yearOptions, yearTeams } from './archive-years.mjs?v=2026-22'
import { openClosedTeams, readIssuedTeamCodes, updateTeamAccess } from './archive-team-codes.mjs?v=2026-22'
import { ADMIN_PASSWORD_MIN, ADMIN_PASSWORD_MAX, makeAdminCredential, prepareAdminToken } from './archive-admin-auth.mjs?v=2026-22'
import { activityDate } from './engagement.mjs?v=2026-22'

const content = document.querySelector('#admin-content')
const logout = document.querySelector('#admin-logout')
const groups = { front: '앞반', back: '뒷반' }
const columns = ['팀', '편집 권한', '제출 링크', '링크 저장', '편집 관리', '댓글·좋아요']
const submissions = [
  { name: 'githubUrl', label: 'GitHub 저장소 주소', badge: 'GitHub', placeholder: 'https://github.com/…', maxLength: GITHUB_URL_MAX },
  { name: 'pptUrl', label: 'PPT 파일 링크', badge: 'PPT', placeholder: 'https://…', maxLength: LIMITS.url },
  { name: 'projectUrl', label: '프로젝트 결과물 링크', badge: '결과물 링크', placeholder: 'https://…', maxLength: LIMITS.url },
]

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

function commentsControl(team, label, backend, token, runUpdate) {
  const cell = el('td', 'dashboard-activity')
  const counts = el('p', 'dashboard-activity-count')
  const manage = el('button', 'project-action secondary dashboard-save', '댓글 관리')
  manage.type = 'button'
  manage.setAttribute('aria-label', `${label} 댓글 관리`)
  manage.setAttribute('aria-expanded', 'false')
  cell.append(counts, manage)

  const row = el('tr', 'dashboard-project-row')
  row.hidden = true
  row.id = `comments-${team.id}`
  manage.setAttribute('aria-controls', row.id)
  const main = el('td')
  main.colSpan = columns.length
  const panel = el('section', 'dashboard-comments')
  const header = el('div', 'dashboard-comments-header')
  const heading = el('h3', '', `${label} 댓글`)
  heading.id = `comments-title-${team.id}`
  heading.tabIndex = -1
  panel.setAttribute('aria-labelledby', heading.id)
  const close = el('button', 'project-action secondary dashboard-save', '닫기')
  close.type = 'button'
  close.setAttribute('aria-label', `${label} 댓글 관리 닫기`)
  header.append(heading, close)
  const status = el('p', 'request-status')
  status.setAttribute('role', 'status')
  const list = el('ol', 'engagement-list')
  const empty = el('p', 'form-help', '아직 댓글이 없습니다.')
  empty.hidden = true
  panel.append(header, status, list, empty)
  main.append(panel)
  row.append(main)

  function showCounts({ comments = 0, likes = 0 } = {}) {
    counts.textContent = `댓글 ${comments} · 좋아요 ${likes}`
  }

  function show({ counts: totals, comments }) {
    showCounts(totals[team.id])
    list.replaceChildren(...comments.map(({ id, text, date }) => {
      const item = el('li', 'dashboard-comment')
      const remove = el('button', 'project-action secondary dashboard-save', '삭제')
      remove.type = 'button'
      remove.setAttribute('aria-label', `${label} 댓글 삭제`)
      remove.addEventListener('click', () => {
        if (window.confirm('이 댓글을 삭제할까요?')) {
          heading.focus()
          void load(() => backend.deleteComment(team, token, id), '댓글을 삭제하는 중…', '댓글을 삭제했습니다.')
        }
      })
      item.append(el('p', '', text), activityDate(el, date), remove)
      return item
    }))
    list.hidden = comments.length === 0
    empty.hidden = comments.length > 0
  }

  async function load(request, pending, notice = '') {
    await runUpdate(async () => {
      status.textContent = pending
      try {
        show(await request())
        status.textContent = notice
      } catch (error) {
        status.textContent = error.message
      }
    })
  }

  function setOpen(open) {
    row.hidden = !open
    manage.setAttribute('aria-expanded', String(open))
    if (open) {
      heading.focus()
      void load(() => backend.readComments(team, token), '댓글을 불러오는 중…')
    } else {
      manage.focus()
    }
  }

  manage.addEventListener('click', () => setOpen(row.hidden))
  close.addEventListener('click', () => setOpen(false))
  showCounts(team.activity)
  return {
    cell, row,
    updateControls(busy) {
      manage.disabled = close.disabled = list.inert = busy
    },
  }
}

function renderRow(team, backend, token, onChange, runUpdate, saveBatch, onAccessChange) {
  const label = `${groups[team.section]} ${team.number}팀`
  const row = el('tr')
  const heading = el('th')
  heading.scope = 'row'
  const link = el('a', '', `${team.number}팀`)
  link.href = teamHref(team)
  link.setAttribute('aria-label', `${label} 상세 페이지`)
  const teamTitle = el('small', 'dashboard-team-title', team.title)
  const toggle = el('button', 'project-action secondary dashboard-project-toggle', '정보 편집')
  toggle.type = 'button'
  toggle.setAttribute('aria-label', `${label} 정보 편집`)
  heading.append(link, teamTitle, toggle)

  const accessCell = statusCell('', false)
  const addressCell = el('td', 'dashboard-submissions-cell')
  const links = submissions.map(field => {
    const group = el('div', 'dashboard-submission')
    const status = el('span', 'submission-badge', field.badge)
    status.setAttribute('role', 'img')
    const input = el('input', 'dashboard-submission-address')
    input.type = 'url'
    input.placeholder = field.placeholder
    input.maxLength = field.maxLength
    input.setAttribute('aria-label', `${label} ${field.label}`)
    const saved = team[field.name] ?? ''
    input.value = saved
    group.append(status, input)
    addressCell.append(group)
    return { ...field, input, status, saved }
  })
  const pptLink = el('a', 'dashboard-submission-open', 'PPT 파일 열기')
  pptLink.target = '_blank'
  pptLink.rel = 'noopener noreferrer'
  pptLink.setAttribute('aria-label', `${label} PPT 파일 열기 (새 탭)`)
  addressCell.append(pptLink)
  const saveCell = el('td')
  const saveStatus = el('button', 'project-action secondary dashboard-save', '저장')
  saveStatus.type = 'button'
  saveStatus.setAttribute('aria-label', `${label} 제출 링크 저장`)
  saveCell.append(saveStatus)
  const controls = el('td')
  const buttons = el('div', 'dashboard-actions')
  const open = el('button', 'project-action')
  const close = el('button', 'project-action secondary', '닫기')
  const view = el('button', 'project-action secondary', '코드 보기')
  open.type = close.type = view.type = 'button'
  close.setAttribute('aria-label', `${label} 편집 닫기`)
  view.setAttribute('aria-label', `${label} 편집 코드 보기`)
  view.dataset.viewCode = ''
  view.setAttribute('aria-controls', `code-${team.id}`)
  buttons.append(view, open, close)
  controls.append(buttons)
  const comments = commentsControl(team, label, backend, token, runUpdate)
  row.append(heading, accessCell, addressCell, saveCell, controls, comments.cell)

  const projectRow = el('tr', 'dashboard-project-row')
  projectRow.id = `project-fields-${team.id}`
  projectRow.hidden = true
  toggle.setAttribute('aria-expanded', 'false')
  toggle.setAttribute('aria-controls', projectRow.id)
  const projectCell = el('td')
  projectCell.colSpan = columns.length
  const form = el('form', 'project-form dashboard-project-form')
  form.setAttribute('aria-label', `${label} 프로젝트 편집`)
  const cover = projectInputs(el, form, team, { includeSubmissions: false, onCoverChange: onChange })
  const readFields = () => Object.fromEntries(new FormData(form))
  let savedFields = readFields()
  const saveTeam = el('button', 'project-action secondary', '이 팀 정보 저장')
  saveTeam.type = 'submit'
  form.append(saveTeam)
  projectCell.append(form)
  projectRow.append(projectCell)

  const responseRow = el('tr', 'dashboard-response')
  responseRow.hidden = true
  const responseCell = el('td')
  responseCell.colSpan = columns.length
  const status = el('p', 'request-status')
  status.setAttribute('role', 'status')
  const codePanel = el('div', 'team-code-panel')
  codePanel.id = `code-${team.id}`
  responseCell.append(status, codePanel)
  responseRow.append(responseCell)

  const linkChanged = link => link.saved !== link.input.value.trim()
  const linksChanged = () => links.some(linkChanged)
  const readLinks = (changedOnly = false) => Object.fromEntries(
    (changedOnly ? links.filter(linkChanged) : links).map(link => [link.name, link.input.value]),
  )
  const projectChanged = () => cover.changed()
    || Object.keys(savedFields).some(name => form.elements[name].value !== savedFields[name])
  const dirty = () => linksChanged() || projectChanged()

  function updateControls(busy) {
    open.disabled = close.disabled = view.disabled = toggle.disabled = busy
    comments.updateControls(busy)
    form.inert = busy
    saveStatus.disabled = busy || !linksChanged()
    saveTeam.disabled = busy || !dirty()
    saveStatus.classList.toggle('pending', linksChanged())
    toggle.classList.toggle('pending', dirty())
    toggle.textContent = dirty() ? '정보 편집 · 변경됨' : '정보 편집'
    for (const { name, input, status, label, saved } of links) {
      input.disabled = busy
      const submitted = name === 'projectUrl' ? Boolean(projectUrl(saved)) : Boolean(saved)
      status.setAttribute('aria-label', `${label} ${submitted ? '제출' : '미제출'}`)
      status.classList.toggle('submitted', submitted)
    }
    const url = projectUrl(team.pptUrl)
    pptLink.hidden = !url
    if (url) pptLink.href = url
    else pptLink.removeAttribute('href')
  }

  const expanded = () => !projectRow.hidden
  function setExpanded(value) {
    projectRow.hidden = !value
    toggle.setAttribute('aria-expanded', String(value))
  }

  async function prepare() {
    const change = { id: team.id, revision: team.liveRevision }
    if (!projectChanged()) {
      return { change: { ...change, action: 'submissions', fields: submissionFields(readLinks(true)) } }
    }
    const fields = projectFields({ ...readFields(), ...readLinks() })
    const image = await cover.capture()
    return { change: { ...change, action: 'project', fields: { ...fields, ...image.fields } }, image }
  }

  function apply(saved, image) {
    const { project, githubUrl, pptUrl } = saved
    Object.assign(team, mergeProject(team, { ...project, githubUrl, pptUrl }))
    for (const link of links) link.saved = link.input.value = team[link.name] ?? ''
    teamTitle.textContent = team.title
    if (image) {
      const { title, description, members, messageToJuniors = '' } = team
      for (const [name, value] of Object.entries({ title, description, members: members.join('\n'), messageToJuniors })) {
        form.elements[name].value = value
      }
      cover.saved(team, image.pending)
      savedFields = readFields()
    }
  }

  function updateAccess() {
    accessCell.firstChild.textContent = team.access.enabled ? '열림' : '닫힘'
    accessCell.firstChild.classList.toggle('active', team.access.enabled)
    open.textContent = team.access.enabled ? '재발급' : '열기'
    open.setAttribute('aria-label', `${label} ${team.access.enabled ? '편집 코드 재발급' : '편집 열기'}`)
    view.hidden = close.hidden = !team.access.enabled
  }

  async function saveAccess(enabled) {
    const closed = await runUpdate(async () => {
      responseRow.hidden = false
      status.textContent = '편집 권한을 저장하는 중…'
      try {
        const replaced = team.access.enabled
        const { access, code } = await updateTeamAccess(backend, team, token, team.access.revision, enabled)
        applyAccess(access)
        onAccessChange()
        if (enabled) {
          status.textContent = replaced ? '편집 코드를 재발급했습니다. 기존 코드는 만료되었습니다.' : '편집을 열고 코드를 발급했습니다.'
          showTeamCode(el, codePanel, code, status)
        } else {
          status.textContent = '편집을 닫았습니다. 기존 코드는 만료되었습니다.'
        }
        return !enabled
      } catch (error) {
        if (error.code === 'conflict') codePanel.replaceChildren()
        status.textContent = error.message
      }
    })
    if (closed) open.focus()
  }

  async function saveSubmissions() {
    if (!linksChanged()) return
    await runUpdate(async () => {
      responseRow.hidden = false
      status.textContent = '제출 링크를 저장하는 중…'
      try {
        const fields = submissionFields(readLinks(true))
        const { githubUrl, pptUrl, ...project } = await backend.saveProject(team, token, 'submissions', fields)
        apply({ project, githubUrl, pptUrl })
        status.textContent = '제출 링크를 저장했습니다.'
      } catch (error) {
        status.textContent = error.message
      }
    })
  }

  function applyAccess(access) {
    team.access = access
    codePanel.replaceChildren()
    updateAccess()
  }

  const controller = {
    id: team.id, label, nodes: [row, responseRow, comments.row, projectRow],
    dirty, expanded, setExpanded, updateControls, prepare, apply, applyAccess,
  }
  updateAccess()
  open.addEventListener('click', () => void saveAccess(true))
  close.addEventListener('click', () => void saveAccess(false))
  view.addEventListener('click', () => {
    void runUpdate(async () => {
      responseRow.hidden = false
      try {
        status.textContent = await revealTeamCode(el, codePanel, status, backend, team, token, team.access.revision)
      } catch (error) {
        status.textContent = error.message
      }
    })
  })
  toggle.addEventListener('click', () => {
    setExpanded(!expanded())
    onChange()
  })
  for (const { input } of links) input.addEventListener('input', onChange)
  form.addEventListener('input', onChange)
  saveStatus.addEventListener('click', () => void saveSubmissions())
  form.addEventListener('submit', event => {
    event.preventDefault()
    void saveBatch([controller])
  })
  return controller
}

function yearField(form, name, label, initial, min, max) {
  const field = el('label', 'project-field', label)
  const input = el('input')
  input.type = 'number'
  input.name = name
  input.min = min
  input.max = max
  input.step = 1
  input.required = true
  input.value = initial
  field.append(input)
  form.append(field)
}

function passwordSettings(changePassword, runUpdate, discardUnsaved) {
  const panel = el('details', 'dashboard-year-add dashboard-password-settings')
  panel.append(el('summary', 'project-action secondary', '관리자 비밀번호 변경'))
  const form = el('form', 'project-form dashboard-year-form')
  for (const [name, label] of [['password', '새 관리자 비밀번호'], ['confirmation', '새 비밀번호 확인']]) {
    const field = el('label', 'project-field', label)
    const input = el('input')
    input.type = 'password'
    input.name = name
    input.autocomplete = 'new-password'
    input.minLength = ADMIN_PASSWORD_MIN
    input.maxLength = ADMIN_PASSWORD_MAX
    input.required = true
    field.append(input)
    form.append(field)
  }
  const submit = el('button', 'project-action', '비밀번호 변경')
  submit.type = 'submit'
  const status = el('p', 'request-status')
  status.setAttribute('role', 'status')
  form.append(submit, status)
  panel.append(form)
  form.addEventListener('submit', event => {
    event.preventDefault()
    if (!discardUnsaved()) return
    void runUpdate(async () => {
      status.textContent = '관리자 비밀번호를 변경하는 중…'
      try {
        const { password, confirmation } = form.elements
        const { nextToken, salt } = await makeAdminCredential(password.value, confirmation.value)
        await changePassword(nextToken, salt)
        form.reset()
      } catch (error) {
        status.textContent = error.message
      }
    })
  })
  return panel
}

function dashboard(teams, archive, backend, token, showArchive, changePassword, { notice = '', focusYear = false } = {}) {
  const yearPanel = el('div', 'dashboard-years')
  const yearActions = el('div', 'dashboard-year-actions')
  const yearControl = el('div', 'year-control')
  const yearLabel = el('label', '', '연도')
  const yearSelect = el('select')
  yearSelect.id = yearLabel.htmlFor = 'dashboard-year'
  yearOptions(yearSelect, archive.years, archive.year)
  yearControl.append(yearLabel, yearSelect)
  const add = el('details', 'dashboard-year-add')
  add.append(el('summary', 'project-action secondary', '연도 추가'))
  const yearForm = el('form', 'project-form dashboard-year-form')
  const yearFields = el('div', 'dashboard-year-fields')
  yearField(yearFields, 'year', '새 연도', Math.max(...archive.years) + 1, BASE_YEAR + 1, 9999)
  yearField(yearFields, 'front', '앞반 팀 수', teams.filter(team => team.section === 'front').length, 0, 99)
  yearField(yearFields, 'back', '뒷반 팀 수', teams.filter(team => team.section === 'back').length, 0, 99)
  const create = el('button', 'project-action', '연도 만들기')
  create.type = 'submit'
  yearForm.append(yearFields, create)
  add.append(yearForm)
  const password = passwordSettings(changePassword, runUpdate, discardUnsaved)
  yearActions.append(yearControl, add, password)
  const yearStatus = el('p', 'request-status', notice)
  yearStatus.setAttribute('role', 'status')
  yearPanel.append(yearActions, yearStatus)

  const toolbar = el('div', 'dashboard-toolbar')
  const summary = el('p', 'dashboard-summary')
  const actions = el('div', 'dashboard-bulk-actions')
  const expand = el('button', 'project-action secondary', '모든 입력란 펼치기')
  const save = el('button', 'project-action', '변경사항 일괄 저장')
  expand.type = save.type = 'button'
  const status = el('p', 'request-status')
  status.setAttribute('role', 'status')
  actions.append(expand, save)
  toolbar.append(summary, actions, status)

  const rows = []
  const codeTools = el('section', 'dashboard-tool-panel dashboard-code-tools')
  codeTools.setAttribute('aria-label', '팀 편집 코드 일괄 관리')
  const codeActions = el('div', 'form-actions')
  const openAll = el('button', 'project-action secondary', '모든 팀 편집 열기')
  const showCodes = el('button', 'project-action secondary', '편집 코드 한 번에 보기')
  openAll.type = showCodes.type = 'button'
  showCodes.setAttribute('aria-controls', 'dashboard-issued-codes')
  showCodes.setAttribute('aria-expanded', 'false')
  const codeStatus = el('p', 'request-status')
  codeStatus.setAttribute('role', 'status')
  const allCodes = el('ul', 'dashboard-code-list')
  allCodes.id = 'dashboard-issued-codes'
  allCodes.hidden = true
  codeActions.append(openAll, showCodes)
  codeTools.append(codeActions, codeStatus, allCodes)

  function hideCodes() {
    allCodes.hidden = true
    allCodes.replaceChildren()
    showCodes.setAttribute('aria-expanded', 'false')
    showCodes.textContent = '편집 코드 한 번에 보기'
  }

  openAll.addEventListener('click', () => {
    const closed = teams.filter(team => !team.access.enabled)
    if (!closed.length || !window.confirm(`${archive.year}년도 닫힌 ${closed.length}팀의 편집을 열고 코드를 발급할까요?`)) return
    void runUpdate(async () => {
      codeStatus.textContent = '팀 편집 코드를 발급하는 중…'
      try {
        const updated = await openClosedTeams(backend, closed, token, archive.year)
        const access = new Map(updated.map(entry => [entry.id, entry.access]))
        for (const row of rows) {
          if (access.has(row.id)) row.applyAccess(access.get(row.id))
        }
        hideCodes()
        codeStatus.textContent = `${updated.length}팀의 편집을 열고 코드를 발급했습니다.`
      } catch (error) {
        codeStatus.textContent = error.message
      }
    })
  })

  showCodes.addEventListener('click', () => {
    if (!allCodes.hidden) {
      hideCodes()
      codeStatus.textContent = ''
      return
    }
    void runUpdate(async () => {
      codeStatus.textContent = '팀 편집 코드를 불러오는 중…'
      try {
        const snapshot = new Map((await readIssuedTeamCodes(backend, token, archive.year)).map(entry => [entry.id, entry]))
        allCodes.replaceChildren(...rows.map(row => {
          const item = el('li')
          const { code, enabled } = snapshot.get(row.id) || {}
          item.append(el('strong', '', row.label))
          if (code) item.append(el('code', '', code))
          else item.append(el('span', 'form-help', enabled ? '기존 코드 등록 또는 재발급 필요' : '편집 닫힘'))
          return item
        }))
        allCodes.hidden = false
        showCodes.setAttribute('aria-expanded', 'true')
        showCodes.textContent = '팀 편집 코드 숨기기'
        codeStatus.textContent = ''
      } catch (error) {
        codeStatus.textContent = error.message
      }
    })
  })

  let busy = false
  function update() {
    const openCount = teams.filter(team => team.access.enabled).length
    const dirtyCount = rows.filter(row => row.dirty()).length
    const label = `${archive.year}년도 · 총 ${teams.length}팀 · 편집 열림 ${openCount}팀 · 닫힘 ${teams.length - openCount}팀 · 저장할 변경 ${dirtyCount}팀`
    if (summary.textContent !== label) summary.textContent = label
    expand.textContent = rows.every(row => row.expanded()) ? '모든 입력란 접기' : '모든 입력란 펼치기'
    expand.disabled = logout.disabled = yearSelect.disabled = busy
    yearForm.inert = add.inert = password.inert = busy
    openAll.disabled = busy || openCount === teams.length
    showCodes.disabled = busy
    save.disabled = busy || dirtyCount === 0
    rows.forEach(row => row.updateControls(busy))
  }

  async function runUpdate(operation) {
    if (busy) return
    busy = true
    update()
    try {
      return await operation()
    } finally {
      busy = false
      update()
    }
  }

  async function saveBatch(selection) {
    const candidates = selection.filter(row => row.dirty())
    if (!candidates.length) return
    await runUpdate(async () => {
      status.textContent = `${candidates.length}팀의 변경사항을 저장하는 중…`
      try {
        const prepared = await Promise.all(candidates.map(async row => {
          try {
            return await row.prepare()
          } catch (error) {
            throw Object.assign(error, { teamId: row.id })
          }
        }))
        const saved = await backend.saveProjects(archive.year, token, prepared.map(item => item.change))
        const savedById = new Map(saved.map(item => [item.id, item]))
        candidates.forEach((row, index) => row.apply(savedById.get(row.id), prepared[index].image))
        status.textContent = `${candidates.length}팀의 변경사항을 저장했습니다.`
      } catch (error) {
        const row = candidates.find(item => item.id === error.teamId)
        row?.setExpanded(true)
        status.textContent = row ? `${row.label} · ${error.message}` : error.message
      }
    })
  }

  function discardUnsaved() {
    return !rows.some(row => row.dirty()) || window.confirm('저장하지 않은 변경사항이 있습니다. 이 연도의 변경사항을 버릴까요?')
  }

  yearSelect.addEventListener('change', () => {
    const year = Number(yearSelect.value)
    if (year === archive.year) return
    if (!discardUnsaved()) {
      yearSelect.value = archive.year
      return
    }
    void runUpdate(async () => {
      yearStatus.textContent = `${year}년도 팀을 불러오는 중…`
      try {
        showArchive(await backend.readDashboard(token, year), { focusYear: true })
      } catch (error) {
        yearSelect.value = archive.year
        yearStatus.textContent = error.message
      }
    })
  })

  yearForm.addEventListener('submit', event => {
    event.preventDefault()
    if (!discardUnsaved()) return
    const { year, front, back } = yearForm.elements
    const newYear = year.valueAsNumber
    const frontCount = front.valueAsNumber
    const backCount = back.valueAsNumber
    void runUpdate(async () => {
      yearStatus.textContent = `${newYear}년도 팀을 만드는 중…`
      try {
        const created = await backend.createYear(token, newYear, frontCount, backCount)
        showArchive(created, { notice: `${newYear}년도 팀 ${created.teams.length}개를 등록했습니다.`, focusYear: true })
      } catch (error) {
        yearStatus.textContent = error.message
      }
    })
  })

  expand.addEventListener('click', () => {
    const expanded = rows.every(row => row.expanded())
    rows.forEach(row => row.setExpanded(!expanded))
    update()
  })
  save.addEventListener('click', () => void saveBatch(rows))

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
    for (const title of columns) {
      const column = el('th', '', title)
      column.scope = 'col'
      header.append(column)
    }
    head.append(header)
    const body = el('tbody')
    for (const team of teams.filter(team => team.section === key)) {
      const row = renderRow(team, backend, token, update, runUpdate, saveBatch, hideCodes)
      rows.push(row)
      body.append(...row.nodes)
    }
    table.append(head, body)
    scroll.append(table)
    section.append(scroll)
    tables.append(section)
  }
  update()
  logout.hidden = false
  content.replaceChildren(yearPanel, codeTools, toolbar, tables)
  if (focusYear) yearSelect.focus({ preventScroll: true })
}

function loginForm(login, message = '') {
  logout.hidden = true
  const form = el('form', 'project-form dashboard-login')
  const label = el('label', 'project-field', '관리자 비밀번호')
  const input = el('input')
  input.type = 'password'
  input.required = true
  input.maxLength = ADMIN_PASSWORD_MAX
  input.autocomplete = 'current-password'
  label.append(input)
  const submit = el('button', 'project-action', '관리자 로그인')
  submit.type = 'submit'
  const status = el('p', 'request-status', message)
  status.setAttribute('role', 'status')
  form.append(label, submit, status)
  form.addEventListener('submit', async event => {
    event.preventDefault()
    submit.disabled = true
    status.textContent = '관리자 비밀번호를 확인하는 중…'
    try {
      await login(input.value)
    } catch (error) {
      status.textContent = error.message
    } finally {
      submit.disabled = false
    }
  })
  content.replaceChildren(form)
}

async function start() {
  const [backend, response] = await Promise.all([connectArchive(), fetch('projects.json?v=2026-22', { cache: 'no-cache' })])
  if (!backend || !response.ok) throw new Error('관리자 화면을 불러올 수 없습니다. 새로고침해 주세요.')
  const { teams: baseline } = await response.json()
  const login = async (token, notice = '') => {
    if (!/^[a-f0-9]{64}$/.test(token)) throw Object.assign(new Error('관리자 비밀번호를 확인해 주세요.'), { code: 'forbidden' })
    const selected = new URLSearchParams(location.search).get('year') ?? undefined
    const showArchive = (archive, options) => {
      if (!Number.isInteger(archive.year)) throw new Error('연도별 팀 현황을 불러오지 못했습니다.')
      const teams = yearTeams(archive, baseline)
      const remote = new Map(archive.teams.map(team => [team.id, team]))
      if (teams.some(team => !remote.has(team.id))) throw new Error('팀 현황을 모두 불러오지 못했습니다. 새로고침해 주세요.')
      const data = teams.map(team => {
        const { project, access, githubUrl, pptUrl, liveRevision } = remote.get(team.id)
        const activity = archive.activity?.counts?.[team.id]
        return { ...mergeProject(team, project), access, githubUrl, pptUrl, liveRevision, activity }
      })
      history.replaceState(history.state, '', adminHref(archive.year))
      document.querySelector('[data-year-projects]').href = archiveHref(archive.year, '#projects')
      dashboard(data, archive, backend, token, showArchive, async (nextToken, salt) => {
        await backend.rotateAdminPassword(token, nextToken, salt)
        keepEditToken(ADMIN_SESSION_KEY, nextToken)
        const message = '관리자 비밀번호를 변경했습니다.'
        try {
          await login(nextToken, message)
        } catch (error) {
          loginForm(loginWithPassword, `${message} ${error.message}`)
        }
      }, options)
    }
    let archive
    try {
      archive = await backend.readDashboard(token, selected)
    } catch (error) {
      if (error.code !== 'invalid' || selected === undefined) throw error
      archive = await backend.readDashboard(token)
      notice = '등록된 연도가 아니어서 최신 연도를 표시합니다.'
    }
    showArchive(archive, { notice })
    keepEditToken(ADMIN_SESSION_KEY, token)
  }
  const loginWithPassword = async credential => login(await prepareAdminToken(backend, credential))
  logout.addEventListener('click', () => {
    keepEditToken(ADMIN_SESSION_KEY, '')
    loginForm(loginWithPassword)
  })
  const token = readEditToken(ADMIN_SESSION_KEY)
  if (token) {
    try {
      await login(token)
    } catch (error) {
      if (error.code === 'forbidden') keepEditToken(ADMIN_SESSION_KEY, '')
      loginForm(loginWithPassword, error.message)
    }
  } else {
    loginForm(loginWithPassword)
  }
}

start().catch(error => {
  const status = el('p', 'request-status', error.message)
  status.setAttribute('role', 'status')
  content.replaceChildren(status)
})
