# Cloudflare 무료 플랜 구조

서버 없이 Cloudflare 무료 플랜만으로 newb를 돌리기 위한 구조와, 남은 기능을 옮기는 계획. (2026-12-12 기준: 1단계와 2단계의 A·B·E, 로그인 권한 나누기, 공부 모듈 끝. C·D·F 남음)

## 구조

```
브라우저 ── 정적 화면 (next build → out/, Cloudflare 정적 자산. Worker를 부르지 않음)
   │
   └── /api/* ── Worker (src/worker) ── D1 (migrations/)
```

- 화면은 빌드할 때 **뼈대만** 만들어진다. 로그인 확인과 데이터는 브라우저가 `/api/workspace`로 받는다. 로그인 전이면 401이라 로그인 화면이 뜬다.
- 문서·질문 상세는 빌드할 때 주소를 모르므로 껍데기 하나(`/wiki/_`, `/questions/_`)를 Worker가 대신 준다 (`src/worker/pages.ts`).
- 저장·삭제는 `POST /api/rpc/<이름>`(인자 배열). 예전 서버 액션과 이름·인자가 같다. 아직 옮기지 않은 이름은 501을 돌려주고 화면은 저장 실패로 되돌린다.
- 서버가 처리 중인 일이 있으면 화면은 1.5초마다 `GET /api/work`(처리 중인 id 목록)만 묻고, 목록이 달라졌을 때만 작업공간을 다시 받는다.
- 화면 주석 도구(Agentation)는 `next dev`에서만 뜬다. 배포용 빌드에는 코드도 들어가지 않는다.
- 바꾸는 요청은 `Origin`이 `APP_ORIGIN`과 같아야 한다 (예전에는 서버 액션이 해 주던 확인).

| 명령 | 하는 일 |
|---|---|
| `npm run cf:build` | 정적 화면 만들기 (`out/`) |
| `npm run cf:migrate` | 로컬 D1에 표 만들기 |
| `npm run cf:dev` | 로컬 workerd로 전체 띄우기 — http://localhost:8787 |
| `npm run cf:invite -- --role owner` | 첫 Passkey용 초대 링크 (로컬 D1) |
| `npm run cf:generate` | `src/worker/db/schema.ts`를 고친 뒤 마이그레이션 SQL 만들기 |
| `npm run test:cf` / `test:cf:e2e` | D1·HTTP 시험 / 브라우저 시험 (둘 다 먼저 `cf:build`, Docker 필요 없음) |
| `npm run measure:cf` | 요청별 CPU 재기 (Linux) |
| `npm run measure:cf:login` | 새로 뜬 직후와 평소의 로그인 CPU 재기 (Linux) |

`src/server`와 `src/app`의 `route.ts`·`ServerConsent.tsx`는 2단계에서 옮길 원본이다. 빌드에는 들어가지 않는다. 예전 `npm run test:e2e`는 서버가 화면을 그리던 때의 것이라 이제 맞지 않는다 (F에서 옮김).

화면을 고치며 볼 때(HMR)는 둘을 함께 띄우고 http://localhost:3000 을 연다.

```bash
APP_ORIGIN=http://localhost:3000 npm run cf:dev   # 데이터
npm run dev                                       # 화면
APP_ORIGIN=http://localhost:3000 npm run cf:invite -- --role owner
```

## D1에서 지킬 것

- **대화형 트랜잭션과 행 잠금이 없다.** `db.transaction()`을 쓰지 않는다. `batch([...])`만 통째로 성공하거나 되돌아간다.
- "한 번만"은 조건을 쓰기 문장에 넣어 지킨다.
  - 꺼내면서 지우기: `delete … returning` — 받은 쪽만 이어서 한다 (도전값, OAuth 코드)
  - 차지 표 남기기: `update … set claim = 내 표 where 아직 안 씀` + `insert … select … where exists(내 표)` (초대 링크)
  - 읽고 계산해서 여러 줄 쓰기: batch 맨 앞에 `guard(db, 조건)` — 거짓이면 전체가 되돌아간다. 다시 읽고 되풀이할 일이면 `retryOnGuard`로 감싼다 (`records.ts` applyReschedule)
  - 되도록 읽지 말고 한 문장으로: `json_set`으로 그 칸만 (`answerMissing`), 번호는 `insert … select max + 1` (`submitRevision`)
