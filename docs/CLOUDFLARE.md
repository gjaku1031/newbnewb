# Cloudflare 무료 플랜 구조

서버 없이 Cloudflare 무료 플랜만으로 newb를 돌리기 위한 구조와, 남은 기능을 옮기는 계획. (2026-12-12, 1단계 끝)

## 구조

```
브라우저 ── 정적 화면 (next build → out/, Cloudflare 정적 자산. Worker를 부르지 않음)
   │
   └── /api/* ── Worker (src/worker) ── D1 (migrations/)
```

- 화면은 빌드할 때 **뼈대만** 만들어진다. 로그인 확인과 데이터는 브라우저가 `/api/workspace`로 받는다. 로그인 전이면 401이라 로그인 화면이 뜬다.
- 문서·질문 상세는 빌드할 때 주소를 모르므로 껍데기 하나(`/wiki/_`, `/questions/_`)를 Worker가 대신 준다 (`src/worker/pages.ts`).
- 저장·삭제는 `POST /api/rpc/<이름>`(인자 배열). 예전 서버 액션과 이름·인자가 같다. 아직 옮기지 않은 이름은 501을 돌려주고 화면은 저장 실패로 되돌린다.
- 바꾸는 요청은 `Origin`이 `APP_ORIGIN`과 같아야 한다 (예전에는 서버 액션이 해 주던 확인).

| 명령 | 하는 일 |
|---|---|
| `npm run cf:build` | 정적 화면 만들기 (`out/`) |
| `npm run cf:migrate` | 로컬 D1에 표 만들기 |
| `npm run cf:dev` | 로컬 workerd로 전체 띄우기 — http://localhost:8787 |
| `npm run cf:invite` | 첫 Passkey용 초대 링크 (로컬 D1) |
| `npm run cf:generate` | `src/worker/db/schema.ts`를 고친 뒤 마이그레이션 SQL 만들기 |
| `npm run test:cf` / `test:cf:e2e` | D1·HTTP 시험 / 브라우저 시험 (먼저 `cf:build`, Docker 필요 없음) |
| `npm run measure:cf` | 요청별 CPU 재기 (Linux) |
| `npm run measure:cf:login` | 새로 뜬 직후와 평소의 로그인 CPU 재기 (Linux) |

`src/server`와 `src/app`의 `route.ts`·`ServerConsent.tsx`는 2단계에서 옮길 원본이다. 빌드에는 들어가지 않는다. 예전 `npm run test:e2e`는 서버가 화면을 그리던 때의 것이라 이제 맞지 않는다 (F에서 옮김).

화면을 고치며 볼 때(HMR)는 둘을 함께 띄우고 http://localhost:3000 을 연다.

```bash
APP_ORIGIN=http://localhost:3000 npm run cf:dev   # 데이터
npm run dev                                       # 화면
APP_ORIGIN=http://localhost:3000 npm run cf:invite
```

## D1에서 지킬 것

- **대화형 트랜잭션과 행 잠금이 없다.** `db.transaction()`을 쓰지 않는다. `batch([...])`만 통째로 성공하거나 되돌아간다.
- "한 번만"은 조건을 쓰기 문장에 넣어 지킨다.
  - 꺼내면서 지우기: `delete … returning` — 받은 쪽만 이어서 한다 (도전값, OAuth 코드)
  - 차지 표 남기기: `update … set claim = 내 표 where 아직 안 씀` + `insert … select … where exists(내 표)` (초대 링크)
  - 읽고 계산해서 여러 줄 쓰기: batch 맨 앞에 `guard(db, 조건)` — 거짓이면 전체가 되돌아간다. `isGuardFailure`면 다시 읽고 되풀이
- 문장 하나에 넣는 값은 100개까지. 목록은 JSON 하나로 넘겨 `json_each`로 풀고, `inArray(긴 목록)`은 쓰지 않는다.
- batch 안의 직접 쓴 SQL은 `db.run(sql…)`이 아니라 `statement(db, sql…)`. drizzle 0.45의 `db.run`은 값이 있으면 batch에서 실패한다.
- 값 하나(줄 하나)는 2MB까지. 글자 수·날짜 형식은 DB가 막지 않으니 `validation.ts`가 막는다.

## 2단계: 예전 트랜잭션 13곳

