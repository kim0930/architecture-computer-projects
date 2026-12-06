export const BASE_YEAR = 2026

export function archiveHref(year, fragment = '') {
  return `./?year=${encodeURIComponent(year)}${fragment}`
}

export function teamHref({ id, year }) {
  return `team.html?${new URLSearchParams({ id, year, v: '2026-20' })}`
}

export function adminHref(year) {
  return `admin.html?${new URLSearchParams({ year, v: '2026-20' })}`
}

export function yearOptions(select, years, current) {
  select.replaceChildren(...years.map(year => {
    const option = document.createElement('option')
    option.value = year
    option.textContent = `${year}년도`
    option.selected = year === current
    return option
  }))
}

export function yearTeams(archive, baseline) {
  const teams = archive.year === BASE_YEAR ? baseline : archive.teams.map(({ id, section, number }) => ({
    title: '프로젝트 제목 등록 예정',
    description: '',
    members: [],
    projectUrl: '',
    imageUrl: '',
    githubSubmitted: false,
    id, section, number,
  }))
  return teams.map(team => ({ pptSubmitted: false, ...team, year: archive.year }))
}
