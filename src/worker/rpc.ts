import { z } from "zod";
import type { Caution, Item } from "@/lib/types";
import * as v from "@/server/validation";
import type { Ctx, SessionUser } from "./context";
import { HttpError } from "./http";
import * as auth from "./services/auth";
import * as cautions from "./services/cautions";
import * as items from "./services/items";
import * as memos from "./services/memos";
import * as records from "./services/records";
import { saveSettings } from "./services/settings";
import * as sources from "./services/sources";
import * as wiki from "./services/wiki";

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

  applyRevision: (c, [id]) => wiki.applyRevision(c.db, v.RevisionId.parse(id)),
  cancelRevision: (c, [id]) => wiki.cancelRevision(c.db, v.RevisionId.parse(id)),
  addComment: (c, [comment]) => wiki.addComment(c.db, v.CommentInput.parse(comment)),
  updateComment: (c, [id, text]) => wiki.updateComment(c.db, v.Id.parse(id), v.CommentText.parse(text)),
  deleteComment: (c, [id]) => wiki.deleteComment(c.db, v.Id.parse(id)),
  markReviewed: (c, [slug]) => wiki.markReviewed(c.db, v.Slug.parse(slug)),
  setReview: (c, [slug, review]) => wiki.setReview(c.db, v.Slug.parse(slug), v.ReviewInput.parse(review)),

  addMemo: (c, [memo]) => memos.addMemo(c.db, v.MemoInput.parse(memo)),
  retryMemo: (c, [id]) => memos.retryMemo(c.db, v.Id.parse(id)),
  deleteMemo: (c, [id]) => memos.deleteMemo(c.db, v.Id.parse(id)),

  addSourceText: (c, [id, part, text]) => sources.addSourceText(c.db, v.Id.parse(id), v.SourcePart.parse(part), v.SourceTextPart.parse(text)),
  addSource: (c, [source]) => sources.addSource(c.db, v.SourceInput.parse(source)),

  setQuestionFeedback: (c, [id, feedback]) => records.setQuestionFeedback(c.db, v.Id.parse(id), v.Feedback.parse(feedback)),
  answerMissing: (c, [id, index, answer]) => records.answerMissing(c.db, v.Id.parse(id), v.MissingIndex.parse(index), v.AnswerText.parse(answer)),
  applyReschedule: (c, [id, accepted]) => records.applyReschedule(c.db, v.Id.parse(id), v.AcceptedIds.parse(accepted)),

  saveCaution: (c, [caution]) => cautions.saveCaution(c.db, v.CautionInput.parse(caution) as Caution),
  deleteCaution: (c, [id]) => cautions.deleteCaution(c.db, v.Id.parse(id)),
  reviewCaution: (c, [id]) => cautions.reviewCaution(c.db, v.Id.parse(id)),
  setCautionArchived: (c, [id, archived]) => cautions.setCautionArchived(c.db, v.Id.parse(id), z.boolean().parse(archived)),

  saveDashboardSettings: (c, [settings]) => saveSettings(c.db, v.SettingsInput.parse(settings)),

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
