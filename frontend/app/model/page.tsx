import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getMetrics } from "@/lib/data";
import { KpiCards, type Kpi } from "@/components/model/kpi-cards";
import { ModelComparison, type ComparisonRow } from "@/components/model/model-comparison";
import { CategoryExplorer } from "@/components/model/category-explorer";
import { ExperimentsTable } from "@/components/model/experiments-table";
import { TrainingCurve, type EpochPoint } from "@/components/model/training-curve";
import { ModelNotes } from "@/components/model/model-notes";
import { mean } from "@/components/model/format";

export const metadata: Metadata = { title: "Model performance" };

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const close = (a: number | null, b: number | null) => a != null && b != null && Math.abs(a - b) < 0.0015;

export default async function Page() {
  const m = await getMetrics();
  const fm = m.finalModel;
  const tfidf = m.baselines.find((b) => /tf-?idf/i.test(b.model)) ?? m.baselines[0] ?? null;
  const per = m.perCategory;

  const testMacro = num(fm.test.macro_f1);
  const testMicro = num(fm.test.micro_f1);
  const categoriesScored = num(fm.test.categories_scored);
  const testContracts = num(fm.testContract.contracts);
  const valContracts = num(fm.validationContract.contracts);
  const fewCount = per.filter((c) => c.fewTestExamples && c.testSupport > 0 && c.finalF1 != null).length;

  const kpis: Kpi[] = [
    {
      label: "Test macro F1 · chunk level",
      value: testMacro,
      context: "Average over clause categories",
      delta: tfidf && testMacro != null ? { value: testMacro - tfidf.testMacroF1, baselineLabel: "TF-IDF", baselineValue: tfidf.testMacroF1 } : null,
    },
    {
      label: "Test micro F1 · chunk level",
      value: testMicro,
      context: "Pooled over every chunk decision",
      delta: tfidf && testMicro != null ? { value: testMicro - tfidf.testMicroF1, baselineLabel: "TF-IDF", baselineValue: tfidf.testMicroF1 } : null,
    },
    {
      label: "Test macro F1 · contract level",
      value: num(fm.testContract.macro_f1),
      context: testContracts != null ? `Category present or absent across ${testContracts} test contracts` : "Category present or absent per contract",
    },
    {
      label: "Validation macro F1 · chunk level",
      value: num(fm.validation.macro_f1),
      context: `Selected checkpoint, epoch ${fm.bestEpoch}`,
    },
  ];

  const tfidfMacroDerived = mean(per.map((c) => c.tfidfF1));
  const finalMacroDerived = mean(per.map((c) => c.finalF1));
  const comparison: ComparisonRow[] = [
    { key: "tfidf", macro: tfidf?.testMacroF1 ?? null, micro: tfidf?.testMicroF1 ?? null, macroDerived: false },
    { key: "roberta", macro: mean(per.map((c) => c.robertaF1)), micro: null, macroDerived: true },
    { key: "legalBert", macro: mean(per.map((c) => c.legalBertF1)), micro: null, macroDerived: true },
    { key: "final", macro: testMacro, micro: testMicro, macroDerived: false },
  ];
  const derivationMatches = close(tfidfMacroDerived, tfidf?.testMacroF1 ?? null) && close(finalMacroDerived, testMacro);

  const epochs: EpochPoint[] = m.epochHistory
    .map((e) => ({
      epoch: e.epoch,
      train_loss: num(e.train_loss),
      val_loss: num(e.val_loss),
      macro_f1: num(e.macro_f1),
      micro_f1: num(e.micro_f1),
    }))
    .filter((e) => typeof e.epoch === "number")
    .sort((a, b) => a.epoch - b.epoch);
  const maxAp = Math.max(...m.epochHistory.map((e) => num(e.macro_ap) ?? -Infinity));
  const bestRow = m.epochHistory.find((e) => e.epoch === fm.bestEpoch);
  const selectedByAp = bestRow != null && num(bestRow.macro_ap) === maxAp;
  const valLosses = epochs.filter((e) => e.val_loss != null);
  const minLossPoint = valLosses.reduce<EpochPoint | null>((lo, e) => (lo == null || e.val_loss! < lo.val_loss! ? e : lo), null);
  const lossRisesBeforeSelection = minLossPoint != null && minLossPoint.epoch < fm.bestEpoch;
  const tunedWithOptuna = /optuna/i.test(fm.run);

  const lossType = typeof fm.loss.type === "string" ? fm.loss.type : null;
  const setup: [string, string][] = [
    ["Base model", fm.baseModel],
    ["Loss", lossType ? `${lossType}${fm.loss.gamma != null ? ` (γ = ${fm.loss.gamma})` : ""}` : "—"],
    ["Learning rate", typeof fm.config.learning_rate === "number" ? fm.config.learning_rate.toExponential(2) : "—"],
    ["Effective batch", String(fm.config.effective_batch_size ?? "—")],
    ["Max length", fm.config.max_length != null ? `${fm.config.max_length} tokens` : "—"],
    ["Epochs (selected)", `${fm.config.num_epochs ?? "—"} (${fm.bestEpoch})`],
    ["Train chunks", fm.trainChunks.toLocaleString("en-US")],
    ["Train time", `${fm.trainMinutes} min · ${fm.device}`],
  ];

  return (
    <>
      <PageHeader
        title="Model performance"
        description={`Clause detector: ${fm.baseModel} fine-tuned with ${lossType ?? "a custom"} loss${tunedWithOptuna ? ", hyperparameters tuned with Optuna" : ""}, across ${per.length} CUAD categories.`}
      />
      <div className="mx-auto w-full max-w-6xl space-y-8 px-4 py-6 sm:px-6">
        <section aria-labelledby="kpi-heading" className="space-y-3">
          <h2 id="kpi-heading" className="sr-only">
            Headline metrics
          </h2>
          <KpiCards items={kpis} />
          {valContracts != null && (
            <p className="text-xs text-muted-foreground">
              Final run <span className="font-mono">{fm.run}</span>. Validation contract-level macro F1 is{" "}
              <span className="tabular-nums">{num(fm.validationContract.macro_f1)?.toFixed(3) ?? "—"}</span> over {valContracts}{" "}
              validation contracts.
            </p>
          )}
        </section>

        <Card>
          <CardHeader>
            <CardTitle>Baselines vs final model</CardTitle>
            <CardDescription>The final model in ink, earlier models in grey.</CardDescription>
          </CardHeader>
          <CardContent>
            <ModelComparison rows={comparison} categoriesScored={categoriesScored} derivationMatches={derivationMatches} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>F1 by clause category</CardTitle>
            <CardDescription>
              Each row is one of the {per.length} categories. Dots show each model’s test F1 on a 0–1 scale. The line joins TF-IDF
              to the final model.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <CategoryExplorer rows={per} />
          </CardContent>
        </Card>

        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_18rem]">
          <Card>
            <CardHeader>
              <CardTitle>Training curve</CardTitle>
              <CardDescription>
                Final run, validation split. The checkpoint was taken at epoch {fm.bestEpoch}
                {selectedByAp ? ", which had the highest validation macro AP" : ""}.
                {lossRisesBeforeSelection &&
                  ` Validation loss bottoms out at epoch ${minLossPoint.epoch} and then rises while F1 keeps improving, a common pattern as the model grows more confident.`}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <TrainingCurve data={epochs} bestEpoch={fm.bestEpoch} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Training setup</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="space-y-3 text-xs">
                {setup.map(([k, v]) => (
                  <div key={k}>
                    <dt className="text-muted-foreground">{k}</dt>
                    <dd className="font-medium break-words tabular-nums">{v}</dd>
                  </div>
                ))}
              </dl>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Experiments</CardTitle>
            <CardDescription>
              {m.experiments.length} training runs compared on the validation split. The final run is pinned to the top and the
              rest are sorted by validation macro F1. A dash means the value was not recorded for that run.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ExperimentsTable experiments={m.experiments} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Reading these numbers</CardTitle>
          </CardHeader>
          <CardContent>
            <ModelNotes
              threshold={m.riskRun.threshold}
              maxLength={num(fm.config.max_length)}
              testContracts={testContracts}
              demoContracts={m.riskRun.contracts}
              demoSplit={m.riskRun.split}
              categoriesScored={categoriesScored}
              totalCategories={per.length}
              fewCount={fewCount}
            />
          </CardContent>
        </Card>
      </div>
    </>
  );
}
