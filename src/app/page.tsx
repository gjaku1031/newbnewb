"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** 첫 주소는 업무 화면으로 */
export default function HomePage() {
  const router = useRouter();
  useEffect(() => router.replace(`/tasks${window.location.search}`), [router]);
  return null;
}
