#!/usr/bin/env bash
# 채팅 서버를 묶어 이 계정에 놓는다. 켜지는 않는다 (켜는 명령은 끝에 보여 준다).
# 고친 뒤에는 다시 돌리고 restart. 터널과 토큰을 만드는 법은 docs/JOBS.md
set -euo pipefail
cd "$(dirname "$0")/../.."

app="$HOME/.local/share/newb-chatd"
conf="$HOME/.config/newb-newb"
units="$HOME/.config/systemd/user"

npm run --silent chatd:build
mkdir -p "$app" "$units"
install -m 600 dist/chatd.mjs "$app/chatd.mjs.new"
mv "$app/chatd.mjs.new" "$app/chatd.mjs"
install -m 644 infra/chatd/newb-chatd.service infra/chatd/newb-chat-tunnel.service "$units/"

for f in "$conf/chatd.env" "$conf/chat-tunnel.token"; do
  if [[ ! -f $f ]]; then
    echo "아직 $f 이 없어요. docs/JOBS.md의 '채팅'대로 만든 뒤 켜세요."
  elif [[ $(stat -c %a "$f") != 600 ]]; then
    echo "$f 의 권한이 600이 아니에요: chmod 600 $f"
  fi
done
echo "켜기:      systemctl --user daemon-reload && systemctl --user enable --now newb-chatd newb-chat-tunnel"
echo "다시 띄우기: systemctl --user restart newb-chatd"
echo "기록 보기:  journalctl --user -u newb-chatd -f"
