import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { AnalyzeWorkbench } from "@/components/analyze/analyze-workbench";

export const metadata: Metadata = { title: "Analyze contracts" };

export default function Page() {
  return (
    <>
      <PageHeader
        title="Analyze contracts"
        description="Upload new contracts for Legal-BERT clause detection and provisional four-signal risk triage."
      />
      <AnalyzeWorkbench />
    </>
  );
}
