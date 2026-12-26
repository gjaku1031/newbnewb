#!/usr/bin/env bash
# 실행기를 묶어 이 계정에 놓는다. 켜지는 않는다 (켜는 명령은 끝에 보여 준다).
# 작업 폴더가 바뀌어도 도는 것이 흔들리지 않게 복사본을 쓴다. 고친 뒤에는 다시 돌리고 restart.
set -euo pipefail
cd "$(dirname "$0")/../.."

app="$HOME/.local/share/newb-runner"
env_file="$HOME/.config/newb-newb/runner.env"
units="$HOME/.config/systemd/user"

npm run --silent runner:build
mkdir -p "$app" "$units"
install -m 600 dist/runner.mjs "$app/runner.mjs.new"
mv "$app/runner.mjs.new" "$app/runner.mjs"
install -m 644 infra/runner/newb-runner.service "$units/newb-runner.service"

if [[ ! -f $env_file ]]; then
  echo "아직 $env_file 이 없어요. docs/JOBS.md의 '실제 서버에 켜기'대로 만든 뒤 켜세요."
elif [[ $(stat -c %a "$env_file") != 600 ]]; then
  echo "$env_file 의 권한이 600이 아니에요: chmod 600 $env_file"
fi
echo "켜기:      systemctl --user daemon-reload && systemctl --user enable --now newb-runner"
echo "다시 띄우기: systemctl --user restart newb-runner"
echo "기록 보기:  journalctl --user -u newb-runner -f"