- 문장 하나에 넣는 값은 100개까지. 목록은 JSON 하나로 넘겨 `json_each`로 풀고, `inArray(긴 목록)`은 쓰지 않는다.
- batch 안의 직접 쓴 SQL은 `db.run(sql…)`이 아니라 `statement(db, sql…)`. drizzle 0.45의 `db.run`은 값이 있으면 batch에서 실패한다.
- 요청 하나에 조회는 50번까지 (무료 플랜). batch는 문장이 몇 개든 한 번으로 센다.
- 값 하나(줄 하나)는 2MB까지. 글자 수·날짜 형식은 DB가 막지 않으니 `validation.ts`가 막는다.

## 공부 모듈이 붙는 자리

공부 모듈은 같은 Worker와 같은 D1에서, 권한만 나눠 돈다.

| 무엇 | 어디 |
|---|---|
| API | `src/worker/study/index.ts`의 `studyApi(c, path, user)`. `/api/study/…`가 방법에 상관없이 모두 여기로 온다. `path`는 `study/` 뒤의 글자(`?` 뒤는 빠짐) |
| 화면 | `src/app/study/page.tsx` → `src/modules/study/StudyApp.tsx`. newb 작업공간·빠른 메모 없이 그려지고, 옆 메뉴는 일 화면과 같은 부품(`shell/SideMenu.tsx`)에 공부의 갈 곳을 넣는다 |
| 화면에서 부르기 | `src/lib/api.ts`의 `get("study/…")`, `post("study/…", 값)` |
| 표 | 이름은 `study_`로 시작. 스키마 파일을 나누면 `drizzle.d1.config.ts`의 `schema`를 배열로 바꿔 함께 적는다 |

**권한**

- `studyApi`가 불릴 때는 로그인, 권한, 바꾸는 요청의 출처 확인이 끝나 있다. `user.role`이 `"study"`(공부만) 또는 `"owner"`(주인)다. 누구 기록인지는 **화면이 보낸 값이 아니라 `user.role`로** 정한다.
- `study`가 쓸 수 있는 것은 `/api/study/*`, `auth/me`, 로그인·로그아웃뿐이다. 나머지는 없는 주소까지 403. `owner`는 모두 쓴다.
- 로그인해야 쓰는 주소는 `src/worker/routes.ts`의 표 하나에 있고, `roles`를 안 적으면 owner만이다. 공부 모듈은 이 표를 고칠 일이 없다.
- `study/` 처리기 안에서 newb 표(`items`·`memos`·`wiki_*`·`sources`·`questions` …)를 읽으면 그대로 새어 나간다. `study_*` 표만 읽는다.
- `test-cf/roles.test.ts`가 모든 주소를 study로 불러 본다. 공부 모듈에 없는 주소(`study/x`)는 계속 404여야 한다.

**초대 만들기** — 권한은 초대에 적혀 있고 등록하는 사람이 바꿀 수 없다. 링크는 한 번, 30분.

```bash
npm run cf:invite -- --role study   # 공부만. 권한이나 가운데 -- 를 빼면 멈춘다
npm run cf:invite -- --role owner   # 주인
```

**마이그레이션** — 지금 `0000_init`, `0001_source_texts`, `0002_passkey_roles`, `0003_study`, `0004_jobs`, `0005_books`, `0006_study_plan`까지 있다. 다음 번호는 `0007`.

- 손으로 번호를 붙이지 않고 `npm run cf:generate -- --name <이름>`로 만든다 → `npm run cf:migrate`(로컬).
- 다른 브랜치에서 다른 번호로 이미 만들었다면, 합친 뒤 그 SQL과 `meta/`의 스냅샷을 지우고 `_journal.json`을 이쪽 것으로 되돌린 다음 다시 만든다 (번호만 바꾸면 스냅샷의 앞뒤가 안 맞는다). 이미 실제 D1에 적용한 파일은 고치거나 이름을 바꾸지 않는다.
- 문제·요약 같은 자료는 마이그레이션에 넣지 않고 따로 넣는다 (`wrangler d1 execute newb --file …`).

