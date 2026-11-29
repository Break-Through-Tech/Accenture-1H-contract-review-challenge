import Link from "next/link";
import { ArrowRight, Info } from "lucide-react";
import { BUCKETS, SIGNAL_LABELS } from "@/lib/labels";
import { SIGNALS } from "@/lib/types";

export function HowToRead() {
  return (
    <aside
      aria-labelledby="how-to-read-heading"
      className="flex flex-col gap-3 rounded-xl border border-dashed bg-muted/40 px-4 py-3 text-sm sm:flex-row sm:items-center sm:gap-4"
    >
      <Info className="hidden size-4 shrink-0 text-primary sm:block" aria-hidden />
      <div className="min-w-0 flex-1 space-y-0.5">
        <h2 id="how-to-read-heading" className="font-medium">
          How to read this
        </h2>
        <p className="text-muted-foreground">
          Each clause gets four signals ({SIGNALS.map((s) => SIGNAL_LABELS[s].label.toLowerCase()).join(", ")}), each
          0–2, for a total of 0–8: <span className="font-medium text-foreground tabular-nums">{BUCKETS}</span>. A
          contract&apos;s score comes from its findings eligible for primary triage; with none, it is marked Review
          Required. Categories the model did not detect are listed as{" "}
          <span className="font-medium text-foreground">Not detected — review</span>, never as a penalty.
        </p>
      </div>
      <Link
        href="/methodology"
        className="inline-flex shrink-0 items-center gap-1 self-start rounded-md text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none sm:self-center"
      >
        Methodology
        <ArrowRight className="size-3.5" aria-hidden />
      </Link>
    </aside>
  );
}
