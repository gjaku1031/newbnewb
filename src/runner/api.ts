import type { ClaimedJob, ClaimRequest, JobReport } from "@/lib/jobs";

/** 서버에 닿지 못했거나 서버가 받지 않음. status 0: 연결 실패 */
export class ApiError extends Error {
  constructor(readonly status: number) {
    super(`서버 응답 ${status || "없음"}`);
  }
  /** 잠시 뒤 그대로 다시 보낼 만한지 */
  get temporary() {
    return this.status === 0 || this.status === 429 || this.status >= 500;
  }
}

export interface Api {
  claim(body: ClaimRequest): Promise<ClaimedJob | null>;
  report(id: string, body: JobReport): Promise<void>;
}

export function connect(url: string, token: string): Api {
  const { origin, protocol, hostname } = new URL(url);
  // 토큰을 평문으로 보내지 않는다
  if (protocol !== "https:" && hostname !== "localhost" && hostname !== "127.0.0.1") throw new Error("NEWB_URL은 https여야 해요");
  const post = async (path: string, body: unknown) => {
    let res: Response;
    let text: string;
    try {
      res = await fetch(`${origin}/api/runner/${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
        // 다른 곳으로 보내져도 토큰을 들고 따라가지 않는다
        redirect: "error",
        signal: AbortSignal.timeout(30_000),
      });
      text = await res.text();
    } catch {
      throw new ApiError(0);
    }
    if (!res.ok) throw new ApiError(res.status);
    return text;
  };
  return {
    claim: async (body) => {
      const text = await post("claim", body);
      return text ? (JSON.parse(text) as ClaimedJob) : null;
    },
    report: async (id, body) => void (await post(`jobs/${id}`, body)),
  };
}
