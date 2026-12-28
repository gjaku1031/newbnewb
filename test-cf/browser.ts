import { test as base, type Page } from "@playwright/test";
import { setTimeout as sleep } from "node:timers/promises";

export * from "@playwright/test";

/**
 * 방문 기록이 가라앉을 때까지. 시트를 열고 닫으면 기록은 화면보다 조금 늦게 바뀐다 (src/lib/trail.ts).
 * 사람은 그사이에 뒤로 가거나 새로 고칠 수 없지만, 시험은 빠른 기계에서 할 수 있다.
 */
async function calm(page: Page) {
  let last = "";
  for (let same = 0; same < 3; await sleep(50)) {
    // 화면이 넘어가는 중이면 읽지 못한다
    const now = await page.evaluate(() => JSON.stringify([history.length, history.state, location.href])).catch(() => "");
    same = now && now === last ? same + 1 : 0;
    last = now;
  }
}

/** 화면을 옮기기 전에 늘 가라앉기를 기다린다 */
function steady(page: Page) {
  for (const name of ["goBack", "goForward", "goto", "reload"] as const) {
    const move = page[name].bind(page) as (...args: unknown[]) => Promise<unknown>;
    Object.assign(page, { [name]: async (...args: unknown[]) => (await calm(page), move(...args)) });
  }
}

export const test = base.extend({
  context: async ({ context }, run) => {
    context.on("page", steady);
    await run(context);
  },
});

/** 서버의 답을 바꾸어 돌려준다. 로그인 전의 401 같은 것은 그대로 둔다. 받는 중에 화면이 떠났으면 돌려줄 곳이 없다 */
export const alter = <T extends object>(page: Page, url: string, change: (body: T) => object) =>
  page.route(url, async (route) => {
    try {
      const response = await route.fetch();
      await route.fulfill(response.ok() ? { response, json: change(await response.json()) } : { response });
    } catch {
      await route.abort().catch(() => {});
    }
  });
