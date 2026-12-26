import type { Metadata } from "next";
import { AlertsView } from "@/components/alert/AlertsView";

export const metadata: Metadata = { title: "알림 · newb" };

export default function AlertsPage() {
  return <AlertsView />;
}
