import { desc } from "drizzle-orm";
import type { SettingsDetails } from "@/lib/settingsDetails";
import type { WorkspaceSnapshot } from "@/lib/workspace";
import type { SessionUser } from "../context";
import type { Db } from "../db/client";
import { passkeys, userSettings } from "../db/schema";

/** 설정 화면에만 필요한 값 (로그인 기기) */
export async function settingsDetails(db: Db, user: SessionUser): Promise<SettingsDetails> {
  const keys = await db
    .select({ id: passkeys.id, name: passkeys.name, createdAt: passkeys.createdAt, lastUsedAt: passkeys.lastUsedAt, backedUp: passkeys.backedUp, role: passkeys.role })
    .from(passkeys)
    .orderBy(desc(passkeys.createdAt));
  return { passkeys: keys.map((k) => ({ ...k, current: k.id === user.passkeyId })) };
}

export async function saveSettings(db: Db, { readTime }: WorkspaceSnapshot["settings"]) {
  await db.insert(userSettings).values({ id: 1, readTime }).onConflictDoUpdate({ target: userSettings.id, set: { readTime } });
}
