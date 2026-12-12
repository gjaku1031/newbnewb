import type { z } from "zod";

/**
 * 작업 종류 하나의 실행기 쪽. 더하는 법은 docs/JOBS.md
 * In: Worker가 넘긴 input의 모양, S: Claude가 채울 결과의 zod 스키마
 */
export interface RunnerKind<In = unknown, S extends z.ZodType = z.ZodType> {
  /** Claude 한 번에 주는 시간. 한 번에 하나만 돌아 다른 작업이 모두 기다리므로 600까지 */
  timeoutSec: number;
  effort: "low" | "medium" | "high";
  /** 안 적으면 기본 모델 (claude.ts) */
  model?: string;
  /** Claude가 Read로 읽을 수 있는 폴더 하나 (~ 가능). 홈이나 그 위 폴더는 거절된다. 안 적으면 도구가 하나도 없다 */
  readDir?: string;
  system: string;
  schema: S;
  /** 사용자 글은 tag()로 감싸 자료로 넘긴다. 이 함수는 실행기에서 돌아 이 서버의 파일을 읽어 붙여도 된다 */
  prompt: (input: In) => string | Promise<string>;
  /** 스키마로 못 거르는 것(날짜, 범위)을 확인하고 저장할 모양으로 바꾼다. 던지면 format 실패 */
  finish?: (raw: z.infer<S>, input: In) => unknown;
}

/** 종류마다 input과 결과의 모양이 달라, 모아 둘 때는 묻지 않는다 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyRunnerKind = RunnerKind<any, any>;

/** 자료를 감싸는 태그. 글 안에 같은 닫는 태그가 있어도 자료가 거기서 끝난 것처럼 보이지 않게 한다 */
export const tag = (name: string, body: string) => `<${name}>\n${body.replace(new RegExp(`</(?=\\s*${name})`, "gi"), "<\\/")}\n</${name}>`;
