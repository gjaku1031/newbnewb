import { z } from "zod";

/** 회차-영역-번호 (24-06-06) */
export const QuestionId = z.string().regex(/^\d{2}-\d{2}-\d{2}$/);
