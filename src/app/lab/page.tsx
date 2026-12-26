import type { Metadata } from "next";
import { SafetyLab } from "@/components/SafetyLab";

export const metadata: Metadata = { title: "Safety lab", description: "Run real attacks against Twiggy's live MCP server and watch what it does." };
export default function Page() {
  return <SafetyLab />;
}
