"use client";

import { useTransition } from "react";
import { Unplug } from "lucide-react";
import { Button } from "@/components/ui";
import { disconnectClaude } from "@/lib/api";

export function DisconnectButton({ grantId, name, onChange }: { grantId: string; name: string; onChange: () => void }) {
  const [pending, start] = useTransition();
  return (
    <Button
      size="sm"
      variant="ghost"
      disabled={pending}
      onClick={() => {
        if (!confirm(`${name} 연결을 끊을까요? 다시 쓰려면 Claude에서 커넥터를 다시 연결해야 해요.`)) return;
        start(async () => {
          await disconnectClaude(grantId).catch((e: unknown) => alert(e instanceof Error ? e.message : "끊지 못했어요"));
          onChange();
        });
      }}
    >
      <Unplug className="size-3.5" />
      연결 끊기
    </Button>
  );
}
