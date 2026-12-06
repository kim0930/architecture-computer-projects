import { editorLogins, LIMITS, projectUrl, REQUEST_PREFIX, validLogin } from './project-rules.mjs'

function field(el, form, label, name, value = '', { multiline = false, type = 'text', maxLength, required = false } = {}) {
  const wrapper = el('label', 'project-field')
  const input = el(multiline ? 'textarea' : 'input')
  if (multiline) input.rows = name === 'description' ? 6 : 3
  else input.type = type
  input.name = name
  input.value = value
  input.required = required
  if (maxLength) input.maxLength = maxLength
  wrapper.append(el('span', '', label), input)
  form.append(wrapper)
  return input
}

function requestForm(el, team, course, action, description) {
  const form = el('form', 'project-form')
  const status = el('p', 'request-status')
  status.setAttribute('role', 'status')
  const prepared = el('div', 'prepared-request')
  prepared.hidden = true
  form.addEventListener('input', () => {
    prepared.hidden = true
    status.textContent = ''
  })
  form.append(el('p', 'form-help', description))

  function submit(readValues) {
    form.append(status, prepared)
    form.addEventListener('submit', event => {
      event.preventDefault()
      prepared.hidden = true
      const values = readValues(event.submitter)
      if (typeof values === 'string') {
        status.textContent = values
        return
      }

      const payload = { action, id: team.id, revision: team.revision, ...values }
      const body = ['```json', JSON.stringify(payload, null, 2), '```', ''].join('\n')
      const url = new URL(`https://github.com/${course.repository}/issues/new`)
      url.searchParams.set('title', `${REQUEST_PREFIX}${team.id} ${action === 'edit' ? '프로젝트 수정' : '편집 권한 변경'}`)
      url.searchParams.set('body', body)
      const needsCopy = url.href.length > 6500
      if (needsCopy) url.searchParams.delete('body')

      const link = el('a', 'project-action', 'GitHub에서 제출하기 ↗')
      link.href = url.href
      link.target = '_blank'
      link.rel = 'noopener noreferrer'
      prepared.replaceChildren()
      if (needsCopy) {
        const copyArea = el('textarea')
        copyArea.readOnly = true
        copyArea.rows = 4
        copyArea.value = body
        copyArea.setAttribute('aria-label', 'GitHub에 붙여넣을 요청 내용')
        const copy = el('button', 'project-action secondary', '요청 내용 복사')
        copy.type = 'button'
        copy.addEventListener('click', async () => {
          try {
            await navigator.clipboard.writeText(body)
            status.textContent = '복사했습니다. GitHub 이슈 본문에 붙여넣어 주세요.'
          } catch {
            copyArea.select()
            status.textContent = '선택된 내용을 복사해 GitHub 이슈 본문에 붙여넣어 주세요.'
          }
        })
        prepared.append(el('p', 'form-help', '요청 내용을 복사해 GitHub 이슈 본문에 붙여넣어 주세요.'), copyArea, copy)
      }
      const nextStep = action === 'edit'
        ? '이미지 파일을 올리려면 GitHub 이슈 본문 맨 아래에 이미지 한 장을 첨부한 뒤 제출하세요.'
        : '저장소 소유자의 GitHub 계정으로 이슈를 제출하세요.'
      prepared.append(el('p', 'form-help', nextStep), link)
      prepared.hidden = false
      status.textContent = '요청이 준비되었습니다. GitHub에서 제출하면 승인 여부가 이슈에 표시됩니다.'
      link.focus()
    })
  }
  return { form, submit }
}

