"""Build the static JSON bundle the frontend reads from public/data/.

Inputs come from a checkout of the `feat/risk-scoring` branch (which carries the
risk_scoring package, the final-model results, and data/) plus one output folder
of `python -m risk_scoring.run --validation`. Nothing here re-scores or re-buckets
risk: every number is copied from those files.

    python -I frontend/scripts/export_data.py \
        --repo PATH_TO_RISK_SCORING_CHECKOUT \
        --run PATH_TO_RISK_RUN_OUTPUT \
        --out frontend/public/data --commit $(git rev-parse origin/feat/risk-scoring)
"""
import argparse
import hashlib
import json
import re
from pathlib import Path

import numpy as np
import pandas as pd

FINAL_RUN = 'legal-bert-focal-optuna'
SIGNALS = ['severity', 'scope', 'imbalance', 'exposure']


def slugify(title):
    slug = re.sub(r'[^a-z0-9]+', '-', title.lower()).strip('-')
    return f"{slug[:60].rstrip('-')}-{hashlib.sha1(title.encode()).hexdigest()[:6]}"


def display_parts(title):
    company = re.split(r'[_\-]|\s-\s', title, maxsplit=1)[0].strip()
    company = re.sub(r'(INC|CORP|CO|LTD|PLC|LLC|LP|GROUP|HOLDINGS)$', r' \1', company) if company.isupper() else company
    kind = re.split(r'EX-[\d.]+[_\-]?|_', title)[-1].strip(' -_') or title
    kind = re.sub(r'\d+$', '', kind).strip()
    company = company.title() if company.isupper() else re.sub(r'(?<=[a-z])(?=[A-Z])', ' ', company)
    return company, kind.title() if kind.isupper() else kind


def clean(value):
    if isinstance(value, float) and np.isnan(value):
        return None
    if isinstance(value, (np.integer,)):
        return int(value)
    if isinstance(value, (np.floating,)):
        return float(value)
    if isinstance(value, np.bool_):
        return bool(value)
    return value


def finding_record(row):
    full = json.loads(row.finding_json)
    return {
        'index': int(row.finding_index),
        'evidenceId': row.evidence_id,
        'groupId': clean(row.evidence_group_id),
        'category': row.category,
        'start': int(row.char_start),
        'end': int(row.char_end),
        'signals': {s: int(getattr(row, s)) for s in SIGNALS},
        'signalStatus': {s: getattr(row, f'{s}_assessment_status') for s in SIGNALS},
        'signalSources': full.get('signal_sources', {}),
        'startingScores': full.get('starting_scores', {}),
        'total': int(row.risk_total),
        'level': row.risk_level,
        'probability': round(float(row.max_detection_probability), 4),
        'localization': row.localization,
        'needsReview': bool(row.needs_review),
        'reviewReasons': full.get('review_reasons', []),
        'limitations': full.get('limitations', []),
        'ruleMatches': [
            {k: m.get(k) for k in ('rule_id', 'signal', 'status', 'quote', 'explanation',
                                   'starting_score', 'proposed_score', 'final_score',
                                   'char_start', 'char_end')}
            for m in full.get('rule_matches', [])
        ],
        'substantive': bool(full.get('substantive_evidence', False)),
        'usableForScoring': bool(full.get('usable_for_scoring', False)),
        'includedInTriage': bool(row.included_in_triage),
        'eligibleForPrimaryTriage': bool(row.eligible_for_primary_triage),
        'assessmentStatus': row.assessment_status,
    }


