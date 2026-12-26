/** 다른 기기에서 바뀐 것을 바로 알기: 화면(components/workspace/live.ts)과 서버(worker/live.ts)가 함께 쓰는 것 */
export const PING = "ping";
export const PONG = "pong";
/** 저장하는 요청에 붙이는 이 화면의 번호. 자기가 바꾼 것은 자기에게 알리지 않는다 */
export const SCREEN_HEADER = "X-Newb-Screen";
export const isScreen = (v: string | null): v is string => !!v && /^[A-Za-z0-9-]{8,64}$/.test(v);