export function projectControls(el, team, course) {
  const section = el('section', 'project-controls')
  section.id = 'project-editing'
  section.setAttribute('aria-labelledby', 'project-editing-title')
  const heading = el('h2', '', '프로젝트 편집')
  heading.id = 'project-editing-title'
  const isOpen = team.editors.length > 0
  const state = el('p', `edit-state${isOpen ? ' is-open' : ''}`, isOpen ? '편집 열림' : '편집 닫힘')
  section.append(heading, state)

  if (isOpen) {
    const details = el('details', 'project-form-panel')
    details.append(el('summary', '', '프로젝트 정보 수정'))
    const { form, submit } = requestForm(el, team, course, 'edit',
      '지정된 GitHub 계정으로 제출해 주세요. 제출하는 내용과 이미지는 공개됩니다.')
    const title = field(el, form, '프로젝트 제목', 'title', team.title, { required: true, maxLength: LIMITS.title })
    const introduction = field(el, form, '프로젝트 소개', 'description', team.description, { multiline: true, maxLength: LIMITS.description })
    const members = field(el, form, '팀 구성원 (한 줄에 한 명)', 'members', team.members.join('\n'), { multiline: true, maxLength: LIMITS.members * (LIMITS.member + 1) })
    const output = field(el, form, '프로젝트 결과물 링크', 'projectUrl', team.projectUrl, { type: 'url', maxLength: LIMITS.url })
    const image = field(el, form, '대표 이미지 링크 (HTTPS)', 'imageUrl', team.imageUrl, { type: 'url', maxLength: LIMITS.url })
    form.append(el('p', 'form-help', '대표 이미지를 기본 그림으로 되돌리려면 주소를 지우세요. 이미지 파일은 GitHub 제출 화면에서 첨부할 수 있습니다.'))
    form.append(el('button', 'project-action', '변경 요청 준비'))
    submit(() => {
      const names = members.value.split(/\r?\n/).map(name => name.trim()).filter(Boolean)
      if (!title.value.trim()) return '프로젝트 제목을 입력해 주세요.'
      if (names.length > LIMITS.members || names.some(name => name.length > LIMITS.member)) return '팀 구성원은 이름당 70자, 최대 20명까지 입력할 수 있습니다.'
      if (output.value && !projectUrl(output.value)) return '프로젝트 결과물 링크에 HTTP 또는 HTTPS 주소를 입력해 주세요.'
      if (image.value && !projectUrl(image.value, true)) return '대표 이미지 링크에 HTTPS 주소를 입력해 주세요.'
      return {
        title: title.value.trim(),
        description: introduction.value.trim(),
        members: names,
        projectUrl: output.value.trim(),
        imageUrl: image.value.trim(),
      }
    })
    details.append(form)
    section.append(details)
  }

  const admin = el('details', 'project-form-panel')
  admin.append(el('summary', '', '관리자 권한 설정'))
  const { form, submit } = requestForm(el, team, course, 'access',
    `저장소 소유자 @${course.repository.split('/')[0]} 계정에서 운영합니다. 이 프로젝트를 수정할 GitHub 사용자명을 입력하세요.`)
  const accounts = field(el, form, '편집할 GitHub 사용자명 (쉼표로 구분)', 'editors',
    team.editors.map(editor => editor.login).join(', '), { maxLength: 500 })
  accounts.placeholder = 'github-id-1, github-id-2'
  const buttons = el('div', 'form-actions')
  buttons.append(el('button', 'project-action', isOpen ? '권한 변경 요청 준비' : '편집 권한 열기 요청 준비'))
  if (isOpen) {
    const lock = el('button', 'project-action secondary', '편집 닫기 요청 준비')
    lock.value = 'lock'
    buttons.append(lock)
  }
  form.append(buttons)
  submit(submitter => {
    if (submitter?.value === 'lock') return { editors: '' }
    const logins = editorLogins(accounts.value.replace(/(^|[\s,])@/g, '$1'))
    if (!logins.length || logins.length > 10 || logins.some(login => !validLogin(login))) {
      return '유효한 GitHub 사용자명을 1~10개 입력해 주세요.'
    }
    return { editors: logins.join(', ') }
  })
  admin.append(form)
  section.append(admin)
  return section
}
