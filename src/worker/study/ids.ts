import { z } from "zod";

/** 회차-영역-번호 (24-06-06)나 올린 시험의 x시험-과목-단원-번호 (x1-2-3-15) */
export const QuestionId = z.string().regex(/^(\d{2}-\d{2}-\d{2}|x\d{1,2}-\d{1,2}-\d{1,2}-\d{1,4})$/);
