import type { Role } from "./role";

/** 설정 화면이 따로 불러오는 값 (GET /api/settings). 시각은 UTC "YYYY-MM-DD HH:mm:ss" */
export interface SettingsDetails {
  passkeys: {
    id: string;
    name: string;
    createdAt: string;
    lastUsedAt: string | null;
    backedUp: boolean;
    role: Role;
    /** 지금 로그인에 쓴 것 */
    current: boolean;
  }[];
}