**지킬 한도 (무료 플랜)** — 위의 "D1에서 지킬 것"도 그대로 적용된다.

| 한도 | 뜻 |
|---|---|
| 요청당 CPU 10ms | 새로 뜬 직후에도. 답을 한 번에 많이 보내지 않는다 (문제는 20개 안팎씩). 무거운 계산은 브라우저에서. DB를 기다리는 시간은 안 센다 |
| 요청당 DB 조회 50번 | `batch`는 문장이 몇 개든 한 번 |
| 문장당 값 100개, 값 하나 2MB | 목록은 JSON 하나로 넘겨 `json_each`로 푼다 |
| 하루 요청 10만, 읽은 줄 500만, 쓴 줄 10만 | 읽은 줄은 **결과가 아니라 훑은 줄**이다. 표 전체를 훑는 조회에는 색인을 둔다. 색인도 쓴 줄에 들어간다. newb와 함께 나눠 쓴다 |
| DB 하나 500MB | 그림·소리 파일은 DB에 넣지 않는다 |

## 다른 기기에 바로 보이기

한 화면에서 저장하면 열려 있는 다른 화면이 새로고침 없이 따라온다. 서버 `src/worker/live.ts`(Durable Object `Live`)와 `announce.ts`, 화면 `src/components/workspace/live.ts`.

- 화면마다 `/api/live`로 WebSocket을 하나 연다. 주인만, 우리 주소에서만 열 수 있다. 오가는 것은 "바뀌었다"뿐이고 내용은 각자 `/api/workspace`로 받는다.
- `rpc/*`로 저장했거나 실행기가 일을 마치면 알린다. 스냅샷에 보이지 않는 것만 바꾸는 이름은 `rpc.ts`의 `QUIET`에 적는다. 바꾼 화면 자신에게는 알리지 않는다(`X-Newb-Screen`).
- 알리지 못해도 저장은 성공이다. 끊긴 화면은 다시 이어지거나 화면으로 돌아올 때 새로 받는다.
- 조용한 연결은 잠들어 사용량이 들지 않는다(무료 플랜: 하루 요청 10만, 13,000GB-초). 살아 있는지 묻는 `ping`은 깨우지 않고 답한다.
- 업무 창은 창에서 고친 칸만 저장한다(`lib/items.ts`의 `edited`). 같은 칸을 두 기기에서 고치면 나중에 저장한 것이 남는다.
- `wrangler.jsonc`의 `migrations`에 `Live`가 올라간 뒤에는 그 전 버전으로 `wrangler rollback`이 되지 않는다. 고쳐서 다시 올린다.

## 공부 챗봇

공부 화면의 채팅. 주인만 쓴다. 이 서버의 Claude Code가 답하고(`docs/JOBS.md`의 '채팅'), 이 서버가 꺼지면 챗봇도 쉰다. 서버 `src/worker/workChat.ts`, 화면 `src/components/chat/`, 채팅 서버 `src/chatd/study.ts`.

