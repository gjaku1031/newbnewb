import Link from "next/link";
import { PageBody, PageHeader } from "@/components/ui";
import { WikiChecks } from "@/components/wiki/WikiChecks";

export const metadata = { title: "확인할 것 모음 · 위키 · newb" };

export default function WikiCheckPage() {
  return (
    <>
      <PageHeader
        eyebrow={
          <Link href="/wiki" className="-mx-1.5 inline-flex min-h-11 items-center rounded-[10px] px-1.5 hover:bg-sunken">
            위키
          </Link>
        }
        title="확인할 것 모음"
      />
      <PageBody>
        <WikiChecks />
      </PageBody>
    </>
  );
}
