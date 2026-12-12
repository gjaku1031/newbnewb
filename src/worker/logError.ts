/**
 * Cloudflare 기록에 남길 오류 설명. 사용자가 쓴 글은 넣지 않는다.
 *
 * drizzle의 오류 글에는 저장하려던 값이 params로 통째로 들어 있고, JSON 오류 글에는 원문 조각이 들어 있다.
 * 그래서 글을 그대로 쓰는 것은 DB가 낸 오류(값은 따로 넘겨 들어가지 않는다)뿐이고, 나머지는 이름과 코드 위치만 남긴다.
 */
export function describeError(error: unknown): string {
  const chain: Error[] = [];
  for (let e = error; e instanceof Error && chain.length < 5; e = e.cause) chain.push(e);
  if (!chain.length) return `오류가 아닌 값 (${typeof error})`;
  const names = chain.map((e) => {
    // "D1_ERROR: UNIQUE constraint failed: tags.id: SQLITE_CONSTRAINT" — 첫 줄만
    const db = /^D1_[A-Z_]+: [^\n]*/.exec(e.message)?.[0];
    return db ? db.slice(0, 300) : e.name;
  });
  const at = (chain[0].stack ?? "").split("\n").filter((l) => /^\s+at /.test(l)).slice(0, 6);
  return [names.join(" ← "), ...at].join("\n");
}
