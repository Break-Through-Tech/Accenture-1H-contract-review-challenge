import { cn } from "cn";
import type { Experiment } from "@/lib/types";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { fmtScore } from "./format";

const LOSS_LABELS: Record<string, string> = { focal: "Focal", asl: "Asymmetric", weighted_bce: "Weighted BCE" };

const shortModel = (m: string | null) => (m ? (m.split("/").pop() ?? m) : "—");

export function ExperimentsTable({ experiments }: { experiments: Experiment[] }) {
  if (!experiments.length) {
    return <p className="py-6 text-center text-sm text-muted-foreground">No experiment runs were exported.</p>;
  }
  const rows = [...experiments].sort((a, b) => {
    if (a.final !== b.final) return a.final ? -1 : 1;
    return (b.valMacroF1 ?? -1) - (a.valMacroF1 ?? -1);
  });
  return (
    <div className="overflow-x-auto rounded-lg border">
      <Table className="text-xs">
        <TableHeader>
          <TableRow className="bg-muted/30 hover:bg-muted/30">
            <TableHead>Run</TableHead>
            <TableHead>Base model</TableHead>
            <TableHead>Loss</TableHead>
            <TableHead className="text-right">Best epoch</TableHead>
            <TableHead className="text-right">Val macro AP</TableHead>
            <TableHead className="text-right">Val macro F1</TableHead>
            <TableHead className="text-right">Val micro F1</TableHead>
            <TableHead className="text-right">Val contract macro F1</TableHead>
            <TableHead className="text-right">Train min</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((e) => (
            <TableRow
              key={e.run}
              className={cn(e.final && "bg-primary/5 hover:bg-primary/10")}
              aria-current={e.final ? "true" : undefined}
            >
              <TableCell className={cn("font-mono text-[11px]", e.final && "border-l-2 border-l-primary font-medium")}>
                <span className="inline-flex items-center gap-2">
                  {e.run}
                  {e.final && <Badge className="h-4 px-1.5 text-[10px]">Final</Badge>}
                </span>
              </TableCell>
              <TableCell className="text-muted-foreground">{shortModel(e.model)}</TableCell>
              <TableCell>{e.loss ? (LOSS_LABELS[e.loss] ?? e.loss) : "—"}</TableCell>
              <TableCell className="text-right tabular-nums">{e.bestEpoch ?? "—"}</TableCell>
              <TableCell className="text-right tabular-nums">{fmtScore(e.valMacroAp)}</TableCell>
              <TableCell className="text-right tabular-nums">{fmtScore(e.valMacroF1)}</TableCell>
              <TableCell className="text-right tabular-nums">{fmtScore(e.valMicroF1)}</TableCell>
              <TableCell className="text-right tabular-nums">{fmtScore(e.valContractMacroF1)}</TableCell>
              <TableCell className="text-right tabular-nums">{e.trainMinutes != null ? e.trainMinutes.toFixed(1) : "—"}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