def export_contracts(repo, run, out, categories):
    clauses = pd.read_parquet(run / 'clause_risks.parquet')
    contracts = pd.read_csv(run / 'contract_risks.csv')
    flags = pd.read_csv(run / 'coverage_flags.csv')
    profiles = json.loads((repo / 'risk_scoring/config/category_profiles.json').read_text())['profiles']
    cuad = {d['title']: d['paragraphs'][0]['context'] for d in json.loads((repo / 'data/CUADv1.json').read_text())['data']}

    (out / 'contracts').mkdir(parents=True, exist_ok=True)
    index = []
    mismatches = 0
    for c in contracts.itertuples():
        text = cuad[c.contract_id]
        if any(ord(ch) > 0xFFFF for ch in text):
            raise ValueError(f'Non-BMP character in {c.contract_id}: JS offsets would drift')
        rows = clauses[clauses.contract_id == c.contract_id].sort_values('finding_index')
        findings = [finding_record(r) for r in rows.itertuples()]
        for f, r in zip(findings, rows.itertuples()):
            if text[f['start']:f['end']] != r.original_text:
                mismatches += 1
        groups = [
            {
                'id': g['group_id'], 'start': g['char_start'], 'end': g['char_end'],
                'categories': g['categories'], 'level': g['risk_level'], 'score': g['risk_score'],
                'substantive': g['substantive_evidence'], 'findingIndices': g['finding_indices'],
                'highestScoreFindingIndices': g['highest_score_finding_indices'],
            }
            for g in json.loads(c.evidence_groups_json)
        ]
        cflags = flags[flags.contract_id == c.contract_id]
        not_detected = (
            cflags[cflags.flag == 'not_detected_at_threshold']
            .groupby('category').max_detection_probability.max().round(4)
        )
        detected = sorted(set(rows.category))
        not_detected_list = [
            {
                'category': cat,
                'maxProbability': clean(not_detected.get(cat)),
                'mayRequireReview': bool(profiles.get(cat, {}).get('missing_category_review', {}).get('may_require_review_depending_on_context', False)),
                'reviewContext': profiles.get(cat, {}).get('missing_category_review', {}).get('context'),
            }
            for cat in categories if cat not in detected
        ]
        company, kind = display_parts(c.contract_id)
        slug = slugify(c.contract_id)
        triage = {
            'score': clean(c.triage_score),
            'level': c.risk_level,
            'highGroups': int(c.high_groups), 'mediumGroups': int(c.medium_groups), 'lowGroups': int(c.low_groups),
            'groupCount': int(c.evidence_group_count),
            'findingCount': int(c.clause_finding_count),
            'excludedFindingCount': int(c.excluded_finding_count),
            'needsReview': bool(c.needs_review),
            'riskStatus': c.risk_status,
            'assessmentStatus': c.assessment_status,
        }
        summary = {
            'id': slug, 'title': c.contract_id, 'company': company, 'contractType': kind,
            'characters': len(text), 'triage': triage,
            'detectedCategories': detected,
            'notDetectedCount': len(not_detected_list),
            'findingsNeedingReview': int(rows.needs_review.sum()),
            'findingsInTriage': int(rows.included_in_triage.sum()),
            'wordingSupportedSignals': int(sum(
                v == 'wording_rule_supported' for f in findings for v in f['signalStatus'].values()
            )),
        }
        index.append(summary)
        detail = {**summary, 'text': text, 'groups': groups, 'findings': findings, 'notDetected': not_detected_list}
        (out / 'contracts' / f'{slug}.json').write_text(json.dumps(detail, separators=(',', ':')))
    if mismatches:
        raise ValueError(f'{mismatches} findings do not match the CUAD source text at their offsets')
    index.sort(key=lambda s: (s['triage']['score'] is None, -(s['triage']['score'] or 0), -s['triage']['mediumGroups']))
    (out / 'contracts.json').write_text(json.dumps(index, indent=1))
    return clauses, contracts


def export_rubric(repo, out):
    cfg = json.loads((repo / 'risk_scoring/config/category_profiles.json').read_text())
    keep = {k: cfg[k] for k in ('profile_version', 'status', 'advisor_review_status', 'purpose', 'principles',
                                'signal_definitions', 'default_interpretation', 'proposed_total_score_buckets')}
    keep['profiles'] = {
        name: {k: p.get(k) for k in ('initial_scores', 'starting_score_explanation', 'wording_or_context_for_review',
                                      'exceptions_and_qualifications', 'missing_category_review')}
        for name, p in cfg['profiles'].items()
    }
    (out / 'rubric.json').write_text(json.dumps(keep, indent=1))


def per_category_test(repo, categories):
    preds = pd.read_parquet(repo / f'results/training/15ep/{FINAL_RUN}/test_predictions.parquet')
    labels = pd.read_parquet(repo / 'data/processed/test_chunks_labeled.parquet', columns=['title', 'chunk_id', *categories])
    merged = preds.merge(labels, on=['title', 'chunk_id'], suffixes=('_p', ''), validate='one_to_one')
    rows = []
    for cat in categories:
        y = merged[cat].to_numpy().astype(int)
        p = (merged[f'{cat}_p'].to_numpy() >= 0.5).astype(int)
        tp, fp, fn = int((p & y).sum()), int((p & (1 - y)).sum()), int(((1 - p) & y).sum())
        prec = tp / (tp + fp) if tp + fp else 0.0
        rec = tp / (tp + fn) if tp + fn else 0.0
        f1 = 2 * prec * rec / (prec + rec) if prec + rec else 0.0
        rows.append({'category': cat, 'support': int(y.sum()), 'precision': prec, 'recall': rec,
                     'f1': f1 if y.sum() else None})
    return rows


