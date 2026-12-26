import { afterAll, beforeAll, expect, it } from "vitest";
import type { WorkspaceSnapshot } from "@/lib/workspace";
import type { Db } from "@/worker/db/client";
import { saveSettings } from "@/worker/services/settings";
import { loadWorkspace } from "@/worker/services/workspace";
import { testDb } from "./d1";

let db: Db;
let close: () => Promise<void>;
beforeAll(async () => void ({ db, close } = await testDb()));
afterAll(() => close());

it("설정은 한 줄로 저장된다", async () => {
  await saveSettings(db, { readTime: "07:30" });
  await saveSettings(db, { readTime: "09:00" });
  expect((JSON.parse(await loadWorkspace(db.$client)) as WorkspaceSnapshot).settings).toEqual({ readTime: "09:00" });
});
