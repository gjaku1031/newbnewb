import type { Env } from "./env";

/**
 * 정적 화면. 파일이 있는 주소는 Cloudflare가 이 Worker를 부르지 않고 바로 준다.
 * 여기에는 파일이 없는 주소만 온다 — 문서·질문 상세처럼 빌드할 때 주소를 모르는 화면.
 * 그런 화면은 빈 껍데기(/wiki/_ , /questions/_)를 주고, 내용은 로그인한 브라우저가 API로 받아 그린다.
 */
const SHELLS = [
  { prefix: "/wiki/", id: /^[a-z0-9][a-z0-9-]{0,127}$/ },
  { prefix: "/questions/", id: /^[A-Za-z0-9_-]{1,64}$/ },
];

/** /wiki/abc → /wiki/_ , /wiki/abc.txt → /wiki/_.txt , /wiki/abc/__next….txt → /wiki/_/__next….txt */
export function shellPath(pathname: string): string | undefined {
  for (const { prefix, id } of SHELLS) {
    if (!pathname.startsWith(prefix)) continue;
    const rest = pathname.slice(prefix.length);
    const [, name, tail] = /^([^/.]+)(\.txt|\/__next\.[\w$.-]+\.txt)?$/.exec(rest) ?? [];
    if (name && id.test(name)) return `${prefix}_${tail ?? ""}`;
  }
  return undefined;
}

export async function page(request: Request, env: Env): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 405 });
  const url = new URL(request.url);

  // 예전 항목 상세 주소 → 항목 사이드 패널
  const item = /^\/items\/([A-Za-z0-9_-]{1,64})$/.exec(url.pathname);
  if (item) return new Response(null, { status: 302, headers: { Location: `/tasks?item=${item[1]}` } });

  const asset = (path: string) =>
    env.ASSETS.fetch(new URL(path, url.origin).toString(), { method: request.method, headers: [...request.headers] }) as unknown as Promise<Response>;
  const shell = shellPath(url.pathname);
  if (shell) return asset(shell);
  const notFound = await asset("/404");
  return new Response(notFound.body, { status: 404, headers: notFound.headers });
}
