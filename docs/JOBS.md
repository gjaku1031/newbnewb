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

## 화면

작업공간의 `runner`(상태, 로그인 만료일)를 `runnerNotice(runner)`(`src/lib/runnerNotice.ts`)에 넣으면 안내 문구(`text`, 없으면 null), 지금 처리되는지(`working`), 맡길 수 있는지(`canSubmit`, 늘 true)가 나온다.

## 실제 서버에 켜기 (사용자 확인 뒤)

1. 토큰(32자 이상)을 만들어 `~/.config/newb-runner/env`(권한 600)에 `NEWB_URL=…`, `RUNNER_TOKEN=…`로 적고, 같은 값을 `npx wrangler secret put RUNNER_TOKEN`으로 넣는다. 값은 화면이나 기록에 남기지 않는다.
2. `0004_jobs` 마이그레이션과 Worker를 먼저 올린다.
3. `infra/runner/install.sh` → 끝에 나오는 켜기 명령. 부팅 때 저절로 뜨려면 `loginctl show-user $USER -p Linger`가 yes여야 한다.

## 시험

`npm run test:cf`(가짜 claude), `npm run test:cf:e2e`, 진짜 claude로는 `REAL_CLAUDE=1 npx playwright test --config playwright.cf.config.ts memos`(사용량을 조금 쓴다).
