# Claude 작업 실행기

화면에서 부탁 → Worker가 `jobs` 표에 한 줄 → 이 서버의 실행기(`src/runner`)가 5초마다 물어 하나씩 가져감 → `claude -p` → JSON 검사 → Worker가 원래 표에 저장. newb와 공부 모듈이 함께 쓴다.

## 종류를 더하는 법

1. Worker 쪽 `WorkerKind`(`src/worker/jobs/types.ts`)를 만들고 `src/worker/jobs/kinds.ts`에 `"study.note": () => studyNote` 한 줄. `load`(가져갈 때 최신 자료), `apply`(저장할 문장들), `fail`.
2. 실행기 쪽 `RunnerKind`(`src/runner/kinds/types.ts`)를 만들고 `src/runner/kinds/index.ts`에 한 줄. `prompt`는 async여도 되고, `model`을 안 적으면 기본 모델, `readDir`를 안 적으면 도구가 없다.
3. 부탁: 권한을 확인한 뒤 `await enqueue(db, { kind, ref, input, priority })`. 상태: `jobStatus(db, kind, ref)`.

- 본보기는 `newb.memo`(`src/worker/services/memos.ts`, `src/runner/kinds/newb-memo.ts`).
- 같은 kind+ref는 동시에 돌지 않는다. 대기 중에 또 부탁하면 새 input 하나로 모이고, 진행 중이면 끝난 뒤 한 번 더 돈다. 두 번 돌면 결과가 겹치는 종류는 `once: true`(진행 중의 부탁을 무시).
- 실패하면 30초·2분 뒤 다시, 모두 세 번. 로그인 풀림과 사용 한도는 세지 않고 기다린다.
- 작업 하나는 10분 안(`timeoutSec` 600까지). 일괄 작업은 `priority: 1`로 나눠 넣는다.
- 사용자 글은 `tag()`로 감싸 자료로 넘긴다.

## 있는 종류

| 종류 | 하는 일 | Worker | 실행기 |
|---|---|---|---|
| `newb.memo` | 메모를 업무·일정·위키로 정리 | `memos.ts` | `newb-memo.ts` |
| `newb.kakao` | 등록한 방의 새 글을 알림과 노트로 | `kakaoRead.ts` | `newb-kakao.ts` |
| `newb.source` | 올린 문서를 위키로 (새 페이지 만들기, 있는 페이지 고치기) | `wikiJobs.ts` | `newb-wiki.ts` |
| `newb.polish` | 열린 창에서 바로 받아 보는 부탁 (`draftTypes.ts`) | `drafts.ts` | `newb-polish.ts` |
| `newb.worklog` | 하루 기록을 업무일지 양식으로 나누기 (열린 창에서 바로) | `drafts.ts` | `newb-worklog.ts` |

위키는 변경 이력을 남기지 않고 결과가 오면 바로 바뀐다. 맡긴 사이에 문서가 달라졌으면 덮어쓰지 않는다(`rewritePage`).

매일 카톡 읽기는 5분마다 도는 cron(`wrangler.jsonc`)이 `readDaily`(`services/kakaoRead.ts`)를 불러 맡긴다. `scheduled_runs`로 하루에 한 번만 하고, 카톡 PC가 꺼져 있으면 켜질 때까지 다음 차례에 다시 해 본다.

## 화면

작업공간의 `runner`(상태, 로그인 만료일)를 `runnerNotice(runner)`(`src/lib/runnerNotice.ts`)에 넣으면 안내 문구(`text`, 없으면 null), 지금 처리되는지(`working`), 맡길 수 있는지(`canSubmit`, 늘 true)가 나온다.

## 실제 서버에 켜기 (사용자 확인 뒤)

1. 토큰(32자 이상)을 만들어 `~/.config/newb-newb/runner.env`(권한 600)에 `NEWB_URL=…`, `RUNNER_TOKEN=…`로 적고, 같은 값을 `npx wrangler secret put RUNNER_TOKEN`으로 넣는다. 값은 화면이나 기록에 남기지 않는다.
2. `0004_jobs` 마이그레이션과 Worker를 먼저 올린다.
3. `infra/runner/install.sh` → 끝에 나오는 켜기 명령. 부팅 때 저절로 뜨려면 `loginctl show-user $USER -p Linger`가 yes여야 한다.

## 채팅

업무와 공부 화면의 채팅은 작업 줄을 거치지 않는다. 이 서버의 `src/chatd`(127.0.0.1:23380)가 Claude Code를 켜 두고 이야기한다. 길: Worker(`src/worker/workChat.ts`) → Workers VPC `CHATD` → Cloudflare Tunnel → chatd. 공개 주소는 없고, Worker만 아는 토큰이 있어야 한다. 주인만 쓴다(구독 로그인은 한 사람 것이다).

