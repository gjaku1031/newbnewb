import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

/** 초대 명령: 권한을 분명히 적지 않으면 DB에 손대기 전에 멈춘다 (npx를 가짜로 바꿔 무엇을 실행하려 했는지 본다) */

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "newb-invite-"));
  writeFileSync(join(dir, "npx"), `#!/bin/sh\necho "$@" >> "${dir}/ran"\n`);
  chmodSync(join(dir, "npx"), 0o755);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function invite(...args: string[]) {
  const r = spawnSync(process.execPath, [resolve("scripts/cf-invite.mjs"), ...args], { encoding: "utf8", env: { ...process.env, PATH: `${dir}:/usr/bin:/bin`, APP_ORIGIN: "https://newb.example" } });
  const ran = join(dir, "ran");
  return { status: r.status, out: r.stdout, err: r.stderr, ran: existsSync(ran) ? readFileSync(ran, "utf8") : null };
}

// npm run cf:invite --role=study → 인자 없음, npm run cf:invite --role study → "study"만
it.each([[[]], [["--remote"]], [["study"]], [["--remote", "study"]], [["--role"]], [["--role", "admin"]], [["--role="]], [["--role", "study", "owner"]]])("%j → 멈춘다", (args) => {
  const r = invite(...args);
  expect(r.status).not.toBe(0);
  expect(r.ran).toBeNull();
  expect(r.out).not.toContain("invite=");
});

it.each(["owner", "study"])("%s를 적으면 그 권한으로 만든다", (role) => {
  for (const args of [["--role", role], [`--role=${role}`, "--remote"]]) {
    const r = invite(...args);
    expect(r.status, r.err).toBe(0);
    expect(r.ran).toContain(`'${role}'`);
    expect(r.out).toContain(`권한: ${role}`);
  }
});
