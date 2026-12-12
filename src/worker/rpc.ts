import type { Item } from "@/lib/types";
import * as v from "@/server/validation";
import type { Ctx, SessionUser } from "./context";
import { HttpError } from "./http";
import * as auth from "./services/auth";
import * as items from "./services/items";

/**
 * 화면의 저장·삭제 (POST /api/rpc/<이름>, 본문은 인자 배열).
 * 예전 서버 액션과 이름·인자가 같다. 로그인 확인은 부르기 전에 끝나 있고, 들어온 값은 여기서 모두 검증한다.
 */
type Handler = (c: Ctx, args: unknown[], user: SessionUser) => Promise<unknown>;

const handlers: Record<string, Handler> = {
  saveItem: (c, [item]) => items.saveItem(c.db, v.ItemInput.parse(item) as Item),
  deleteItem: (c, [id]) => items.deleteItem(c.db, v.Id.parse(id)),
  addTag: (c, [tag]) => items.addTag(c.db, v.TagInput.parse(tag)),
  removeTag: (c, [id]) => items.removeTag(c.db, v.Id.parse(id)),
  removePasskey: async (c, [id], user) => {
    try {
      await auth.deletePasskey(c.db, v.PasskeyId.parse(id), user.passkeyId);
      return { ok: true, data: null };
    } catch (error) {
      if (error instanceof auth.AuthError) return { ok: false, error: error.message };
      throw error;
    }
  },
};

/** 시험이 모든 이름을 불러 보는 데 쓴다 */
export const RPC_NAMES = Object.keys(handlers);

export async function callRpc(c: Ctx, name: string, args: unknown, user: SessionUser) {
  // 2단계에서 옮길 기능도 여기로 온다 — 성공한 척하지 않고 분명히 실패시킨다
  if (!Object.hasOwn(handlers, name)) throw new HttpError(501, "아직 옮기지 않은 기능이에요");
  if (!Array.isArray(args)) throw new HttpError(400, "요청 형식이 올바르지 않아요");
  return handlers[name](c, args, user);
}
