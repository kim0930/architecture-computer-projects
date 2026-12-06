# 건축컴퓨터프로그램 | Team Projects

서울과학기술대학교 건축학부 건축공학전공 1학년 수업 팀 프로젝트 모음 웹사이트입니다.

메인 페이지(`index.html`)의 팀 카드를 선택하면 `team.html?id=team-01`과 같은 팀 소개 페이지로 이동합니다. 결과물은 팀 소개 페이지에서 별도 링크로 열립니다. 외부 라이브러리, 서버, 빌드 과정 없이 동작합니다.

## 1. 팀 정보 및 결과물 수정

`teams.js` 파일 하나만 수정하면 됩니다. 처음 제공된 8개 팀과 프로젝트명은 **예시**입니다. 실제 팀 수에 맞춰 항목을 추가·삭제하고 프로젝트명과 팀 소개를 변경하세요. 실데이터를 모두 입력했다면 `COURSE.sampleData`를 `false`로 변경하세요. `COURSE.term`에는 학기를 선택적으로 입력할 수 있습니다.

```js
{
  id: "team-01",                // 고유 ID, 다른 팀과 중복 금지
  number: 1,                    // 팀 숫자
  title: "실제 프로젝트명",      // 메인 카드 및 팀 소개 제목
  description: "프로젝트 소개 내용",
  members: ["팀원 A", "팀원 B"], // 선택 사항: 공개 동의를 받은 이름만
  projectUrl: "https://example.com/project/", // 실제 결과물 URL로 교체
  graphic: 0                    // 0~7: 장식용 건축 도형 스타일
}
```

- 결과물 주소가 아직 없다면 `projectUrl: ""`로 유지합니다. 이때 결과물 버튼은 등록 예정 상태입니다.
- `projectUrl`에는 `https://` 또는 `http://`로 시작하는 전체 주소를 입력합니다. 등록 후 결과물 버튼은 새 탭에서 열립니다.
- 프로젝트명과 소개는 텍스트로 처리됩니다. 줄바꿈은 `\n`을 사용하세요.
- 팀 소개나 팀원 정보가 비어 있으면 등록 예정으로 표시됩니다.
- 장식용 도형은 실제 학생 프로젝트를 묘사하는 이미지가 아닙니다.
- 팀원 이름 등 개인정보를 GitHub Pages에 게시하기 전 공개에 대한 동의를 확인하세요. GitHub Pages 사이트는 공개될 수 있습니다.

## 2. 미리보기

압축을 푼 뒤 `index.html`을 브라우저에서 직접 열어 확인할 수 있습니다. 또는 이 폴더에서 다음 명령을 실행한 뒤 `http://localhost:8000`에 접속합니다.

```bash
python -m http.server 8000
```

## 3. GitHub Pages 배포

### 웹 브라우저로 배포하기 (Git 설치 불필요)

1. GitHub에 로그인하고 `architecture-computer-projects`라는 새 저장소를 생성합니다. 무료 계정이라면 Public 저장소를 사용하는 방법이 일반적입니다. 학교·개인정보 공개 여부를 먼저 확인하세요.
2. 압축을 풀고 폴더 **안에 있는** `index.html`, `team.html`, `styles.css`, `teams.js`, `app.js`, `README.md` 및 `.nojekyll`을 저장소 루트에 업로드하고 Commit changes를 누릅니다. `.nojekyll`은 숨김 파일이므로 필요한 경우 별도로 만들 수 있습니다.
3. 해당 저장소의 Settings → Pages에서 Source를 `Deploy from a branch`로 선택합니다.
4. Branch를 `main`, Folder를 `/(root)`로 선택한 뒤 Save합니다. 실제 기본 브랜치가 다르다면 그 브랜치를 선택합니다.
5. Pages 설정에서 실제 게시 주소 및 배포 성공 여부를 확인합니다.

예상 주소: `https://<GitHub 사용자명>.github.io/architecture-computer-projects/` (실제 사용자명과 저장소명에 따라 달라집니다.)

### Git으로 push하기

GitHub에서 같은 이름의 빈 저장소를 먼저 생성합니다. 이 폴더에서 다음 명령을 실행합니다. `<YOUR_USERNAME>`은 자신의 GitHub 사용자명으로 바꾸세요.

```bash
git init -b main
git add .
git commit -m "Create architecture computing team project archive"
git remote add origin https://github.com/<YOUR_USERNAME>/architecture-computer-projects.git
git push -u origin main
```

GitHub에 인증한 뒤 위의 Pages 설정 3~5단계를 진행합니다. Git 사용자가 설정되지 않았다면 본인의 Git 사용자 이름과 이메일을 먼저 설정해야 합니다.

## 4. 배포 이후 수정

저장소의 `teams.js` → 연필 모양 Edit this file → 프로젝트명, 소개 또는 `projectUrl` 변경 → Commit changes. Pages가 재배포되면 홈페이지에 반영됩니다. HTML 또는 CSS 수정은 필요하지 않습니다.

공식 참고: https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site
