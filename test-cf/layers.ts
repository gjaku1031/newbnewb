import type { Page } from "@playwright/test";

/**
 * 시트가 뜨거나 닫힌 뒤 방문 기록의 칸까지 맞춰지기를 기다린다 (src/lib/trail.ts).
 * 기록은 화면보다 조금 늦게 바뀐다. 사람은 그사이에 뒤로 가거나 새로 고칠 수 없지만 시험은 할 수 있다.
 */
export const settled = (page: Page, open: boolean) => page.waitForFunction((want) => !!(history.state as { layer?: string } | null)?.layer === want, open);
