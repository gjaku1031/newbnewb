/**
 * 로그인한 사람의 권한. Passkey에 붙고, 그 Passkey를 만든 초대 링크가 정한다.
 * - owner: newb의 주인. 모두 쓸 수 있다
 * - study: 공부 모듈만 (/study, /api/study/*). 회사 문서·메모·할 일·질문·설정은 서버가 막는다
 */
export const ROLES = ["owner", "study"] as const;
export type Role = (typeof ROLES)[number];
export const isRole = (v: unknown): v is Role => ROLES.includes(v as Role);