| # | 위치 (src/server/services) | 바꿀 방법 |
|---|---|---|
| 1 | `auth.ts` 등록 | **끝남** — 초대에 표를 남기고 표가 있을 때만 Passkey 저장 |
| 2 | `items.ts` saveItem | **끝남** — `writeItem()`이 문장 목록을 돌려주고 batch로 |
| 3 | `cautions.ts` saveCaution | 2와 같은 모양 (연결은 `json_each`) |
| 4 | `briefing.ts` generateBriefing | 쓰기뿐이라 batch 하나 (브리핑 2개 덮어쓰기 + 제안 넣기) |
| 5 | `records.ts` answerMissing | 트랜잭션 없이 `update` 한 문장 — `json_set`으로 그 칸만 고치고 상태도 SQL로 계산 |
| 6 | `records.ts` applyReschedule | guard(아직 반영 안 됨 + 읽은 항목들이 그대로) → 항목 저장들 → 반영 표시. 실패하면 다시 읽기 |
| 7 | `oauth.ts` refreshTokens | guard(갱신 토큰이 살아 있음) → 갱신 토큰 삭제 → 예전 접근 토큰 삭제 → 새 토큰 2개 |
| 8 | `wiki.ts` submitRevision | guard(본문이 읽은 그대로 + 마지막 버전이 읽은 그대로) → 버전 넣기 → 주석 표시. `(slug, version)` 유일 색인이 한 번 더 막음 |
| 9 | `wiki.ts` applyRevision | guard(상태가 검토·대기 + 본문 = before) → 본문·링크·버전·주석. 실패하면 다시 읽어 본문이 달라졌을 때만 '문서가 바뀜'으로 |
| 10 | `wiki.ts` cancelRevision | batch: 상태가 검토·대기일 때만 취소 → 취소된 버전의 주석만 다시 열기 |
| 11 | `wiki.ts` requestClaudeEdit | Claude 호출은 밖에서, 저장은 8의 문장들 + 주석 메모를 한 batch로 |
| 12 | `memos.ts` processMemo | guard(메모가 아직 처리 중) + 8의 guard → 항목·주의할 점·버전 저장 → 메모 완료. 위키 쪽만 어긋나면 Claude를 다시 부르지 않고 다시 읽어 되풀이 |
| 13 | `sourceWiki.ts` organizeSource | 12와 같은 모양. 새 페이지는 guard(아직 없음) |

트랜잭션은 아니지만 함께 바꿀 것: `exchangeCode`(코드는 `delete … returning`), `resumeStalled…`(점유는 `update … where` 뒤 `meta.changes`), 예약 브리핑 점유(`on conflict do nothing` + `meta.changes`).

`for("update")` 8곳은 위 표의 5·6·7·8·9·10·12·13에 모두 들어 있다.

## 2단계: 남은 기능과 작업 단위

| 단위 | 내용 | 기대는 것 | 크기 |
|---|---|---|---|
| A. 단순 저장 | 주의할 점, 질문 피드백·알아온 답, 재배치 반영, 설정 저장, 복습 | 없음 | 작음 |
| B. 위키 | 주석, 변경 제출·반영·취소, 링크, 변경 이력을 문서 열 때만 받기 | 없음 | 큼 |
| C. Claude Desktop 연결 | OAuth 등록·승인·토큰, `.well-known`, MCP 도구 4개, 승인 화면 | `add_to_wiki`는 B·D | 중간 |
| D. Claude 처리 | 메모 정리, 주석 반영, 모순 검토, 원본 정리를 Workflows로. 아침 브리핑은 Cron Trigger | B | 큼 |
| E. 파일·내보내기 | 글자 뽑기와 zip 만들기를 브라우저로, 원본 파일 보관 | R2 또는 다른 보관 방법을 정해야 함 | 중간 |
| F. 전환 | 예전 시험을 새 구조로, 옛 서버 코드·Docker·CI 배포 정리, 데이터 옮기기 | 모두 | 중간 |

A·B·C는 서로 다른 파일이라 나눠서 동시에 할 수 있다 (`rpc.ts`의 목록만 겹침). D는 B 뒤, F는 마지막.

## 위험한 곳

- **새로 뜬 뒤 첫 로그인.** 무거운 것은 서명 계산(0.2ms 안팎)이 아니라 처음 부르는 코드를 준비하는 일이다. 그래서 로그인·세션 확인은 SQL을 직접 쓰고(drizzle·zod를 안 거침), 검증 라이브러리는 Worker가 뜰 때 미리 한 번 돌려 둔다 (`src/worker/warmup.ts`, 시작 CPU는 요청과 따로 1초까지). 로컬에서 같은 방법으로 잰 로그인 마침: 새로 뜬 직후 24.6 → 9.0ms, 평소 6.4 → 3.9ms (로컬 실행기·SQLite 몫 포함). 실제 주소에서는 다시 재야 한다.
- **작업공간 응답 크기.** CPU가 데이터 양을 따라 는다. 가장 큰 몫은 모든 문서의 변경 이력 전문(before·after)이다 → B에서 문서를 열 때 따로 받게 바꾼다. 처리 중에 1.5초마다 전체를 다시 받는 것도 "바뀌었나"만 묻는 가벼운 요청으로 바꾼다.
- **무거운 계산.** docx·hwp 글자 뽑기, zip 만들기는 요청당 10ms 안에 안 끝난다 → 브라우저에서 한다.
- **Workflows도 단계당 CPU 10ms.** 읽기·Claude 호출·쓰기를 단계로 나눈다. Claude SDK와 큰 응답을 다루는 CPU를 먼저 재 본다. 단계가 주고받는 값은 1MiB까지라 원본 파일은 id로 넘긴다.
- **단계가 되풀이될 수 있다.** 쓰기 단계는 두 번 돌아도 한 번만 남게 guard와 정해 둔 id를 쓴다.
- **OAuth·MCP 요청에는 `Origin`이 없다.** 지금의 출처 확인과 로그인 확인 앞에 따로 길을 내야 한다. 대신 그 길은 쿠키를 믿지 않는다.
- **Passkey와 연결은 주소에 묶인다.** 시험 주소에서 만든 Passkey는 다른 주소에서 못 쓴다.
