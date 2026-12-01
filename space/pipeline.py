"""Risk scoring + conversion to the frontend ContractDetail shape.

Risk scoring runs the vendored `risk_scoring.run.run_pipeline` unmodified, on per-request
Parquet inputs, with data_split='development' (the package's explicit-path mode for non-test
inputs; its test-input guard is left intact). The conversion functions below are copied from
frontend/scripts/export_data.py (`slugify`, `display_parts`, `clean`, `finding_record`, and the
per-contract body of `export_contracts`) so /analyze returns exactly the exported shape.
"""
import hashlib
import json
import os
import re
import tempfile
from pathlib import Path

import numpy as np
import pandas as pd

from risk_scoring.run import run_pipeline

ROOT = Path(__file__).parent
SIGNALS = ['severity', 'scope', 'imbalance', 'exposure']
THRESHOLD = 0.5
CATEGORIES = json.loads((ROOT / 'data/processed/categories.json').read_text())
PROFILES = json.loads((ROOT / 'risk_scoring/config/category_profiles.json').read_text())['profiles']


# --- copied from frontend/scripts/export_data.py -------------------------------------------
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


def contract_detail(run, text, title, contract_id):
    """export_contracts for a single-contract run; `contract_id` replaces slugify when given."""
    clauses = pd.read_parquet(run / 'clause_risks.parquet')
    contracts = pd.read_csv(run / 'contract_risks.csv')
    flags = pd.read_csv(run / 'coverage_flags.csv')
    # Each run holds one contract; filtering on user titles would break after read_csv retypes them ("2024", "N/A").
    if len(contracts) != 1:
        raise ValueError(f'Expected one contract in the run, found {len(contracts)}')
    (c,) = list(contracts.itertuples())
    rows = clauses.sort_values('finding_index')
    findings = [finding_record(r) for r in rows.itertuples()]
    mismatches = sum(text[f['start']:f['end']] != r.original_text for f, r in zip(findings, rows.itertuples()))
    if mismatches:
        raise ValueError(f'{mismatches} findings do not match the source text at their offsets')
    groups = [
        {
            'id': g['group_id'], 'start': g['char_start'], 'end': g['char_end'],
            'categories': g['categories'], 'level': g['risk_level'], 'score': g['risk_score'],
            'substantive': g['substantive_evidence'], 'findingIndices': g['finding_indices'],
            'highestScoreFindingIndices': g['highest_score_finding_indices'],
        }
        for g in json.loads(c.evidence_groups_json)
    ]
    cflags = flags
    not_detected = (
        cflags[cflags.flag == 'not_detected_at_threshold']
        .groupby('category').max_detection_probability.max().round(4)
    )
    detected = sorted(set(rows.category))
    not_detected_list = [
        {
            'category': cat,
            'maxProbability': clean(not_detected.get(cat)),
            'mayRequireReview': bool(PROFILES.get(cat, {}).get('missing_category_review', {}).get('may_require_review_depending_on_context', False)),
            'reviewContext': PROFILES.get(cat, {}).get('missing_category_review', {}).get('context'),
        }
        for cat in CATEGORIES if cat not in detected
    ]
    company, kind = display_parts(title)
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
        'id': contract_id or slugify(title), 'title': title, 'company': company, 'contractType': kind,
        'characters': len(text), 'triage': triage,
        'detectedCategories': detected,
        'notDetectedCount': len(not_detected_list),
        'findingsNeedingReview': int(rows.needs_review.sum()),
        'findingsInTriage': int(rows.included_in_triage.sum()),
        'wordingSupportedSignals': int(sum(
            v == 'wording_rule_supported' for f in findings for v in f['signalStatus'].values()
        )),
    }
    return {**summary, 'text': text, 'groups': groups, 'findings': findings, 'notDetected': not_detected_list}
# --- end copy ------------------------------------------------------------------------------


def analyze(classifier, title, text, contract_id=None, forward=None):
    predictions, chunks = classifier.predict(title, text, forward)
    with tempfile.TemporaryDirectory(prefix='contract-risk-', dir=os.environ.get('WORK_DIR') or None) as tmp:
        tmp = Path(tmp)
        predictions.to_parquet(tmp / 'predictions.parquet', index=False)
        chunks.to_parquet(tmp / 'chunks.parquet', index=False)
        run_pipeline(tmp / 'predictions.parquet', tmp / 'chunks.parquet', tmp / 'run',
                     threshold=THRESHOLD, data_split='development')
        return contract_detail(tmp / 'run', text, title, contract_id)