def export_metrics(repo, out, categories, clauses, contracts, run, sha, branch='feat/risk-scoring'):
    res = repo / 'results'
    summary = json.loads((res / f'training/15ep/{FINAL_RUN}/summary.json').read_text())
    final_rows = per_category_test(repo, categories)
    macro = float(np.mean([r['f1'] for r in final_rows if r['f1'] is not None]))
    reported = summary['test_at_best_epoch']['macro_f1']
    if abs(macro - reported) > 0.005:
        raise ValueError(f'Recomputed final test macro F1 {macro:.4f} != summary {reported:.4f}')
    comparison = pd.read_csv(res / 'comparison/baseline_vs_transformer_per_category.csv')
    final_by_cat = {r['category']: r for r in final_rows}
    per_category = []
    for r in comparison.itertuples():
        fr = final_by_cat.get(r.category, {})
        per_category.append({
            'category': r.category, 'testSupport': clean(r.test_support), 'trainSupport': clean(r.train_support),
            'tfidfF1': clean(r.tfidf_f1), 'robertaF1': clean(r.roberta_f1), 'legalBertF1': clean(r.legalbert_f1),
            'finalF1': clean(fr.get('f1')), 'finalPrecision': clean(fr.get('precision')),
            'finalRecall': clean(fr.get('recall')), 'fewTestExamples': bool(r.few_test_examples),
        })
    experiments = []
    for run_dir in sorted((res / 'training/15ep').iterdir()):
        s_path = run_dir / 'summary.json'
        if not s_path.exists():
            continue
        s = json.loads(s_path.read_text())
        bv = s.get('best_val', {})
        experiments.append({
            'run': s.get('run', run_dir.name), 'model': s.get('model'), 'bestEpoch': s.get('best_epoch'),
            'loss': s.get('loss', {}).get('type') if isinstance(s.get('loss'), dict) else s.get('loss'),
            'valMacroAp': clean(bv.get('macro_ap')), 'valMacroF1': clean(bv.get('macro_f1')),
            'valMicroF1': clean(bv.get('micro_f1')),
            'valContractMacroF1': clean(s.get('val_contract', {}).get('macro_f1')),
            'trainMinutes': clean(s.get('train_minutes')), 'final': s.get('run') == FINAL_RUN,
        })
    history = pd.read_csv(res / f'training/15ep/{FINAL_RUN}/epoch_history.csv').to_dict('records')
    manifest = json.loads((run / 'run_manifest.json').read_text())
    metrics = {
        'finalModel': {
            'run': FINAL_RUN, 'baseModel': summary['model'], 'loss': summary['loss'], 'config': summary['config'],
            'bestEpoch': summary['best_epoch'], 'trainChunks': summary['train_chunks'],
            'trainMinutes': summary['train_minutes'], 'device': summary['device'],
            'validation': summary['best_val'], 'validationContract': summary['val_contract'],
            'test': summary['test_at_best_epoch'], 'testContract': summary['test_contract'],
        },
        'baselines': [
            {'model': 'TF-IDF + logistic regression', 'testMicroF1': 0.591, 'testMacroF1': 0.517,
             'source': 'results/training/15ep/model_comparison.csv'},
        ],
        'perCategory': per_category,
        'experiments': experiments,
        'epochHistory': history,
        'riskRun': {
            'split': manifest.get('data_split'), 'pipelineVersion': manifest.get('pipeline_version'),
            'contracts': int(len(contracts)), 'clauseFindings': int(len(clauses)),
            'contractLevels': contracts.risk_level.value_counts().to_dict(),
            'clauseLevels': clauses.risk_level.value_counts().to_dict(),
            'clauseTotals': {str(k): int(v) for k, v in clauses.risk_total.value_counts().sort_index().items()},
            'localization': clauses.localization.value_counts().to_dict(),
            'findingsInTriage': int(clauses.included_in_triage.sum()),
            'findingsNeedingReview': int(clauses.needs_review.sum()),
            'probabilitySource': f'results/training/15ep/{FINAL_RUN}/val_probs.npy',
            'riskScoringBranch': branch, 'riskScoringCommit': sha,
            'threshold': 0.5,
        },
    }
    (out / 'metrics.json').write_text(json.dumps(metrics, indent=1, default=clean))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--repo', type=Path, required=True)
    ap.add_argument('--run', type=Path, required=True)
    ap.add_argument('--out', type=Path, required=True)
    ap.add_argument('--commit', help='feat/risk-scoring commit the --repo checkout was taken from')
    ap.add_argument('--branch', default='feat/risk-scoring', help='branch the risk_scoring code was taken from')
    args = ap.parse_args()
    categories = json.loads((args.repo / 'data/processed/categories.json').read_text())
    args.out.mkdir(parents=True, exist_ok=True)
    (args.out / 'categories.json').write_text(json.dumps(categories, indent=1))
    clauses, contracts = export_contracts(args.repo, args.run, args.out, categories)
    export_rubric(args.repo, args.out)
    export_metrics(args.repo, args.out, categories, clauses, contracts, args.run, args.commit, args.branch)
    print(f'Exported {len(contracts)} contracts and {len(clauses)} findings to {args.out}')


if __name__ == '__main__':
    main()