- Claude에게 가는 것은 적은 질문과 안내문, 지금 보는 문제나 정리 노트, Claude가 찾은 책의 쪽뿐이다. 대화는 채팅 서버의 세션 파일에 남고 D1에는 남지 않는다.
- 지금 보는 문제와 노트: 화면이 `useSeen`으로 알린다. 노트는 과목·단원과 누른 줄의 번호만 보내고 노트 글 전체(책 발췌와 전에 더한 설명 포함, 요약·퀴즈·주석은 뺌)를 Worker가 붙인다. 문제는 문제 번호, 선택지 순서, 고른 답만 보내고 내용은 Worker가 DB에서 찾아 질문 앞에 자료로 붙인다(`src/worker/study/describe.ts`). '정답 확인' 전이면 정답과 해설을 아예 보내지 않고, 안내문으로도 답을 말하지 않게 한다.
- 노트·해설에 넣기: 사용자가 넣어 달라고 하면 Claude가 도구 `preview_addition`으로 다듬은 글과 자리를 적고 화면이 미리보기를 그린다. **도구는 아무것도 저장하지 않는다.** 저장은 사용자가 '넣기'를 눌러 화면이 `POST /api/study/adds`를 부를 때만 된다. 정답 확인 전에는 채팅 서버가 거절한다.
- 넣은 글은 `study_adds`에 따로 남고 원본(`study_notes`, `study_questions`)은 그대로다. 노트 줄의 id는 순서대로 매긴 번호라 노트를 다시 만들면 밀린다. 그래서 줄의 글도 적어 두고 **글이 같은 줄**에 붙인다(`src/modules/study/logic.ts`의 `placeAdds`). 줄의 글이 바뀌었으면 노트 맨 끝에 원래 줄과 함께 보인다.
- 책 찾아보기: 낱말로 찾거나 앞뒤 쪽을 읽는다. 질문 하나에 합쳐 3번. 화면에는 찾는 중이라는 것만 오고 책 글은 오지 않는다.
- 대화 양: 마지막 답까지의 토큰 수. 3만을 넘으면 주황, 5만을 넘으면 빨강. `/compact`로 줄이거나 새 대화를 연다.
- 답은 글자와 표로만 그린다. HTML, 링크, 그림은 만들지 않는다.

## 챗봇이 찾아보는 책

이론 책의 글을 D1에 두고 챗봇이 필요한 쪽만 찾아 읽는다(위의 책 찾아보기). 책을 넣지 않아도 챗봇은 움직이고, 책을 찾지 못했다고 답한다. 사람이 보는 화면과 주소는 없다. 찾기 `src/worker/books/search.ts`, 자르는 규칙 `words.ts`, 넣는 도구 `tools/study/build-books.mjs`(쓰는 법은 파일 머리말).

- 책 이름과 글은 저장소에 넣지 않는다. 찾은 글을 그대로 돌려주는 주소도 만들지 않는다.
- 글을 두 글자씩 잘라 FTS5 표 `book_search`에 넣는다. 그래서 조사가 붙은 말과 두 글자 말이 찾아진다. **자르는 규칙(`pieces`, `joinedPieces`)을 바꾸면 책을 다시 만들어 넣어야 한다.** 물은 말을 푸는 `matchQuery`만 바꿀 때는 다시 넣지 않아도 된다.
- 점수 계산은 D1이 하므로 Worker CPU로 치지 않는다.
- FTS5 같은 가상 표가 있으면 `wrangler d1 export`(DB 통째)가 되지 않는다. 필요하면 `drop table book_search` → export → `0005_books.sql`의 그 문장으로 다시 만들고 책 SQL을 다시 넣는다. time-travel은 그대로 된다.

## 올리는 순서

Worker `newb`, D1 `newb`, 주소 `newb.maekr.cloud`. 설정은 `wrangler.jsonc`에 있고, 비밀값은 `RUNNER_TOKEN`(실행기), `CHAT_TOKEN`(채팅 서버), `BEEPER_TOKEN`(카톡)이고(`docs/JOBS.md`) `npx wrangler secret put <이름>`으로 넣는다. 없으면 그 기능만 쉬고 화면이 까닭을 알린다. 배포와 D1을 고칠 수 있는 `CLOUDFLARE_API_TOKEN`이 필요하다.

```bash
npm ci && npm run cf:build
npx wrangler d1 time-travel info newb                       # 되돌릴 지점(bookmark)을 적어 둔다
npx wrangler d1 migrations apply newb --remote              # 배포보다 먼저
npx wrangler d1 execute newb --remote --file <폴더>/study.sql   # 공부 자료 (저장소 밖). 넣는 동안 DB가 잠깐 멈춘다
npx wrangler d1 execute newb --remote --json --command "$(cat <폴더>/study-check.sql)"   # 모든 줄의 ok가 1
npx wrangler deploy
APP_ORIGIN=https://newb.maekr.cloud npm run cf:invite -- --remote --role owner     # 주인
APP_ORIGIN=https://newb.maekr.cloud npm run cf:invite -- --remote --role study     # 공부만
```

