import { Database, Download, KeyRound } from "lucide-react";
import { utcToKst } from "@/lib/kst";
import type { SettingsDetails } from "@/lib/settingsDetails";
import { Row, SettingsSection } from "./Section";
import { PasskeyControls, type PasskeyRow } from "./PasskeyControls";

/** 등록한 Passkey 목록·기기 추가·로그아웃 */
export function AccountSettings({ passkeys, onChange }: Pick<SettingsDetails, "passkeys"> & { onChange: () => void }) {
  const rows: PasskeyRow[] = passkeys.map((p) => ({
    id: p.id,
    name: p.name,
    added: utcToKst(p.createdAt)!.slice(0, 10),
    lastUsed: utcToKst(p.lastUsedAt),
    synced: p.backedUp,
    current: p.current,
    role: p.role,
  }));
  return (
    <SettingsSection
      id="account"
      title="로그인"
      description="iCloud 키체인·Google 비밀번호 관리자에 저장된 Passkey는 같은 계정의 다른 기기에서도 쓸 수 있어요. 다른 기기라면 로그인 창에서 휴대폰(QR)으로 로그인한 뒤 여기서 그 기기를 추가하세요."
      icon={<KeyRound className="size-4" />}
    >
      <PasskeyControls rows={rows} onChange={onChange} />
    </SettingsSection>
  );
}

function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(1)} GB`;
}

/** 올린 원본 문서 수·용량 (DB 기준) */
export function DataSettings({ count, bytes }: SettingsDetails["sources"]) {
  const usage = count === 0 ? "아직 없어요" : `${count}개 · ${formatBytes(bytes)}`;
  return (
    <SettingsSection id="data" title="데이터" icon={<Database className="size-4" />}>
      <Row label="위키 내보내기" hint="모든 페이지를 마크다운 파일로 묶은 zip">
        <a
          href="/api/wiki/export"
          download
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 text-[13px] font-medium hover:bg-sunken"
        >
          <Download className="size-3.5" />
          내보내기
        </a>
      </Row>
      <Row label="원본 문서">
        <span className="text-[13px] text-muted tabular">{usage}</span>
      </Row>
    </SettingsSection>
  );
}
