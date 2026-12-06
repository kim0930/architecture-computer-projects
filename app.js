import { projectControls } from './editor.mjs?v=2026-19';
import { coverSource, projectUrl } from './project-rules.mjs?v=2026-19';
import { mergeProject } from './project-data.mjs?v=2026-19';
import { connectArchive } from './archive-backend.mjs?v=2026-19';
import { adminHref, archiveHref, BASE_YEAR, teamHref, yearOptions, yearTeams } from './archive-years.mjs?v=2026-19';
import { teamEngagement } from './engagement.mjs?v=2026-19';

async function renderArchive() {
  'use strict';
  const response = await fetch('./projects.json?v=2026-19', { cache: 'no-cache' });
  if (!response.ok) throw new Error('Could not load projects.json');
  const { course, teams: baseline } = await response.json();
  const classNames = { front: '앞반', back: '뒷반' };
  const $ = (sel) => document.querySelector(sel);
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  const formatNumber = (team) => String(team.number ?? '').padStart(2, '0');
  const teamTitle = (team) => team.title?.trim() || '프로젝트명 입력 예정';
  // Illustrative, original vector drawings. They do not represent actual student submissions.
  const drawings = [
    `<g stroke-linejoin="round"><path d="M68 103 142 60 226 108 152 151Z" fill="#d6d6d6"/><path d="M68 103V117L152 165 226 122V108M152 151V165"/><path d="M97 87V48L142 22 187 48V96L142 122Z" fill="#f7f7f7"/><path d="M97 48 142 74 187 48M142 74V122M97 68 142 94 187 68M119 61V100M164 61V109"/><path d="M142 74 164 61V109L142 122Z" fill="#b8b8b8"/></g>`,
    `<g stroke-linejoin="round"><path d="M78 135 150 94 230 140 158 181Z" fill="#d0d0d0"/><path d="M78 135V146L158 192 230 151V140M158 181V192" transform="translate(0 -12)"/><path d="M93 114V65L139 38 185 65V114L139 141Z" fill="#f7f7f7"/><path d="M93 65 139 92 185 65M139 92V141"/><path d="M139 38V13L185 39 185 65Z" fill="#b8b8b8"/><path d="M185 65 213 49V99L185 114M139 13 167 -3 213 24V49L185 65M167 -3V48"/><path d="M93 89 139 116 185 89M162 79V127"/></g>`,
    `<g transform="translate(46 25)"><path d="M0 115H224M0 115V0M0 87H224M0 58H224M0 29H224" stroke-dasharray="3 4" opacity=".6"/><path d="M18 115V79H47V115M65 115V53H94V115M112 115V68H141V115M159 115V19H188V115" fill="#d8d8d8"/><path d="M159 115V19H188V115" fill="#b8b8b8"/><path d="M18 60 77 39 126 49 174 3 211 11" stroke-width="2"/><circle cx="77" cy="39" r="3" fill="#f7f7f7"/><circle cx="174" cy="3" r="3" fill="#b8b8b8"/></g>`,
    `<g transform="translate(57 15)"><path d="M0 0H192V135H0Z M12 12H180V123H12Z M12 63H180 M78 12V63 M123 63V123" fill="none"/><path d="M12 12H78V63H12Z" fill="#b8b8b8"/><path d="M32 12V63M12 37H78M78 37H180M152 63V123M12 93H123" stroke-dasharray="3 4"/><path d="M78 43A20 20 0 0 1 98 63M123 83A20 20 0 0 0 143 63"/><path d="M45 37 99 37 99 89 150 89" stroke-width="2" stroke-dasharray="5 5"/><circle cx="45" cy="37" r="4" fill="#f7f7f7"/><circle cx="150" cy="89" r="4" fill="#b8b8b8"/></g>`,
    `<g transform="translate(150 80)"><path d="M-90 0 0 -52 90 0 0 52Z M-90 0V14L0 66 90 14V0M0 52V66" fill="#d8d8d8"/><path d="M-60 -17 0 -52 60 -17 0 18Z" fill="#b8b8b8"/><path d="M-60 -17V-48L0 -83 60 -48V-17M-60 -48 0 -13 60 -48M0 -13V18" fill="none"/><path d="M-30 -65 30 -30M-30 -30 30 -65M-45 -9 15 26M-15 -26 45 9" stroke-dasharray="3 4"/></g>`,
    `<g transform="translate(150 80)"><circle r="63" stroke-dasharray="3 5"/><ellipse rx="84" ry="34" transform="rotate(-32)"/><ellipse rx="84" ry="34" transform="rotate(32)"/><path d="M-101 0H101M0 -72V72" stroke-dasharray="3 4"/><path d="M-33 20V-25L0 -44 33 -25V20L0 39Z" fill="#f7f7f7"/><path d="M-33 -25 0 -6 33 -25M0 -6V39"/><path d="M0 -6 33 -25V20L0 39Z" fill="#b8b8b8"/><circle cx="71" cy="-46" r="6" fill="#b8b8b8"/></g>`,
    `<g transform="translate(55 24)"><path d="M0 0H190V117H0Z" fill="#f7f7f7"/><path d="M0 15H190M54 15V117M54 87H190"/><circle cx="8" cy="7" r="2" fill="currentColor"/><circle cx="16" cy="7" r="2" fill="currentColor"/><path d="M12 31H42M12 42H36M12 53H42M12 76H42M12 87H32"/><path d="M88 59 121 40 153 59 121 78Z" fill="#b8b8b8"/><path d="M88 59V43L121 24 153 43V59M88 43 121 62 153 43M121 62V78"/><path d="M68 102H111M153 98H179V108H153Z" fill="#b8b8b8"/></g>`,
    `<g transform="translate(64 20)"><path d="M0 42 86 -7 172 42 86 92Z" fill="#d8d8d8"/><path d="M0 42V55L86 105 172 55V42M86 92V105"/><path d="M0 65V78L86 128 172 78V65M0 65 12 58M172 65 160 58M86 115V128"/><path d="M0 88V101L86 151 172 101V88M0 88 12 81M172 88 160 81M86 138V151"/><path d="M29 25 86 -7 143 25 86 58Z" fill="#b8b8b8"/><path d="M29 25V42L86 75 143 42V25M86 58V75"/></g>`
  ];
  let svgCount = 0;
  function drawing(team) {
    const n = Number.isInteger(team.graphic) ? team.graphic : Number(team.number) - 1;
    const i = ((Number.isFinite(n) ? n : 0) % drawings.length + drawings.length) % drawings.length;
    const gridId = `grid-${++svgCount}`;
    const box = el('div','card-graphic');
    box.setAttribute('aria-hidden','true');
    box.innerHTML = `<svg viewBox="0 0 300 166" xmlns="http://www.w3.org/2000/svg" fill="none"><defs><pattern id="${gridId}" width="15" height="15" patternUnits="userSpaceOnUse"><path d="M15 0H0V15" fill="none" stroke="currentColor" stroke-width=".5" opacity=".19"/></pattern></defs><rect width="300" height="166" fill="url(#${gridId})"/><g stroke="currentColor" stroke-width="1.35" transform="translate(27 12) scale(.82)">${drawings[i]}</g><path d="M8 8H18M8 8V18M292 8H282M292 8V18M8 158H18M8 158V148M292 158H282M292 158V148" stroke="currentColor" opacity=".45"/></svg>`;
    return box;
  }
  function graphic(team, decorative = true) {
    const url = coverSource(team);
    if (!url) return drawing(team);
    const box = el('div', 'card-graphic');
    const image = el('img');
    image.alt = decorative ? '' : `${teamTitle(team)} 대표 이미지`;
    image.loading = decorative ? 'lazy' : 'eager';
    image.referrerPolicy = 'no-referrer';
    image.addEventListener('error', () => box.replaceWith(drawing(team)), { once: true });
    image.src = url;
    box.append(image);
    return box;
  }
  function submissionStatus(team, resultUrl = projectUrl(team.projectUrl), clickable = false) {
    const row = el('div', 'submission-status');
    const statuses = [
      ['GitHub 주소', team.githubSubmitted, team.githubUrl],
      ['PPT 링크', team.pptSubmitted, team.pptUrl],
      ['웹주소 링크', Boolean(resultUrl), resultUrl],
    ];
    for (const [label, submitted, destination] of statuses) {
      const url = clickable ? projectUrl(destination) : '';
      const badge = el(url ? 'a' : 'span', submitted || url ? 'submission-badge submitted' : 'submission-badge', label);
      if (url) {
        badge.href = url;
        badge.target = '_blank';
        badge.rel = 'noopener noreferrer';
        badge.setAttribute('aria-label', `${label} 열기 (새 탭)`);
      } else {
        badge.setAttribute('role', 'img');
        badge.setAttribute('aria-label', `${label} ${submitted ? '제출' : '미제출'}`);
      }
      row.append(badge);
    }
    return row;
  }
  document.querySelectorAll('[data-course]').forEach(node => {
    const value = course[node.dataset.course];
    if (typeof value === 'string' && value) node.textContent = value;
  });
  function renderHome(projects, counts = {}) {
    $('#team-count').textContent = String(projects.length).padStart(2,'0');
    $('#sample-note').hidden = !projects.some(team => team.sample);
    for (const [sectionId, label] of Object.entries(classNames)) {
      const section = $(`#${sectionId}-projects`);
      const grid = section.querySelector('.project-grid');
      const classTeams = projects.filter(team => team.section === sectionId);
      section.querySelector('.class-count').textContent = `${classTeams.length}팀`;
      grid.replaceChildren();
      if (!classTeams.length) grid.append(el('p','empty-state','아직 등록된 팀 프로젝트가 없습니다.'));
      for (const team of classTeams) grid.append(projectCard(team, label, counts[team.id]));
    }
  }
  function projectCard(team, label, { likes = 0, comments = 0 } = {}) {
    const card = el('a', 'project-card');
    card.href = teamHref(team);
    card.setAttribute('aria-label', `${label} ${team.number}팀 ${teamTitle(team)} 소개 보기`);
    const top = el('div', 'card-top');
    top.append(el('span', 'team-label', `${formatNumber(team)}팀`));
    if (team.sample) top.append(el('span', 'card-sample', '예시'));
    const body = el('div', 'card-body');
    const heading = el('h4', '', teamTitle(team));
    const bottom = el('div', 'card-bottom');
    const status = submissionStatus(team);
    status.id = `submission-${team.id}`;
    const engagement = el('div', 'card-engagement');
    engagement.id = `engagement-${team.id}`;
    engagement.append(el('span', '', `댓글 ${comments}`), el('span', '', `좋아요 ${likes}`));
    card.setAttribute('aria-describedby', `${status.id} ${engagement.id}`);
    const arrow = el('span', 'card-arrow', '→');
    arrow.setAttribute('aria-hidden', 'true');
    bottom.append(status, arrow);
    body.append(heading, bottom, engagement);
    card.append(top, graphic(team), body);
    return card;
  }
  function teamDescription(team, editButton) {
    document.title = `${team.year}년도 ${classNames[team.section]} ${team.number}팀 · ${teamTitle(team)} | ${course.course}`;
    const hero = el('section','team-hero');
    const copy = el('div');
    const titleRow = el('div', 'team-title-row');
    const teamHeading = el('h1');
    teamHeading.append(el('span', 'team-class-label', classNames[team.section]), ` ${team.number}팀`);
    if (team.sample) teamHeading.append(' ', el('span', 'team-class-label', '· 예시'));
    titleRow.append(teamHeading, editButton);
    copy.append(
      titleRow,
      el('h2', 'team-project-title', teamTitle(team)),
      el('p', 'team-context', `${team.year}년도 · ${course.course} · ${course.grade}`),
    );
    hero.append(copy,graphic(team, false));
    const detail = el('div','team-detail');
    const info = el('div');
    const description = el('section','detail-section');
    description.append(el('p','eyebrow muted','01 / ABOUT THE PROJECT'),el('h2','','프로젝트 소개'),el('p','',team.description?.trim() || '프로젝트 소개가 등록될 예정입니다.'));
    const members = el('section','detail-section');
    members.append(el('p','eyebrow muted','02 / TEAM MEMBERS'),el('h2','','팀 구성원'));
    const names = Array.isArray(team.members) ? team.members.filter(n => typeof n === 'string' && n.trim()) : [];
    if (names.length) {
      const list = el('ul','member-list');
      for (const name of names) list.append(el('li','',name));
      members.append(list);
    } else members.append(el('p','','팀원 정보가 등록될 예정입니다.'));
    const juniors = el('section', 'detail-section junior-message');
    juniors.append(el('h2', '', '후배들에게 한마디'), el('p', '', team.messageToJuniors?.trim() || '아직 등록된 한마디가 없습니다.'));
    info.append(description, members, juniors);
    const panel = el('section','result-panel');
    const url = projectUrl(team.projectUrl);
    panel.append(el('p','eyebrow','03 / PROJECT OUTPUT'),el('h2','','프로젝트 결과물'),el('p','',url ? '팀에서 완성한 프로젝트 결과물을 확인하세요.' : '결과물 링크가 등록되면 이곳에서 확인할 수 있습니다.'));
    if (url) {
      const link = el('a','result-button');link.href=url;link.target='_blank';link.rel='noopener noreferrer';link.append(el('span','','프로젝트 결과물 보기'),el('span','arrow','↗'));link.lastChild.setAttribute('aria-hidden','true');link.setAttribute('aria-label','프로젝트 결과물 보기 (새 탭)');panel.append(link,el('small','result-note','외부 웹사이트가 새 탭에서 열립니다.'));
    } else {
      const disabled = el('span','result-button disabled','결과물 링크 등록 예정');disabled.setAttribute('aria-disabled','true');panel.append(disabled);
    }
    panel.append(submissionStatus(team, url, true));
    detail.append(info,panel);
    return [hero, detail];
  }
  function renderTeam(team, classmates, backend, activity) {
    const content = $('#team-content');
    if (!team) {
      const empty = el('section', 'empty-state');
      const link = el('a', '', '전체 팀 목록으로 이동');
      link.href = './#projects';
      empty.append(el('h1', '', '팀을 찾을 수 없습니다.'), el('p', '', '주소를 확인하거나 팀 목록에서 다시 선택해 주세요.'), link);
      content.replaceChildren(empty);
      return;
    }

    const heroView = el('div');
    const detailView = el('div');
    const editing = el('div', 'team-edit-panel');
    editing.id = 'team-edit-panel';
    editing.hidden = true;
    editing.append(el('p', 'form-help', '편집 기능을 불러오는 중입니다.'));
    const edit = el('button', 'project-action secondary team-edit-button', '편집');
    edit.type = 'button';
    edit.setAttribute('aria-controls', editing.id);
    const toggleEdit = () => {
      edit.setAttribute('aria-expanded', String(!editing.hidden));
      edit.textContent = editing.hidden ? '편집' : '편집 접기';
    };
    edit.addEventListener('click', () => {
      editing.hidden = !editing.hidden;
      toggleEdit();
      if (!editing.hidden) editing.querySelector('input[type="password"]')?.focus({ preventScroll: true });
    });
    toggleEdit();
    const showData = project => {
      const [hero, detail] = teamDescription(project, edit);
      heroView.replaceChildren(hero);
      detailView.replaceChildren(detail);
    };
    showData(team);
    content.replaceChildren(heroView, editing, detailView, teamEngagement(el, team, activity, backend));
    const nav = el('nav','team-navigation');nav.setAttribute('aria-label','이전 및 다음 팀');
    const position = classmates.indexOf(team);
    if (position > 0) {
      const previous = classmates[position - 1];
      const link = el('a', '', `← TEAM ${formatNumber(previous)} · 이전 팀`);
      link.href = teamHref(previous);
      nav.append(link);
    }
    if (position < classmates.length - 1) {
      const next = classmates[position + 1];
      const link = el('a', '', `다음 팀 · TEAM ${formatNumber(next)} →`);
      link.href = teamHref(next);
      nav.append(link);
    }
    if (nav.childElementCount) content.append(nav);
    editing.replaceChildren(projectControls(el, team, backend, showData));
  }

  const home = document.body.dataset.page === 'home';
  const params = new URLSearchParams(location.search);
  const selected = params.get('year') ?? (home ? undefined : BASE_YEAR);
  const id = home ? undefined : params.get('id');
  if (!home && !id) {
    renderTeam(null, [], null);
    return;
  }

  let backend = await connectArchive();
  let archive;
  let fallback = false;
  try {
    if (!backend) throw new Error('저장 서비스에 연결할 수 없습니다.');
    archive = await backend.readArchive(selected, id);
    if (!Number.isInteger(archive.year)) throw new Error('연도별 목록을 불러올 수 없습니다.');
  } catch (error) {
    if (error.code === 'invalid' || (selected !== undefined && String(selected) !== String(BASE_YEAR))) throw error;
    backend = null;
    fallback = true;
    archive = { year: BASE_YEAR, years: [BASE_YEAR], projects: {} };
  }

  const { year, years, projects, activity } = archive;
  const teams = yearTeams(archive, baseline).map(team => mergeProject(team, projects[team.id]));
  for (const link of document.querySelectorAll('[data-year-projects]')) link.href = archiveHref(year, '#projects');
  for (const link of document.querySelectorAll('[data-year-admin]')) link.href = adminHref(year);

  if (home) {
    document.title = `${year}년도 ${course.course} | 팀 프로젝트`;
    $('.course-year strong').textContent = year;
    $('.hero').dataset.theme = year === BASE_YEAR ? 'fire-horse' : 'standard';
    const yearSelect = $('#archive-year');
    yearOptions(yearSelect, years, year);
    yearSelect.disabled = false;
    yearSelect.addEventListener('change', () => {
      location.href = archiveHref(yearSelect.value, '#projects');
    });
    $('#archive-status').textContent = fallback ? '저장된 최신 프로젝트 정보를 불러오지 못했습니다.' : '';
    renderHome(teams, activity?.counts);
  } else {
    const team = teams.find(item => item.id === id);
    const classmates = team ? teams.filter(item => item.section === team.section) : [];
    renderTeam(team, classmates, backend, activity);
  }
}

renderArchive().catch(error => {
  console.error(error);
  const status = document.querySelector('#archive-status, #team-content');
  status.textContent = error.code === 'invalid' ? error.message : '프로젝트를 불러오지 못했습니다. 페이지를 새로고침해 주세요.';
});
