"use client";

/** 지금 화면을 이 기기에 받아 둔다. 다 받았으면 true (public/study-sw.js) */
export async function saveOffline(): Promise<boolean> {
  if (!("serviceWorker" in navigator)) return false;
  try {
    // 홈 화면에서 연 앱도 같은 저장소를 쓴다. 브라우저가 멋대로 지우지 않게 부탁해 둔다
    void navigator.storage?.persist?.();
    await navigator.serviceWorker.register("/study-sw.js", { scope: "/study" });
    const { active } = await navigator.serviceWorker.ready;
    const files = performance
      .getEntriesByType("resource")
      .map((e) => e.name)
      .filter((name) => name.startsWith(`${location.origin}/_next/static/`));
    return await new Promise((done) => {
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = (e) => done(e.data === true);
      setTimeout(done, 30_000, false);
      active!.postMessage({ files: [...new Set(files)] }, [port2]);
    });
  } catch {
    return false;
  }
}