- 원격에서 `--file`은 통계만 보여 주고 조회 결과를 버린다. 그래서 확인 쿼리는 `--command`로 돌린다.
- `wrangler deploy`는 `wrangler.jsonc`에 없는 custom domain을 이 Worker에서 떼고, 터미널이 아닌 곳에서 돌리면 부딪히는 DNS 레코드를 **묻지 않고** 덮는다. 먼저 레코드를 확인한다.
- Passkey는 주소에 묶인다. 주소를 정한 뒤에 등록한다.
- 되돌리기: 코드는 `npx wrangler rollback`, DB는 `npx wrangler d1 time-travel restore newb --bookmark=<적어 둔 것>` (무료 플랜은 7일 안까지. 그 뒤에 쓴 것은 모두 사라진다).
- 배포는 main에서 한다. 푸시하면 GitHub Actions가 린트, 타입, 빌드, 시험을 돌리기만 하고 배포는 하지 않는다. `wrangler`로 직접 올린다.
- Durable Object(`Live`)가 올라간 버전(2026-12-26)보다 앞으로는 `wrangler rollback`이 되지 않는다. 고쳐서 다시 올린다.

## 2단계: 예전 트랜잭션 13곳

> 옮길 때의 기록이다. 브리핑·재배치·주의할 점·복습·위키 변경 이력·위키 내보내기는 2026-12-23에 없앴다(마이그레이션 0013).

| # | 위치 (src/server/services) | 바꿀 방법 |
|---|---|---|
| 1 | `auth.ts` 등록 | **끝남** — 초대에 표를 남기고 표가 있을 때만 Passkey 저장 |
| 2 | `items.ts` saveItem | **끝남** — `writeItem()`이 문장 목록을 돌려주고 batch로 |
| 3 | `cautions.ts` saveCaution | **끝남** — `writeCaution()`이 문장 목록을 돌려주고 batch로 |
| 4 | `briefing.ts` generateBriefing | 쓰기뿐이라 batch 하나 (브리핑 2개 덮어쓰기 + 제안 넣기) |
| 5 | `records.ts` answerMissing | **끝남** — `json_set` 한 문장, 상태도 같은 문장에서 계산 |
| 6 | `records.ts` applyReschedule | **끝남** — guard(반영 전 + 읽은 날짜 그대로) → 날짜·우선순위만 고치는 한 문장 → 반영 표시. 실패하면 다시 읽기 |
| 7 | `oauth.ts` refreshTokens | guard(갱신 토큰이 살아 있음) → 갱신 토큰 삭제 → 예전 접근 토큰 삭제 → 새 토큰 2개 |
| 8 | `wiki.ts` submitRevision | **끝남** — 버전 번호를 넣는 문장 안에서 매긴다. `before`는 **고치기 시작할 때 읽은 내용**을 부르는 쪽이 넘긴다 (그 사이 문서가 바뀌었으면 9가 막는다) |
| 9 | `wiki.ts` applyRevision | **끝남** — guard(검토·대기 + 본문 = before) → 본문·링크·버전·주석. 실패하면 본문이 달라졌을 때만 '문서가 바뀜'으로 |
| 10 | `wiki.ts` cancelRevision | **끝남** — batch: 검토·대기일 때만 취소 → 취소된 버전의 주석만 다시 열기 |
| 11 | `wiki.ts` requestClaudeEdit | (D) Claude에게 넘긴 본문을 `before`로 해서 8을 부르고, 반영 못 한 주석의 메모는 따로. 바뀐 게 없으면 메모만 |
| 12 | `memos.ts` processMemo | (D) guard(메모가 아직 처리 중) → 항목(`writeItem`)·주의할 점(`writeCaution`)·버전 저장 → 메모 완료. 8을 문장 목록으로 나눠 한 batch에 넣는다 |
| 13 | `sourceWiki.ts` organizeSource | 12와 같은 모양. 새 페이지는 guard(아직 없음) |

트랜잭션은 아니지만 함께 바꿀 것: `exchangeCode`(코드는 `delete … returning`), `resumeStalled…`(점유는 `update … where` 뒤 `meta.changes`), 예약 브리핑 점유(`on conflict do nothing` + `meta.changes`).

`for("update")` 8곳은 위 표의 5·6·7·8·9·10·12·13에 모두 들어 있다.

