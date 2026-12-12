import { sql, type SQL } from "drizzle-orm";

/** DB 시각 (UTC, 밀리초까지). 글자 순서 = 시간 순서라 그대로 비교할 수 있다 */
export const NOW_SQL = "(strftime('%Y-%m-%d %H:%M:%f', 'now'))";
export const NOW = sql<string>`${sql.raw(NOW_SQL)}`;

/** 지금부터 n초 뒤 (음수면 전) */
export const inSeconds = (n: number): SQL<string> => sql<string>`strftime('%Y-%m-%d %H:%M:%f', 'now', ${`${Math.trunc(n)} seconds`})`;

/** 직접 쓰는 SQL용 inSeconds (n은 코드에 적힌 상수만 — 글자로 그대로 들어간다) */
export const inSecondsSql = (n: number) => `strftime('%Y-%m-%d %H:%M:%f', 'now', '${Math.trunc(n)} seconds')`;
