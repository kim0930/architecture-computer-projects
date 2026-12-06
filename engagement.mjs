import { LIMITS } from './project-rules.mjs?v=2026-22'
import { TEAM_CODE_FORMAT } from './archive-team-codes.mjs?v=2026-22'

const dateLabel = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeZone: 'Asia/Seoul' })

export function activityDate(el, date) {
  const timestamp = el('time', '', dateLabel.format(new Date(date)))
  timestamp.dateTime = date
  return timestamp
}

export function teamEngagement(el, team, activity, backend) {
  const section = el('section', 'team-engagement')
  section.setAttribute('aria-labelledby', 'team-engagement-title')
  const header = el('div', 'engagement-header')
  const heading = el('h2', '', '댓글')
  heading.id = 'team-engagement-title'
  const commentCount = el('span', 'engagement-count')
  const title = el('div', 'engagement-title')
  title.append(heading, commentCount)
  const actions = el('div', 'form-actions')
  const like = el('button', 'project-action secondary engagement-like')
  const comment = el('button', 'project-action engagement-comment', '댓글 작성')
  for (const button of [like, comment]) {
    button.type = 'button'
    button.disabled = !backend
    button.setAttribute('aria-controls', 'engagement-form')
    button.setAttribute('aria-expanded', 'false')
  }
  actions.append(like, comment)
  header.append(title, actions)

  const form = el('form', 'project-form engagement-form')
  form.id = 'engagement-form'
  form.hidden = true
  const messageLabel = el('label', 'project-field', '댓글 내용')
  const message = el('textarea')
  message.rows = 3
  message.maxLength = LIMITS.comment
  messageLabel.append(message)
  const codeLabel = el('label', 'project-field', '팀 편집 코드')
  const input = el('input')
  input.type = 'password'
  input.required = true
  input.maxLength = 48
  input.autocomplete = 'off'
  codeLabel.append(input)
  const submit = el('button', 'project-action engagement-comment')
  submit.type = 'submit'
  form.append(messageLabel, codeLabel, submit)
  const status = el('p', 'request-status', backend ? '' : '댓글과 좋아요 서비스에 연결할 수 없습니다.')
  status.setAttribute('role', 'status')
  const list = el('ol', 'engagement-list')
  const empty = el('p', 'form-help', '아직 댓글이 없습니다.')
  section.append(header, form, status, list, empty)

  function showActivity({ counts = {}, comments = [] } = {}) {
    const totals = counts[team.id] ?? { likes: 0, comments: 0 }
    commentCount.textContent = totals.comments
    like.textContent = `좋아요 ${totals.likes}`
    list.replaceChildren(...comments.map(({ text, date }) => {
      const item = el('li')
      item.append(el('p', '', text), activityDate(el, date))
      return item
    }))
    list.hidden = comments.length === 0
    empty.hidden = comments.length > 0
  }
  showActivity(activity)

  let mode = ''
  function showForm(next) {
    mode = mode === next ? '' : next
    form.hidden = !mode
    const writingComment = mode === 'comment'
    messageLabel.hidden = !writingComment
    message.disabled = !writingComment
    message.required = writingComment
    like.setAttribute('aria-expanded', String(mode === 'like'))
    comment.setAttribute('aria-expanded', String(writingComment))
    submit.textContent = writingComment ? '댓글 등록' : '좋아요 등록'
    input.value = ''
    status.textContent = ''
    if (mode) (writingComment ? message : input).focus()
  }
  like.addEventListener('click', () => showForm('like'))
  comment.addEventListener('click', () => showForm('comment'))
  form.addEventListener('submit', async event => {
    event.preventDefault()
    if (!mode || !backend || submit.disabled) return
    const token = input.value.trim().toLowerCase()
    if (!TEAM_CODE_FORMAT.test(token)) {
      status.textContent = '사용 중인 팀 편집 코드 48자를 입력해 주세요.'
      input.focus()
      return
    }

    const sending = mode
    const text = message.value.trim()
    if (sending === 'comment' && !text) {
      status.textContent = '댓글 내용을 입력해 주세요.'
      message.focus()
      return
    }

    submit.disabled = like.disabled = comment.disabled = true
    input.readOnly = message.readOnly = true
    status.textContent = '저장하는 중…'
    let stored = false
    try {
      const saved = await backend.recordActivity(team, token, sending, sending === 'comment' ? text : undefined)
      showActivity(saved.activity)
      if (sending === 'comment') message.value = ''
      showForm(sending)
      if (sending === 'comment') status.textContent = saved.already ? '이미 등록한 댓글입니다.' : '댓글을 등록했습니다.'
      else status.textContent = saved.already ? '이미 좋아요를 눌렀습니다.' : '좋아요를 등록했습니다.'
      stored = true
    } catch (error) {
      status.textContent = error.message
    } finally {
      submit.disabled = like.disabled = comment.disabled = false
      input.readOnly = message.readOnly = false
      if (stored) (sending === 'comment' ? comment : like).focus({ preventScroll: true })
    }
  })
  return section
}
