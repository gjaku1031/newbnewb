# Cloudflare 무료 플랜 구조

> **2026-12-12 중단.** Cloudflare에 배포하지 않고 우분투 노트북에서 돌리기로 했다. A·B는 끝났고 E(글자만 올리기·내보내기)는 구현했지만 바뀐 저장 방식의 CPU는 다시 재지 않았다. C·D·F는 하지 않았다.

서버 없이 Cloudflare 무료 플랜만으로 newb를 돌리기 위한 구조와, 남은 기능을 옮기는 계획. (2026-12-12, 1단계와 2단계의 A·B 끝)

## 구조

```
브라우저 ── 정적 화면 (next build → out/, Cloudflare 정적 자산. Worker를 부르지 않음)
   │
   └── /api/* ── Worker (src/worker) ── D1 (migrations/)
```

- 화면은 빌드할 때 **뼈대만** 만들어진다. 로그인 확인과 데이터는 브라우저가 `/api/workspace`로 받는다. 로그인 전이면 401이라 로그인 화면이 뜬다.
- 문서·질문 상세는 빌드할 때 주소를 모르므로 껍데기 하나(`/wiki/_`, `/questions/_`)를 Worker가 대신 준다 (`src/worker/pages.ts`).
- 저장·삭제는 `POST /api/rpc/<이름>`(인자 배열). 예전 서버 액션과 이름·인자가 같다. 아직 옮기지 않은 이름은 501을 돌려주고 화면은 저장 실패로 되돌린다.
- 작업공간(`/api/workspace`)에는 변경 이력의 전문이 없다. 검토 중·확인 대기인 변경의 요약만 오고, 전문은 문서를 열 때 `GET /api/wiki/<slug>/revisions`로 받는다 (`src/components/wiki/history.ts`). 문서마다 오는 `historyAt`이 바뀌면 다시 받는다.
- 서버가 처리 중인 일이 있으면 화면은 1.5초마다 `GET /api/work`(처리 중인 id 목록)만 묻고, 목록이 달라졌을 때만 작업공간을 다시 받는다.
- 화면 주석 도구(Agentation)는 `next dev`에서만 뜬다. 배포용 빌드에는 코드도 들어가지 않는다.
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
  - 읽고 계산해서 여러 줄 쓰기: batch 맨 앞에 `guard(db, 조건)` — 거짓이면 전체가 되돌아간다. 다시 읽고 되풀이할 일이면 `retryOnGuard`로 감싼다 (`records.ts` applyReschedule)
  - 되도록 읽지 말고 한 문장으로: `json_set`으로 그 칸만 (`answerMissing`), 번호는 `insert … select max + 1` (`submitRevision`)
- 문장 하나에 넣는 값은 100개까지. 목록은 JSON 하나로 넘겨 `json_each`로 풀고, `inArray(긴 목록)`은 쓰지 않는다.
- batch 안의 직접 쓴 SQL은 `db.run(sql…)`이 아니라 `statement(db, sql…)`. drizzle 0.45의 `db.run`은 값이 있으면 batch에서 실패한다.
- 요청 하나에 조회는 50번까지 (무료 플랜). batch는 문장이 몇 개든 한 번으로 센다.
- 값 하나(줄 하나)는 2MB까지. 글자 수·날짜 형식은 DB가 막지 않으니 `validation.ts`가 막는다.

## 2단계: 예전 트랜잭션 13곳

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
| E. 파일·내보내기 (**중단**, 구현까지) | 브라우저가 글자만 뽑아 4만 자씩 `source_texts`에 저장(`src/lib/extract.ts`, `services/sources.ts`), 원본 파일은 보관 안 함, zip도 브라우저에서. 정리를 기다리는 문서는 `wiki_status = 'waiting'` (D가 이어받을 자리) | 없음 | 중간 |
| F. 전환 | 예전 시험을 새 구조로, 옛 서버 코드·Docker·CI 배포 정리, 데이터 옮기기 | 모두 | 중간 |

A·B가 끝나 C와 D를 바로 할 수 있다. 서로 다른 파일이라 동시에 해도 된다 (`rpc.ts`의 목록만 겹침). F는 마지막.

## 위험한 곳

- **작업공간 응답 크기.** CPU가 데이터 양을 따라 는다. 변경 이력 전문을 뺀 뒤 목데이터 10벌(274KB)이 추정 11.3ms다 (빼기 전 384KB, 13.8ms). 남은 큰 몫은 문서(88KB)·항목(84KB)·질문(48KB)이다 → 데이터가 그만큼 쌓이기 전에 끝난 지 오래된 항목·질문·메모를 따로 받게 한다.
- **많이 고친 문서의 이력.** 버전 101개(138KB)가 추정 7.5ms다. 수백 번 고치면 나눠 받게 해야 한다.
- **긴 문서의 변경.** 변경 한 줄에 before·after가 함께 들어가 둘을 합쳐 2MB를 넘으면 저장이 실패한다 (문서 하나에 한글 약 30만 자). D에서 Claude 결과를 받을 때 크기를 먼저 확인한다.
- **무거운 계산.** docx·hwp 글자 뽑기, zip 만들기는 요청당 10ms 안에 안 끝난다 → 브라우저에서 한다.
- **Workflows도 단계당 CPU 10ms.** 읽기·Claude 호출·쓰기를 단계로 나눈다. Claude SDK와 큰 응답을 다루는 CPU를 먼저 재 본다. 단계가 주고받는 값은 1MiB까지라 원본 파일은 id로 넘긴다.
- **단계가 되풀이될 수 있다.** 쓰기 단계는 두 번 돌아도 한 번만 남게 guard와 정해 둔 id를 쓴다.
- **OAuth·MCP 요청에는 `Origin`이 없다.** 지금의 출처 확인과 로그인 확인 앞에 따로 길을 내야 한다. 대신 그 길은 쿠키를 믿지 않는다.
- **Passkey와 연결은 주소에 묶인다.** 시험 주소에서 만든 Passkey는 다른 주소에서 못 쓴다.
