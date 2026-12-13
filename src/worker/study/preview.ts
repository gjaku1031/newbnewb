import type Anthropic from "@anthropic-ai/sdk";
import { PREVIEW_TOOL } from "@/lib/chat";

/**
 * 챗봇의 답을 노트나 해설에 넣을 글로 다듬어 미리보기로 보이는 도구. 부르면 답이 거기서 끝나고 화면이 미리보기를 그린다.
 * 서버에는 이것을 실행하는 곳이 없다: 저장은 사용자가 '넣기'를 눌러 /api/study/adds를 부를 때만 된다.
 */
export const ADD_TOOL: Anthropic.Beta.BetaTool = {
  name: PREVIEW_TOOL,
  description:
    "정리 노트나 문제 해설에 더할 설명을 다듬어 사용자에게 미리보기로 보인다. 저장하지는 않는다. 사용자가 노트나 해설에 넣어 달라고 직접 말했을 때만 쓴다. 한 번에 하나만 만든다.",
  input_schema: {
    type: "object",
    properties: {
      place: { type: "string", description: "어느 줄 아래에 넣을지. 노트면 줄 앞의 번호(예: l5), 문제면 그 선택지의 번호(예: 3). 한 줄이나 한 선택지에 딸린 설명이 아니면 '끝'" },
      text: { type: "string", description: "넣을 글. 두세 문장, 200자 안팎. 꾸밈 기호 없이 글로만" },
    },
    required: ["place", "text"],
    additionalProperties: false,
  },
};
