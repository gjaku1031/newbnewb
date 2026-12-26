import { PageBody, PageHeader } from "@/components/ui";
import { RoomSettings } from "@/components/settings/RoomSettings";
import { ReadTimeSettings } from "@/components/settings/ReadTimeSettings";
import { AccountSettings } from "@/components/settings/AccountSettings";

const SECTIONS = [
  { id: "rooms", label: "채팅방" },
  { id: "read-time", label: "매일 읽는 시각" },
  { id: "account", label: "로그인" },
];

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="설정" />
      <PageBody>
        <div className="grid gap-9 lg:grid-cols-[190px_minmax(0,760px)]">
          <nav aria-label="설정 목차" className="max-lg:hidden">
            <ul className="sticky top-8 -ml-2.5">
              {SECTIONS.map((s) => (
                <li key={s.id}>
                  <a href={`#${s.id}`} className="flex min-h-10 items-center rounded-[10px] px-2.5 text-[15px] text-muted hover:bg-sunken hover:text-ink">
                    {s.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          <div className="flex flex-col gap-9">
            <RoomSettings />
            <ReadTimeSettings />
            <AccountSettings />
          </div>
        </div>
      </PageBody>
    </>
  );
}
