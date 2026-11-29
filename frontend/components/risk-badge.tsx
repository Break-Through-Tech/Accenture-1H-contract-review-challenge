import { cn } from "@/lib/utils";
import { LEVEL_STYLES } from "@/lib/labels";
import type { ContractLevel } from "@/lib/types";

export function RiskBadge({ level, score, className }: { level: ContractLevel; score?: number | null; className?: string }) {
  const s = LEVEL_STYLES[level];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap",
        s.bg,
        s.text,
        className,
      )}
    >
      <span className={cn("size-1.5 rounded-full", s.dot)} aria-hidden />
      {level}
      {score != null && <span className="tabular-nums opacity-80">· {score}/8</span>}
    </span>
  );
}
