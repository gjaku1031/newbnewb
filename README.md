# newb

신입의 업무를 돕는 개인 앱입니다. 업무와 일정, 회사 위키, 대충 적은 메모, 카톡 단체방의 새 소식을 한곳에 모으고, 정리는 Claude가 맡습니다. 사회복지사 1급 공부 모듈이 함께 들어 있습니다.

## 화면

| 메뉴 | 내용 |
|---|---|
| **업무** (`/tasks`) | 맨 위에 노트, 칸반(상태 4 × 중요도 3), 아래에 캘린더. 업무 창 오른쪽은 업무 가이드. **보고**로 카톡 방에 보냄. **업무일지 작성**으로 하루 기록을 나와의 채팅에 보냄 |
| **알림** (`/alerts`) | 등록한 카톡 방에서 읽은 것. 수락해야 업무·일정·위키에 들어감. 명심할 말은 바로 노트로 |
| **위키** (`/wiki`) | 업무 매뉴얼. 고칠 곳에 주석을 달고 채팅에서 반영. 올린 문서는 위키로 정리 |
| **메모** (`/memos`) | 대충 적으면 업무·일정·위키로 나눠 정리 |
| **설정** (`/settings`) | 카톡 채팅방, 매일 읽는 시각, 로그인 기기 |
| **공부** (`/study`) | 문제 풀이, 노트, 회독 계획 |

업무와 공부 화면의 채팅은 서버에 켜 둔 Claude Code 세션과 이야기합니다. 업무는 이 폴더의 세션을 이어 가거나 새로 열고, 공부는 보고 있는 문제·노트와 책을 함께 봅니다. `/`로 명령을, 입력칸 아래에서 모델과 effort를 고릅니다.

### 화면 원칙

- 페이지 설명 같은 메타 문구는 넣지 않습니다.
- 사람 이름 대신 직책(팀장님, 선임님)만 보입니다.
- 라이트·다크 모드와 폰을 함께 봅니다.

## 구조

- 화면: Next.js 16 정적 내보내기(`out/`), React 19, Tailwind CSS 4
- 서버: Cloudflare Worker(`src/worker`) + D1(`migrations/`, Drizzle)
- Claude: API 대신 서버 한 대의 Claude Code. 실행기(`src/runner`)가 맡긴 일을 가져가 `claude -p`로 처리하고, 채팅 서버(`src/chatd`)가 대화마다 세션을 하나 켜 두고 잇습니다
- 카톡: Beeper Desktop API. Worker에서 Cloudflare Tunnel로 닿고, 공개 주소는 없습니다
- 로그인: Passkey. 초대 링크로 첫 기기를 등록합니다

자세한 것: [docs/CLOUDFLARE.md](docs/CLOUDFLARE.md)(구조, D1 규칙, 올리는 순서), [docs/JOBS.md](docs/JOBS.md)(Claude 작업, 채팅, 카톡), [docs/TASKS_PLAN.md](docs/TASKS_PLAN.md)(업무 데이터 기획), [docs/PLAN.md](docs/PLAN.md)(처음 기획. 지금과 다른 것이 많음)

## 시작하기

```bash
npm install
npm run cf:build                 # 화면을 out/ 으로
npm run cf:migrate
npm run cf:dev                   # http://localhost:8787
npm run dev                      # 화면만 고칠 때. API는 8787로 넘긴다
```

## 시험

```bash
npm run test:cf                  # 로컬 D1에서 도는 시험
npm run test:cf:e2e              # 브라우저 시험 (먼저 npm run cf:build)
```

카톡과 Claude는 가짜로 돕니다. 실제 방에는 보내지 않습니다.
