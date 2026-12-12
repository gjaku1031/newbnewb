import { PageBody, PageHeader } from "@/components/ui";
import { UploadButton } from "@/components/wiki/UploadModal";
import { WikiCounts, WikiHome } from "@/components/wiki/WikiHome";

export const metadata = { title: "위키 · newb" };

export default function WikiPage() {
  return (
    <>
      <PageHeader
        title="위키"
        actions={
          <>
            <WikiCounts />
            <UploadButton />
          </>
        }
      />
      <PageBody>
        <WikiHome />
      </PageBody>
    </>
  );
}
