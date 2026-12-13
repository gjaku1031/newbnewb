import { Pill } from "@/components/ui";
import { Row, SettingsSection } from "./Section";

/** 위키 주석 반영·모순 검토·브리핑·재배치를 무엇이 처리하는지 (서버 설정을 보여주기만 함) */
export function AiSettings({ enabled, model }: { enabled: boolean; model: string }) {
  return (
    <SettingsSection id="ai" title="Claude가 하는 일" description="위키 주석 반영, 위키 모순 검토, 브리핑, 재배치 제안을 Claude가 처리해요.">
      <Row label="상태" hint={enabled ? undefined : "이 기능들이 동작하지 않아요"}>
        {enabled ? <Pill tone="ok">사용 중 · {model}</Pill> : <Pill>준비 중</Pill>}
      </Row>
    </SettingsSection>
  );
}
