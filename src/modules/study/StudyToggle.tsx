"use client";

import { ModeToggle } from "@/components/ModeToggle";
import { unwind } from "./nav";

/** 공부 화면 오른쪽 위의 일 / 공부 전환. 떠날 때 공부 안에서 쌓인 뒤로 가기를 걷는다 */
export const StudyToggle = () => <ModeToggle before={unwind} />;