## 2단계: 남은 기능과 작업 단위

| 단위 | 내용 | 기대는 것 | 크기 |
|---|---|---|---|
| A. 단순 저장 (**끝남**) | 주의할 점, 질문 피드백·알아온 답, 재배치 반영, 설정 저장, 복습 | 없음 | 작음 |
| B. 위키 (**끝남**) | 주석, 변경 제출·반영·취소, 링크, 변경 이력을 문서 열 때만 받기 | 없음 | 큼 |
| C. Claude Desktop 연결 | OAuth 등록·승인·토큰, `.well-known`, MCP 도구 4개, 승인 화면 | `add_to_wiki`는 B·D | 중간 |
| D. Claude 처리 | 메모 정리, 주석 반영, 모순 검토, 원본 정리를 Workflows로. 아침 브리핑은 Cron Trigger | B | 큼 |
| E. 파일·내보내기 (**끝남**) | 브라우저가 글자만 뽑아 4만 자씩 `source_texts`에 저장(`src/lib/extract.ts`, `services/sources.ts`), 원본 파일은 보관 안 함, zip도 브라우저에서. 정리를 기다리는 문서는 `wiki_status = 'waiting'` (D가 이어받을 자리) | 없음 | 중간 |
| F. 전환 | 예전 시험을 새 구조로, 옛 서버 코드·Docker·CI 배포 정리, 데이터 옮기기 | 모두 | 중간 |

A·B·E가 끝나 C와 D를 바로 할 수 있다. 서로 다른 파일이라 동시에 해도 된다 (`rpc.ts`와 `routes.ts`의 목록만 겹침). F는 마지막.

## 위험한 곳

- **새로 뜬 뒤 첫 로그인.** 무거운 것은 서명 계산(0.2ms 안팎)이 아니라 처음 부르는 코드를 준비하는 일이다. 그래서 로그인·세션 확인은 SQL을 직접 쓰고(drizzle·zod를 안 거침), 검증 라이브러리는 Worker가 뜰 때 미리 한 번 돌려 둔다 (`src/worker/warmup.ts`, 시작 CPU는 요청과 따로 1초까지). 로컬에서 같은 방법으로 잰 로그인 마침: 새로 뜬 직후 24.6 → 9.0ms, 평소 6.4 → 3.9ms (로컬 실행기·SQLite 몫 포함). 실제 주소에서는 다시 재야 한다.
- **작업공간 응답 크기.** CPU가 데이터 양을 따라 는다. 변경 이력 전문을 뺀 뒤 목데이터 10벌(274KB)이 추정 11.3ms다 (빼기 전 384KB, 13.8ms). 남은 큰 몫은 문서(88KB)·항목(84KB)·질문(48KB)이다 → 데이터가 그만큼 쌓이기 전에 끝난 지 오래된 항목·질문·메모를 따로 받게 한다.
- **글자만 올리기.** 로컬 추정: 4만 자 조각 6ms, 30만 자 문서의 마무리 11ms(DB 몫 포함), 내려받기 24ms(로컬 실행기·DB 몫 포함, Worker가 직접 하는 계산은 3.6ms). 실제 주소에서는 아직 재지 않았다.
- **무거운 계산.** docx·hwp 글자 뽑기, zip 만들기는 요청당 10ms 안에 안 끝난다 → 브라우저에서 한다.
- **Workflows도 단계당 CPU 10ms.** 읽기·Claude 호출·쓰기를 단계로 나눈다. Claude SDK와 큰 응답을 다루는 CPU를 먼저 재 본다. 단계가 주고받는 값은 1MiB까지라 원본 파일은 id로 넘긴다.
- **단계가 되풀이될 수 있다.** 쓰기 단계는 두 번 돌아도 한 번만 남게 guard와 정해 둔 id를 쓴다.
- **OAuth·MCP 요청에는 `Origin`이 없다.** 지금의 출처 확인과 로그인 확인 앞에 따로 길을 내야 한다. 대신 그 길은 쿠키를 믿지 않는다.
- **Passkey와 연결은 주소에 묶인다.** 시험 주소에서 만든 Passkey는 다른 주소에서 못 쓴다.
