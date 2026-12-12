import { sql, type SQL } from "drizzle-orm";

/** DB 시각 (UTC, 밀리초까지). 글자 순서 = 시간 순서라 그대로 비교할 수 있다 */
export const NOW = sql<string>`(strftime('%Y-%m-%d %H:%M:%f', 'now'))`;

/** 지금부터 n초 뒤 (음수면 전) */
export const inSeconds = (n: number): SQL<string> => sql<string>`strftime('%Y-%m-%d %H:%M:%f', 'now', ${`${Math.trunc(n)} seconds`})`;
