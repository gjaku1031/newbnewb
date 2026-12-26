/*
 * 공부 화면을 인터넷 없이도 열게 한다 (시험장). '이것만 봐'를 한 번 연 기기에만 깔린다 (src/modules/study/offline.ts).
 * 늘 인터넷이 먼저이고, 안 될 때만 마지막으로 받은 것을 준다. 그래서 새로 배포해도 옛 화면이 남지 않는다.
 */
const CACHE = "study-1";
const DATA = ["/api/auth/me", "/api/study/overview", "/api/study/lastday"];
/* 다른 시험(?exam=1)의 것은 받아 두지 않는다. 주소가 같아 사회복지사 것을 덮는다 */
/** 신호가 약한 곳에서 오래 기다리지 않게 */
const WAIT_MS = 5000;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

const keep = async (request, response) => {
  // 로그아웃했으면 받아 둔 것을 모두 지운다
  if (response.status === 401) await caches.delete(CACHE);
  else if (response.ok) await (await caches.open(CACHE)).put(request, response.clone());
  return response;
};

async function newest(request, key) {
  const online = fetch(request).then((response) => keep(key, response));
  const old = await (await caches.open(CACHE)).match(key);
  if (!old) return online;
  return Promise.race([online.catch(() => old), new Promise((done) => setTimeout(done, WAIT_MS, old))]);
}

self.addEventListener("fetch", (e) => {
  const { request } = e;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== location.origin) return;
  if (request.mode === "navigate") {
    if (url.pathname === "/study") e.respondWith(newest(request, "/study"));
  } else if (DATA.includes(url.pathname) && !url.search) e.respondWith(newest(request, url.pathname));
  else if (url.pathname.startsWith("/_next/static/")) e.respondWith(caches.match(request).then((old) => old ?? fetch(request).then((response) => keep(request, response))));
});

/** 이미 열린 화면이 쓰는 파일을 받아 두고 다 되면 알린다 */
self.addEventListener("message", (e) => {
  const save = async () => {
    const cache = await caches.open(CACHE);
    // 배포 뒤 안 쓰게 된 파일은 지운다
    for (const { url } of await cache.keys()) if (url.includes("/_next/static/") && !e.data.files.includes(url)) await cache.delete(url);
    const missing = [];
    for (const url of e.data.files) if (!(await cache.match(url))) missing.push(url);
    await cache.addAll([...missing, "/study", ...DATA]);
    e.ports[0].postMessage(true);
  };
  e.waitUntil(save().catch(() => e.ports[0].postMessage(false)));
});