- 대화 하나에 Claude Code 프로세스 하나를 켜 두고 같은 프로세스에 이어 묻는다(`src/chatd/live.ts`, `--input-format stream-json`). 15분 쓰지 않으면 끄고, 다시 물으면 세션 파일로 이어 켠다. 켜 두는 것은 4개(하나에 200MB쯤), 동시에 답하는 것은 2개까지.
- 터미널이나 다른 곳에서 열려 있는 세션에는 쓰지 않고 사본으로 잇는다.
- `/` 명령, 모델, effort 목록은 Claude Code가 켜질 때 알려 주는 것을 그대로 쓴다. 코드에 모델 이름을 적지 않으므로 Claude Code를 올리면 목록도 따라 바뀐다(켜져 있는 채팅 서버는 10분 안에). 이 창에서 뜻이 없는 기본 명령은 뺀다(`live.ts`의 `BUILTIN`). 고른 모델과 effort는 그 대화에만 걸린다.
- 지운 세션은 `~/.local/share/newb-chatd/trash`에 30일 있다.
- **업무**: `CHAT_DIR`(이 폴더)에서 돈다. `Read`, `Glob`, `Grep`만 주고 비밀값 파일은 막는다(`server.ts`).
- **업무 채팅의 위키**: 위키는 D1에 있어 파일로는 보이지 않는다. `read_wiki`로 목록과 글, 달린 주석을 읽고(Worker의 `/api/chatd/wiki`, 읽기만 된다), `show_wiki`로 초안을 보인다(`guide.ts`의 `wikiTools`). 저장은 화면의 '확정'만 한다(`keepWiki`). 그때 다 반영한 주석을 함께 지우고, 되돌리면 다시 단다. 읽은 뒤에 고친 주석은 남는다. 위키 화면을 보며 물으면 그 글의 주소가 질문에 붙는다.
- **공부**: `~/.local/share/newb-chatd/study`에서 따로 돈다. 파일 도구와 스킬이 없고, 책 찾기와 미리보기만 쓴다(`study.ts`). 책은 D1에 있어 chatd가 Worker의 `/api/chatd/books`에 같은 토큰으로 묻는다. 무엇이 Claude에게 가는지는 `docs/CLOUDFLARE.md`의 '공부 챗봇'.
- **업무 가이드**: `~/.local/share/newb-chatd/guide`에서 따로 돈다. 파일도 인터넷도 보지 못하고 초안 보이기와 고를 답 보이기만 쓴다(`guide.ts`). Worker가 업무와 관련 위키, 비슷한 이전 업무를 질문에 붙이고(`services/wikiTalk.ts`), '확정'을 누르면 Worker가 위키에 넣는다. 붙인 뒤에 문서가 바뀌었으면 넣지 않는다.

위키를 쓰는 지침은 `docs/WIKI_STYLE.md`에서 묶을 때 읽어 넣는다(`src/runner/kinds/wikiStyle.ts`). 그 글을 고치면 실행기와 채팅 서버를 다시 설치해야 반영되고, 쓰는 제목이 없어지면 묶은 것이 켜지지 않는다.

켜기: `wrangler tunnel create`와 `wrangler vpc service create … --http-port 23380`으로 길을 만들어 번호를 `wrangler.jsonc`에 적고, 터널 토큰을 `~/.config/newb-newb/chat-tunnel.token`에, `CHAT_TOKEN`(32자 이상), `CHAT_DIR`, `NEWB_URL`(newb 주소)을 `~/.config/newb-newb/chatd.env`에 둔다(둘 다 권한 600). 같은 `CHAT_TOKEN`을 `wrangler secret put`으로 넣고 `infra/chatd/install.sh`.

Claude Code를 올린 뒤에는 `MEASURE=chatreal npx vitest run --config vitest.cf.config.mts --silent=false`로 진짜 Claude와 이야기가 되는지 본다(30초쯤, 사용량을 조금 쓴다).

## 카톡

Beeper Desktop이 도는 PC의 API(127.0.0.1:23373)에 같은 방식의 터널과 Workers VPC `BEEPER`로 닿는다. 토큰은 Worker 비밀값 `BEEPER_TOKEN`. 등록한 방에만 보내고 읽으며, 결과를 모르는 보내기는 다시 하지 않는다(`src/worker/beeper.ts`, `services/kakao.ts`). Beeper는 글을 마크다운으로 읽으므로 `literal()`로 뜻을 없애 적은 글자 그대로 보낸다.

업무일지(`services/workLog.ts`)는 등록한 방이 아니라 **나와의 채팅**(들어 있는 사람이 나 하나뿐인 1:1 방, `findMyRoom`)으로만 나간다. 받는 방은 서버가 찾고 화면은 고를 수 없다. 한글 파일은 화면이 만든다(`src/lib/workLogFile.ts`, 틀은 `components/worklog/form.json`). 저장소가 공개라 담당자 이름과 기관 그림은 틀에 넣지 않고 D1의 `work_log_profile`에 둔다.

## 시험

`npm run test:cf`(가짜 claude), `npm run test:cf:e2e`, 진짜 claude로는 `REAL_CLAUDE=1 npx playwright test --config playwright.cf.config.ts memos`(사용량을 조금 쓴다).
