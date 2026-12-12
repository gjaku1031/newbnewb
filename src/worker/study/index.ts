import type { Ctx, SessionUser } from "../context";
import { HttpError } from "../http";

/**
 * 공부 모듈의 API (/api/study/*) — 여기부터 공부 모듈이 채운다.
 *
 * 부르기 전에 로그인, 권한(owner 또는 study), 바꾸는 요청의 출처 확인이 끝나 있다.
 * path는 "study/" 뒤의 글자이고(예: "sessions/abc"), user.role로 누구인지 알 수 있다.
 * 돌려줄 값은 ../http의 json(), 거절은 HttpError, 입력 검증은 zod(틀리면 저절로 400).
 */
export async function studyApi(c: Ctx, path: string, user: SessionUser): Promise<Response> {
  void [c, path, user];
  throw new HttpError(404, "없는 주소예요");
}
