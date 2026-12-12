import { CopyButton } from "@/components/CopyButton";
import { Pill, smallClass } from "@/components/ui";
import { utcToKst } from "@/lib/kst";
import type { SettingsDetails } from "@/lib/settingsDetails";
import { DisconnectButton } from "./DisconnectButton";
import { Row, SettingsSection } from "./Section";

const TOOLS = [
  { name: "ask_newb", desc: "질문에 위키·원본 근거로 답하고 질문 기록에 남김" },
  { name: "get_task_brief", desc: "할 일 작업 지침·관련 위키·주의할 점" },
  { name: "get_guidelines", desc: "위키·원본 문서 찾기" },
  { name: "add_to_wiki", desc: "알게 된 내용을 위키에 추가" },
];

const STEPS = [
  "Claude Desktop → 설정 → 커넥터 → '커스텀 커넥터 추가'",
  "이름은 newb, URL에 위 MCP 서버 URL을 붙여넣고 추가",
  "'연결'을 누르면 열리는 newb 화면에서 Passkey로 로그인 후 '허용'",
];

/** Claude Desktop(MCP) 연결: 주소·추가 방법·도구, 연결된 클라이언트와 마지막 호출, 연결 끊기 */
export function ClaudeSettings({ mcpUrl, connections, onChange }: Pick<SettingsDetails, "mcpUrl" | "connections"> & { onChange: () => void }) {
  const last = utcToKst(connections.map((c) => c.lastUsedAt).filter(Boolean).sort().pop());

  return (
    <SettingsSection id="claude" title="Claude Desktop 연결">
      <div className="flex flex-col gap-2.5 px-5 py-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          MCP 서버 URL
          {connections.length > 0 ? <Pill tone="ok">연결됨{last ? ` · 마지막 호출 ${last.slice(5)}` : " · 아직 호출 없음"}</Pill> : <Pill>연결 전</Pill>}
        </div>
        <div className="flex items-center gap-2 rounded-xl bg-sunken py-1.5 pr-1.5 pl-3.5">
          <code className="min-w-0 flex-1 text-[15px]">{mcpUrl}</code>
          <CopyButton text={mcpUrl} />
        </div>
      </div>

      {connections.map((c) => (
        <Row
          key={c.grantId}
          label={c.clientName}
          hint={`연결 ${utcToKst(c.connectedAt)?.slice(0, 10)} · ${c.lastUsedAt ? `마지막 호출 ${utcToKst(c.lastUsedAt)}` : "아직 호출 없음"}`}
        >
          <DisconnectButton grantId={c.grantId} name={c.clientName} onChange={onChange} />
        </Row>
      ))}

      <div className="px-5 py-4">
        <h3 className={smallClass}>커넥터 추가 방법</h3>
        <ol className="mt-2 flex flex-col gap-2">
          {STEPS.map((s, i) => (
            <li key={i} className="flex gap-3">
              <span className="text-muted tabular">{i + 1}</span>
              {s}
            </li>
          ))}
        </ol>
      </div>

      <div className="px-5 py-4">
        <h3 className={smallClass}>제공하는 도구</h3>
        <ul className="mt-2 flex flex-col gap-2">
          {TOOLS.map((t) => (
            <li key={t.name} className="gap-x-4 md:flex">
              <code className="block w-[140px] shrink-0 text-[15px] leading-[inherit]">{t.name}</code>
              <span className="min-w-0 text-muted">{t.desc}</span>
            </li>
          ))}
        </ul>
      </div>
    </SettingsSection>
  );
}
