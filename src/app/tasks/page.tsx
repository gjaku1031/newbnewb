import type { Metadata } from "next";
import { WorkView } from "@/components/calendar/WorkView";

export const metadata: Metadata = { title: "업무 · newb" };

export default function TasksPage() {
  return <WorkView />;
}
