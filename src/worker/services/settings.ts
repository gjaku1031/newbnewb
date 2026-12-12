import { count, desc, eq, gt, max, sql, sum } from "drizzle-orm";
import type { SettingsDetails } from "@/lib/settingsDetails";
import type { WorkspaceSnapshot } from "@/lib/workspace";
import type { SessionUser } from "../context";
import type { Db } from "../db/client";
import { oauthClients, oauthTokens, passkeys, sources, userSettings } from "../db/schema";
import { NOW } from "../db/time";
import type { Env } from "../env";

const DEFAULT_MODEL = "claude-opus-5-5";

/** 살아 있는 Claude Desktop 연결별 이름·연결 시각·마지막 사용 */
const connectionQuery = (db: Db) =>
  db
    .select({
      grantId: oauthTokens.grantId,
      clientName: oauthClients.name,
      connectedAt: sql<string>`min(${oauthTokens.createdAt})`,
      lastUsedAt: max(oauthTokens.lastUsedAt),
    })
    .from(oauthTokens)
    .innerJoin(oauthClients, eq(oauthClients.id, oauthTokens.clientId))
    .where(gt(oauthTokens.expiresAt, NOW))
    .groupBy(oauthTokens.grantId, oauthClients.name)
    .orderBy(desc(max(oauthTokens.lastUsedAt)));

/** 설정 화면에만 필요한 값 (로그인 기기, Claude 연결, 원본 용량) */
export async function settingsDetails(db: Db, env: Env, user: SessionUser): Promise<SettingsDetails> {
  const [keys, connections, [usage]] = await db.batch([
    db
      .select({ id: passkeys.id, name: passkeys.name, createdAt: passkeys.createdAt, lastUsedAt: passkeys.lastUsedAt, backedUp: passkeys.backedUp, role: passkeys.role })
      .from(passkeys)
      .orderBy(desc(passkeys.createdAt)),
    connectionQuery(db),
    db.select({ count: count(), bytes: sum(sources.sizeBytes) }).from(sources),
  ]);
  return {
    mcpUrl: `${new URL(env.APP_ORIGIN).origin}/api/mcp`,
    passkeys: keys.map((k) => ({ ...k, current: k.id === user.passkeyId })),
    connections,
    // 이 구역이 말하는 일(위키 반영·브리핑 등)은 아직 옮기지 않았다. API 키는 말풍선 챗봇만 쓴다
    claude: { enabled: false, model: env.CLAUDE_MODEL || DEFAULT_MODEL },
    sources: { count: usage.count, bytes: Number(usage.bytes ?? 0) },
  };
}

/** 대시보드 알림 설정 (아침 브리핑 시각·요일) */
export async function saveSettings(db: Db, s: WorkspaceSnapshot["settings"]) {
  const set = { morningTime: s.morningTime, days: [...new Set(s.days)].sort() };
  await db.insert(userSettings).values({ id: 1, ...set }).onConflictDoUpdate({ target: userSettings.id, set });
}
