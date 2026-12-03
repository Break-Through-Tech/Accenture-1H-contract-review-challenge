"""Provisional clause scores with traceable wording rules."""
import json
import re
from pathlib import Path

from .io import load_categories
from .evidence import _segments, is_heading, license_nonoperative_reason, audit_permission_present

PROFILE_PATH = Path(__file__).parent / 'config/category_profiles.json'
RULE_VERSION = '0.13-provisional'
SIGNALS = ('severity', 'scope', 'imbalance', 'exposure')
INFORMATIONAL = {'Agreement Date', 'Document Name', 'Effective Date', 'Expiration Date', 'Governing Law', 'Parties'}
CONTEXT_ONLY_RULES = {'audit_frequency_limit', 'assignment_void_consequence', 'audit_own_expense'}

# Each pair describes explicit broad and narrow scope for that category.
SCOPE_CUES = {
    'Affiliate License-Licensee': (r'all current and future affiliates', r'only the named affiliates'),
    'Affiliate License-Licensor': (r'rights of all current and future affiliates', r'rights of only the named affiliates'),
    'Anti-Assignment': (r'all direct and indirect transfers', r'only transfers of this agreement'),
    'Audit Rights': (r'audit all books and records', r'audit only records relating to this agreement'),
    'Cap On Liability': (r'cap applies to all claims', r'cap applies only to payment claims'),
    'Change Of Control': (r'any direct or indirect change of control', r'only a direct change of control'),
    'Covenant Not To Sue': (r'covenant covers all claims', r'covenant covers only the identified claims'),
    'Exclusivity': (r'exclusivity covers all products worldwide', r'exclusivity covers only the listed products'),
    'Insurance': (r'insurance covers all operations worldwide', r'insurance covers only services under this agreement'),
    'Ip Ownership Assignment': (r'assignment includes all background and future intellectual property', r'assignment covers only the listed deliverables'),
    'Irrevocable Or Perpetual License': (r'license continues in perpetuity', r'license applies only to the named project'),
    'Joint Ip Ownership': (r'joint ownership covers all background and future intellectual property', r'joint ownership covers only the listed deliverables'),
    'License Grant': (r'license permits all uses worldwide', r'license permits only internal use'),
    'Liquidated Damages': (r'liquidated damages apply to every breach', r'liquidated damages apply only to late delivery'),
    'Minimum Commitment': (r'minimum commitment applies to all products', r'minimum commitment applies only to the listed products'),
    'Most Favored Nation': (r'parity applies to all customers worldwide', r'parity applies only to equivalent transactions'),
    'No-Solicit Of Customers': (r'restriction covers all customers and prospects', r'restriction covers only the named customers'),
    'No-Solicit Of Employees': (r'restriction covers all employees worldwide', r'restriction covers only the named employees'),
    'Non-Compete': (r'restriction covers all business activities worldwide', r'restriction covers only the named activity'),
    'Non-Disparagement': (r'restriction covers all statements about either party', r'restriction covers only public statements about the project'),
    'Non-Transferable License': (r'transfer restriction covers all direct and indirect transfers', r'transfer restriction covers only the named license'),
    'Notice Period To Terminate Renewal': (r'notice requirement applies to all renewals', r'notice requirement applies only to the first renewal'),
    'Post-Termination Services': (r'transition services continue indefinitely', r'transition services cover only the listed tasks'),
    'Price Restrictions': (r'price restriction applies to all products worldwide', r'price restriction applies only to the listed products'),
    'Renewal Term': (r'renewal continues automatically indefinitely', r'renewal is limited to a single additional term'),
    'Revenue/Profit Sharing': (r'revenue sharing covers all business revenue', r'revenue sharing covers only revenue from the named product'),
    'Rofr/Rofo/Rofn': (r'right of first refusal covers all asset sales', r'right of first refusal covers only the named asset'),
    'Source Code Escrow': (r'escrow includes all source code and development tools', r'escrow includes only source code for the named product'),
    'Termination For Convenience': (r'termination right applies to all services and orders', r'termination right applies only to the named service'),
    'Third Party Beneficiary': (r'beneficiary rights extend to all affiliates and successors', r'beneficiary rights extend only to the named entity'),
    'Uncapped Liability': (r'unlimited liability applies to all claims', r'unlimited liability applies only to the identified claims'),
    'Unlimited/All-You-Can-Eat-License': (r'license permits unlimited users and all uses worldwide', r'license permits only internal use'),
    'Volume Restriction': (r'volume restriction covers all products and users', r'volume restriction covers only the named product'),
    'Warranty Duration': (r'warranty continues indefinitely', r'warranty covers only the listed deliverables'),
}

# Rules set one signal; repeated wording never stacks points.
RULES = [
    ('audit_unbounded_cost', ('Audit Rights',), 'exposure', r'audit costs are unlimited', 2, 'Audit costs are explicitly unbounded.'),
    ('audit_fixed_cost', ('Audit Rights',), 'exposure', r'audit costs are limited to a fixed fee', 1, 'A fixed fee bounds costs; its materiality remains unknown.'),
    ('audit_unilateral', ('Audit Rights',), 'imbalance', r'one party alone may expand the audit scope', 2, 'One party controls expansion of the audit.'),
    ('audit_reciprocal', ('Audit Rights',), 'imbalance', r'each party has identical audit rights and obligations', 0, 'The passage expressly describes reciprocal audit terms.'),
    ('audit_major_consequence', ('Audit Rights',), 'severity', r'audit failure triggers termination of all services', 2, 'The stated consequence affects all services.'),
    ('audit_limited_consequence', ('Audit Rights',), 'severity', r'the sole consequence of audit failure is a written reminder', 0, 'The stated sole consequence is limited.'),
    ('audit_relevant_records', ('Audit Rights',), 'scope',
     r'(?:inspect|audit|access)[^.!?;]{0,30}?(?:records|invoices) (?:relevant to|relating to|limited to)[^.!?;]{0,40}?(?:invoices|this agreement|the services)',
     0, 'Access is tied to records relevant to identified invoices or obligations.'),
    ('audit_all_financial_records', ('Audit Rights',), 'scope',
     r'(?:inspect|audit|access) (?:all|every) (?:financial|accounting) records?',
     2, 'Access expressly covers all financial or accounting records.'),
    ('audit_mutual_permission', ('Audit Rights',), 'imbalance',
     r'(?:either|each) party (?:may|has the right to) (?:inspect|audit|access)[^.!?;]{0,50}?records',
     0, 'The stated audit permission is available to both parties; other terms remain unverified.'),
    ('audit_exclusive_permission', ('Audit Rights',), 'imbalance',
     r'only (?:the )?(?:supplier|customer|buyer|seller|licensor|licensee|one party) (?:may|has the right to) (?:inspect|audit)[^.!?;]{0,50}?records',
     2, 'The text expressly reserves audit permission to one party.'),
    ('audit_shifted_costs', ('Audit Rights',), 'imbalance',
     r'(?:charge|shift) all (?:audit|inspection) (?:costs|expenses) to (?:the )?(?:supplier|customer|buyer|seller|licensor|licensee|other party)',
     1, 'The inspecting side shifts all stated audit costs to the counterparty; amount and overall reciprocity remain unknown.'),
    ('audit_own_expense', ('Audit Rights',), 'exposure',
     r'(?:inspect|audit)[^.!?;]{0,180}?at (?:its|their|the auditing party\x27s) own expense',
     1, 'The inspecting party bears its costs; this does not establish their magnitude or a cap.'),
    ('audit_service_consequence', ('Audit Rights',), 'severity',
     r'(?:inspect|audit)[^.!?;]{0,220}?(?:suspend|terminate) (?:all )?services for (?:refusal|failure to cooperate)',
     2, 'Refusing the audit expressly permits service suspension or termination.'),
    ('liability_unbounded', ('Cap On Liability', 'Uncapped Liability'), 'exposure', r'liability is (?:unlimited|uncapped)', 2, 'Liability is expressly unbounded.'),
    ('liability_fixed_cap', ('Cap On Liability', 'Uncapped Liability'), 'exposure', r'aggregate liability is capped at a fixed amount', 1, 'A stated cap bounds exposure; adequacy is unresolved.'),
    ('damages_unbounded', ('Liquidated Damages',), 'exposure', r'liquidated damages accrue without limit', 2, 'Accrual is expressly unbounded.'),
    ('damages_bounded', ('Liquidated Damages',), 'exposure', r'liquidated damages are capped at a fixed amount', 1, 'A fixed cap bounds accrual.'),
    ('transition_unbounded', ('Post-Termination Services',), 'exposure', r'transition service costs are unlimited', 2, 'Transition costs are expressly unbounded.'),
    ('exit_unilateral', ('Termination For Convenience',), 'imbalance', r'one party alone may terminate for convenience', 2, 'Only one party has the stated discretionary exit right.'),
    ('exit_reciprocal', ('Termination For Convenience',), 'imbalance', r'each party has identical termination rights', 0, 'The stated exit rights are reciprocal.'),
    ('exit_either_party', ('Termination For Convenience',), 'imbalance',
     r'(?:either|each) party may terminate (?:this|the) agreement (?:without cause|for convenience)'
     r'(?: upon (?:[a-z-]+|\d+)(?: \(\d+\))? days[\x27\u2019]? (?:prior )?written notice to the other party)?(?=\s*[.!?]|\s*$)',
     0, 'Both parties receive this same stated termination right; notice length does not establish severity or exposure.'),
    ('license_purpose_restricted', ('License Grant',), 'scope',
     r'solely for this purpose, (?:(?!(?:to|shall|must|may|will|can|pays?|maintains?|agrees?|requests?)\b)[\w&\x27-]+ ){1,6}grants? '
     r'(?:[\w\x27-]+ ){1,3}a (?:non-exclusive, |royalty-free, |limited )*'
     r'(?:right|license) to use (?:the )?[\w-]+(?=\s*[.!?]|\s*$)',
     0, 'The purpose restriction directly qualifies the express grant of use rights; other signals remain unverified.'),
    ('exit_major_consequence', ('Termination For Convenience',), 'severity', r'termination immediately ends all operational services', 2, 'The stated consequence ends all operational services.'),
    ('license_worldwide', ('License Grant', 'Affiliate License-Licensee', 'Affiliate License-Licensor'),
     'scope', r'grant(?:s|ed)?[^.!?;]{0,160}?world[- ]?wide[^.!?;]{0,100}?(?:licen[cs]e|right)',
     2, 'The grant expressly has worldwide geographic scope; purpose and use restrictions still require review.'),
    ('license_use_restricted', ('License Grant',), 'scope',
     r'grants?[^.!?;]{0,140}?\b(?:license|right) to use '
     r'(?:(?!\b(?:pay\w*|maintain\w*|report\w*|fees|shall|must)\b)[^.!?;]){1,180}?'
     r'(?:solely for (?:such )?[\w -]+ purposes|solely in connection with (?:the )?[\w -]+|only in combination with (?:the )?[\w -]+)',
     0, 'The stated use restriction directly limits the granted license; other risk dimensions remain unverified.'),
    ('license_perpetual', ('License Grant', 'Irrevocable Or Perpetual License'),
     'scope', r'(?:perpetual[^.!?;]{0,80}?licen[cs]e|licen[cs]e[^.!?;]{0,80}?in perpetuity)',
     2, 'The license expressly has perpetual duration; other dimensions remain subject to its terms.'),
    ('audit_frequency_limit', ('Audit Rights',), 'scope',
     r'(?:once every (?:twelve(?: \(12\))? months|year)|not more than once (?:per|in (?:any|each)) (?:calendar )?year)[^.!?;]{0,100}?(?:inspect|audit)',
     1, 'Annual frequency is recorded, but does not establish overall scope.'),
    ('liability_stated_cap', ('Cap On Liability', 'Uncapped Liability'), 'exposure',
     r'(?:aggregate |total )?liability[^.!?;]{0,160}?(?:shall not exceed|shall be limited to|is limited to)[^.!?;]{0,160}?(?:dollars|amount[^.!?;]{0,80}?paid|fees[^.!?;]{0,80}?paid)',
     1, 'An explicit monetary or paid-fee cap bounds this liability; cap adequacy is not assessed.'),
    ('assignment_void_consequence', ('Anti-Assignment',), 'severity',
     r'(?:such |purported |any )?assignment[^.!?;]{0,120}?(?:shall be|is) (?:null and )?void',
     1, 'The stated assignment consequence is recorded; business severity is not established.'),
    ('assignment_consent_discretion', ('Anti-Assignment',), 'imbalance',
     r'consent[^.!?;]{0,100}?(?:withheld|granted)[^.!?;]{0,60}?sole discretion',
     1, 'Consent is subject to discretionary control; this does not establish overall unfairness or exclusive rights.'),
    ('ip_defined_deliverables', ('Ip Ownership Assignment',), 'scope',
     r'(?:assign(?:s|ment)?|ownership)[^.!?;]{0,80}?(?:only|solely)[^.!?;]{0,60}?(?:deliverables|work product)',
     0, 'The transfer is expressly restricted to identified work output; other rights require context.'),
    ('ip_background_future', ('Ip Ownership Assignment',), 'scope',
     r'(?:assign(?:s|ment)?|ownership)[^.!?;]{0,100}?all[^.!?;]{0,60}?background and future (?:intellectual property|inventions)',
     2, 'The transfer expressly includes both background and future rights.'),
    ('insurance_project_scope', ('Insurance',), 'scope',
     r'insurance[^.!?;]{0,80}?(?:covers only|limited to)[^.!?;]{0,60}?(?:project|services|operations)',
     0, 'The insurance obligation expressly covers a limited activity.'),
    ('insurance_reciprocal', ('Insurance',), 'imbalance',
     r'each party[^.!?;]{0,60}?(?:shall|agrees to)[^.!?;]{0,60}?(?:carry|maintain)[^.!?;]{0,40}?insurance',
     0, 'Both parties have the stated coverage obligation; adequacy and other terms remain unverified.'),
    ('minimum_capped_payments', ('Minimum Commitment',), 'exposure',
     r'(?:minimum commitment|minimum purchase|minimum payment)[^.!?;]{0,80}?(?:capped at|shall not exceed)[^.!?;]{0,50}?(?:dollars|\$[0-9,]+)',
     1, 'An explicit limit bounds the commitment; financial materiality is unknown.'),
    ('minimum_all_products', ('Minimum Commitment',), 'scope',
     r'(?:minimum purchase|minimum payment|minimum commitment)[^.!?;]{0,60}?(?:all products|all services)',
     2, 'The minimum applies across all stated products or services.'),
    ('sharing_named_product', ('Revenue/Profit Sharing',), 'scope',
     r'(?:royalt(?:y|ies)|revenue sharing|profit sharing)[^.!?;]{0,80}?(?:only|solely)[^.!?;]{0,60}?(?:named product|licensed product)',
     0, 'Sharing is expressly restricted to the identified product revenue.'),
    ('sharing_unilateral_formula', ('Revenue/Profit Sharing',), 'imbalance',
     r'one party alone may (?:change|determine)[^.!?;]{0,60}?(?:royalty|revenue sharing|profit sharing)[^.!?;]{0,30}?(?:rate|formula)',
     2, 'The text expressly gives one party exclusive control of the sharing formula.'),
]

# v2 relevance terms: a passage must mention its clause type's subject matter to
# count toward triage. Built from lawyer-highlighted CUAD spans in the TRAINING
# split only (validation and test contracts were not used). Clause types whose
# training spans pass these terms less than ~86% of the time are left unchecked.
CATEGORY_TERMS = {
    'Covenant Not To Sue': r'\bsue\b|suit|claim|action|proceeding|challenge|contest|dispute|attack|assert|oppose|infring|validity|enforceab',
    'Insurance': r'insur|coverage|policy|policies|underwrit',
    'Ip Ownership Assignment': r'assign|own|title|property|work[s]? made for hire|vest|transfer|belong|right',
    'Irrevocable Or Perpetual License': r'irrevocab|perpetu',
    'Joint Ip Ownership': r'joint|co-?own|both parties|shared|mutual|equal',
    'Liquidated Damages': r'liquidated|termination fee|break.?up fee|penalt|damages|fee|payment|pay|refund',
    'Minimum Commitment': r'minimum|at least|no less than|not less than|commit|quota|purchase|order|guarantee|units|spend|per (?:month|year|quarter)',
    'No-Solicit Of Employees': r'solicit|hire|employ|recruit|entice|induce|personnel|staff',
    'Non-Transferable License': r'transfer|assign|sublicens|sub-licens',
    'Notice Period To Terminate Renewal': r'notice|notif|renew|terminat|extend|written',
    'Post-Termination Services': r'terminat|expir|surviv|transition|wind.?down|thereafter|after|following|cease|return|continue',
    'Price Restrictions': r'price|pricing|fee|cost|rate|charge|increase|decrease',
    'Renewal Term': r'renew|extend|extension|successive|additional',
    'Revenue/Profit Sharing': r'royalt|revenue|profit|percent|%|share|commission|net sales|proceeds|payment|pay',
    'Source Code Escrow': r'escrow|source code',
    'Termination For Convenience': r'terminat|cancel',
    'Uncapped Liability': r'liab|damages|limit|indemn|exclusion|except',
    'Unlimited/All-You-Can-Eat-License': r'unlimited|any number|all you can|enterprise|without limit|no limit|any and all',
    'Warranty Duration': r'warrant|guarant|defect|period|days|months|years',
}

DEFINITION = re.compile(
    r'\b(?:means|shall\s+mean|has\s+the\s+meaning|shall\s+have\s+the\s+meaning|is\s+defined\s+as|'
    r'(?:are|is)\s+(?:collectively\s+)?referred\s+to\s+(?:herein\s+)?as)\b', re.I)
OPERATIVE = re.compile(r'\b(?:shall|will|must|agrees?|hereby|may|undertakes?|covenants?|grants?|assigns?)\b', re.I)


def definition_only(text):
    """True for a passage that only defines a term and commits no one to anything."""
    if not DEFINITION.search(text):
        return False
    stripped = re.sub(r'\bshall\s+(?:mean|have\s+the\s+meaning)\b', ' ', text, flags=re.I)
    return not OPERATIVE.search(stripped)


def acknowledgment_only(text):
    """True for 'X acknowledges Y's right, title and interest' with no other commitment."""
    if not re.search(r'\backnowledg\w*\b[^.;]{0,80}\b(?:right,?\s+title|ownership|owns?)\b', text, re.I):
        return False
    stripped = re.sub(r'\bhereby\s+acknowledg\w*', ' ', text, flags=re.I)
    return not OPERATIVE.search(stripped)


# ---------------------------------------------------------------------------
# v2 wording rules (rule_version 0.13): phrasings taken from lawyer-highlighted
# CUAD spans in the TRAINING split only. The older exact-sentence rules above
# are kept because the synthetic tests use them; they do not match real text.
# ---------------------------------------------------------------------------
LICENSES = {'License Grant', 'Affiliate License-Licensee', 'Affiliate License-Licensor',
            'Irrevocable Or Perpetual License', 'Unlimited/All-You-Can-Eat-License', 'Non-Transferable License'}
RESTRICTIVE = {'Non-Compete', 'No-Solicit Of Customers', 'No-Solicit Of Employees', 'Non-Disparagement', 'Exclusivity'}
SUBSTANTIVE_CATEGORIES = set(SCOPE_CUES) | {'Uncapped Liability', 'Cap On Liability'}
TERMINATE = r'(?:may|shall\s+have\s+the\s+right\s+to|has\s+the\s+right\s+to|right\s+to|entitled\s+to)\s+(?:immediately\s+)?terminat\w*'

V2_RULES = [
    ('v2_worldwide', LICENSES | RESTRICTIVE | {'Ip Ownership Assignment', 'Covenant Not To Sue'}, 'scope',
     r'world[- ]?wide|throughout\s+the\s+world|anywhere\s+in\s+the\s+world', 2,
     'The provision applies worldwide.'),
    ('v2_perpetual', LICENSES | {'Covenant Not To Sue', 'Non-Disparagement'}, 'scope',
     r'perpetual|in\s+perpetuity|irrevocabl[ey]', 2, 'The provision is perpetual or irrevocable.'),
    ('v2_territory', LICENSES | RESTRICTIVE, 'scope',
     r'(?:in|within|throughout)\s+the\s+territory|within\s+(?:a\s+)?(?:radius|\d+\s+miles)', 1,
     'The provision is limited to a defined territory.'),
    ('v2_ip_broad', {'Ip Ownership Assignment', 'Joint Ip Ownership'}, 'scope',
     r'improvements?|derivative\s+works?|any\s+and\s+all\s+(?:intellectual\s+property|inventions|rights)'
     r'|all\s+intellectual\s+property|now\s+or\s+hereafter|whether\s+now\s+known', 2,
     'Covers improvements, future or all intellectual property.'),
    ('v2_ip_deliverables', {'Ip Ownership Assignment', 'Joint Ip Ownership'}, 'scope',
     r'deliverables|work\s+product|developed\s+(?:under|pursuant\s+to)\s+this\s+agreement'
     r'|in\s+(?:the\s+)?(?:course|performance)\s+of\s+(?:the\s+)?services', 0,
     'Covers only work created under this agreement.'),
    ('v2_ip_transfer', {'Ip Ownership Assignment'}, 'severity',
     r'hereby\s+(?:irrevocably\s+)?assigns?|shall\s+(?:promptly\s+)?assign|agrees?\s+to\s+assign|will\s+assign'
     r'|works?\s+(?:made\s+)?for\s+hire|shall\s+(?:vest|be\s+vested)'
     r'|shall\s+(?:be|become|remain)\s+the\s+(?:sole\s+(?:and\s+exclusive\s+)?|exclusive\s+)?property|shall\s+(?:solely\s+|exclusively\s+)?own', 2,
     'Ownership of intellectual property is transferred.'),
    ('v2_noncompete_operative', {'Non-Compete'}, 'severity',
     r'(?:shall|will|may)\s+not[^.;]{0,120}?(?:compet\w*|engage\s+in|carry\s+on|be\s+(?:engaged|interested|concerned))'
     r'|agrees?\s+not\s+to[^.;]{0,120}?(?:compet\w*|engage)', 2, 'A party is barred from competing.'),
    ('v2_exclusive_commitment', {'Exclusivity'}, 'severity',
     r'exclusive\s+(?:distributor|supplier|provider|licens\w+|right|reseller|agent|manufacturer|partner|basis|sales|dealer|source)s?'
     r'|(?:purchase|buy|obtain|source)\s+(?:all|one\s+hundred\s+percent)[^.;]{0,60}?(?:requirements|needs)'
     r'|exclusively\s+from|sole\s+(?:and\s+exclusive\s+)?(?:supplier|source|provider|distributor)', 2,
     'An exclusive dealing commitment is made.'),
    ('v2_requirements_all', {'Exclusivity', 'Minimum Commitment'}, 'scope',
     r'all\s+(?:of\s+)?(?:its|their)\s+(?:requirements|needs)|all\s+products|all\s+services', 2,
     'Covers all requirements, products or services.'),
    ('v2_coc_terminate', {'Change Of Control'}, 'severity', TERMINATE, 2,
     'A change of control lets the other side terminate.'),
    ('v2_coc_consent', {'Change Of Control'}, 'severity', r'(?:prior\s+)?(?:written\s+)?consent', 1,
     'A change of control needs consent.'),
    ('v2_assign_terminate', {'Anti-Assignment'}, 'severity', TERMINATE, 2,
     'An assignment can lead to termination.'),
    ('v2_consent_reasonable', {'Anti-Assignment', 'Change Of Control'}, 'imbalance',
     r'not\s+(?:to\s+)?be\s+unreasonably\s+(?:withheld|delayed|conditioned)', 0,
     'Consent may not be unreasonably withheld.'),
    ('v2_sue_waiver', {'Covenant Not To Sue'}, 'severity',
     r'(?:shall|will|may)\s+not[^.;]{0,80}?(?:challenge|contest|sue|bring|assert|oppose|attack|dispute)'
     r'|agrees?\s+not\s+to[^.;]{0,80}?(?:challenge|contest|sue|bring|assert|oppose|attack)|covenants?\s+not\s+to\s+sue|waives?', 2,
     'A party gives up the right to bring or contest claims.'),
    ('v2_sole_discretion', SUBSTANTIVE_CATEGORIES, 'imbalance',
     r'(?:sole|absolute|sole\s+and\s+absolute|unfettered)\s+(?:and\s+absolute\s+)?discretion', 1,
     'One party decides at its sole discretion.'),
    ('v2_mutual', SUBSTANTIVE_CATEGORIES - {'Termination For Convenience'}, 'imbalance',
     r'(?:either|each|both)\s+(?:party|parties)\s+(?:shall|may|will|agrees?|has|have|must)|neither\s+party\s+(?:shall|will|may)'
     r'|mutual(?:ly)?\s+(?:agree\w*|exclusive|obligations?|covenants?|release)|the\s+parties\s+(?:shall|will|mutually|each)', 0,
     'The obligation is stated for both parties.'),
    ('v2_successive_renewal', {'Renewal Term'}, 'scope',
     r'successive|indefinite(?:ly)?|(?:from\s+)?year[- ]to[- ]year|month[- ]to[- ]month', 2,
     'Renewals can repeat without a fixed end.'),
    ('v2_cap_bounded', {'Cap On Liability'}, 'exposure',
     r'shall\s+not\s+exceed|not\s+to\s+exceed|will\s+not\s+exceed|(?:limited|capped)\s+to'
     r'|in\s+no\s+event[^.;]{0,160}?(?:exceed|liable\s+for\s+(?:any\s+)?(?:indirect|consequential|special|incidental|punitive|lost))'
     r'|(?:sole|exclusive)\s+(?:and\s+exclusive\s+)?remed', 1, 'Liability is limited by a cap or excluded damages.'),
    ('v2_liability_unbounded', {'Uncapped Liability', 'Cap On Liability'}, 'exposure',
     r'(?:limitation|limitations|exclusions?|cap|caps)\b[^.;]{0,140}?shall\s+not\s+apply|shall\s+not\s+(?:be\s+)?(?:limited|capped)'
     r'|unlimited\s+liability|without\s+(?:any\s+)?limit(?:ation)?\s+(?:on|of|as\s+to)'
     r'|except(?:ing)?\s+(?:for|with\s+respect\s+to)[^.;]{0,80}?(?:indemnif\w*|gross\s+negligence|willful|wilful|fraud|breach\s+of\s+(?:confidentiality|section))'
     r'|except(?:ing)?\s+(?:for|with\s+respect\s+to)\s+(?:any\s+)?(?:claims|liabilit\w+|obligations|damages)\s+(?:under|arising)', 2,
     'Some liability is carved out of the cap, so it is unbounded.'),
    ('v2_no_third_party', {'Third Party Beneficiary'}, 'severity',
     r'no\s+third[- ]party\s+beneficiar\w*|nothing\s+(?:in\s+this\s+agreement|herein)[^.;]{0,120}?(?:confer|create|give)'
     r'|not\s+intended\s+to\s+(?:confer|benefit)', 0, 'The clause rules out third-party rights.'),
]

WORD_NUMBERS = {w: i for i, w in enumerate(
    'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen '
    'seventeen eighteen nineteen twenty'.split())}
WORD_NUMBERS.update({'thirty': 30, 'forty-five': 45, 'forty five': 45, 'sixty': 60, 'ninety': 90,
                     'twenty-four': 24, 'thirty-six': 36, 'one hundred eighty': 180, 'one hundred twenty': 120})
NUMBER = r'(?:(?P<word>' + '|'.join(sorted(map(re.escape, WORD_NUMBERS), key=len, reverse=True)) + r')\s*(?:\(\s*(?P<paren>\d+)\s*\)\s*)?|(?P<digits>\d+)\s*)'
DURATION = re.compile(r'\b' + NUMBER + r'(?:calendar\s+|consecutive\s+|business\s+)?(?P<unit>years?|months?|days?)\b', re.I)
MONEY = re.compile(r'(?:\$|US\$|USD\s?)\s?(?P<a>\d[\d,]*(?:\.\d+)?)\s*(?P<m>million|billion|thousand)?'
                   r'|(?P<b>\d[\d,]*(?:\.\d+)?)\s*(?P<m2>million|billion|thousand)?\s+(?:U\.?S\.?\s+)?dollars', re.I)
PERCENT = re.compile(r'(?P<p>\d+(?:\.\d+)?)\s*(?:%|percent\b)', re.I)


def _months(match):
    value = match.group('paren') or match.group('digits')
    value = int(value) if value else WORD_NUMBERS[match.group('word').lower()]
    unit = match.group('unit').lower()
    return value * 12 if unit.startswith('year') else value if unit.startswith('month') else value / 30


def _money(match):
    raw = (match.group('a') or match.group('b')).replace(',', '')
    scale = (match.group('m') or match.group('m2') or '').lower()
    return float(raw) * {'thousand': 1e3, 'million': 1e6, 'billion': 1e9}.get(scale, 1)


USE_RESTRICTION = re.compile(
    r'\b(?:(?:solely|soley|only)\s+(?:for|in\s+connection\s+with|in\s+combination\s+with|to\s+the\s+extent|as\s+necessary|within|in\s+the\s+territory)'
    r'|internal\s+(?:use|business|purposes)|limited\s+(?:to\s+the|purpose)|(?:during|for)\s+the\s+term'
    r'|within\s+[^.;]{0,40}?\b(?:only|solely)|in\s+conjunction\s+with|with\s+(?:the\s+)?prior\s+written\s+consent)\b', re.I)
GRANT = re.compile(r'\b(?:grant\w*|licen[cs]e[sd]?|right\s+to\s+use|permitted\s+to\s+use)\b', re.I)


def v2_computed(text, category):
    """Rules that read structure or a number: grant restrictions, time after termination,
    warranty length, notice, money, percentages."""
    found = []
    if category in LICENSES:
        # A use restriction narrows a license only when it follows the grant in the same sentence.
        for left, right in _segments(text):
            sentence = text[left:right]
            grant = GRANT.search(sentence)
            if grant and not v2_blocked(sentence, grant.start()) and not re.search(
                    r'\bnothing\b|\bno\s+(?:right|licen[cs]e)', sentence[:grant.start()], re.I):
                for m in USE_RESTRICTION.finditer(sentence, grant.end()):
                    if re.search(r'\b(?:pay\w*|maintain\w*|report\w*|fees|shall|must)\b', sentence[grant.end():m.start()], re.I):
                        continue
                    found.append(('v2_use_restricted', 'scope', 0, _Shifted(m, left),
                                  'Use is limited to a stated purpose, place or term.'))
    durations = list(DURATION.finditer(text))
    post_term = [m for m in durations if re.search(
        r'\b(?:after|following|thereafter|subsequent|post)\b|terminat|expir', text[max(0, m.start() - 60):m.end() + 60], re.I)]
    if category in RESTRICTIVE - {'Exclusivity'} and post_term:
        m = max(post_term, key=_months)
        found.append(('v2_post_term_length', 'scope', 2 if _months(m) >= 24 else 1, m,
                      'Restriction lasts after the agreement ends; 2 years or more counts as broad.'))
    if category == 'Non-Disparagement':
        for m in re.finditer(r'at\s+any\s+time[^.;]{0,40}?thereafter|in\s+perpetuity|indefinitely', text, re.I):
            found.append(('v2_unending', 'scope', 2, m, 'The restriction has no end date.'))
    if category == 'Post-Termination Services' and post_term:
        m = max(post_term, key=_months)
        found.append(('v2_post_term_length', 'scope', 2 if _months(m) >= 12 else 1, m,
                      'Obligations continue after the end; a year or more counts as broad.'))
    if category == 'Warranty Duration' and durations:
        m = max(durations, key=_months)
        months = _months(m)
        found.append(('v2_warranty_length', 'scope', 2 if months >= 24 else 0 if months <= 12 else 1, m,
                      'Warranty length: 12 months or less is narrow, 24 or more is broad.'))
    if category == 'Notice Period To Terminate Renewal' and durations:
        m = max(durations, key=_months)
        days = _months(m) * 30
        found.append(('v2_notice_length', 'scope', 2 if days >= 180 else 0 if days <= 60 else 1, m,
                      'A long notice window makes it harder to avoid renewal.'))
    if category == 'Termination For Convenience':
        exit_terms = [m for m in re.finditer(r'without\s+cause|for\s+convenience|for\s+any\s+reason(?:\s+or\s+no\s+reason)?|at\s+any\s+time', text, re.I)
                      if re.search(r'terminat\w*\s+(?:this|the)\s+(?:agreement|contract)|cancel\w*\s+(?:this|the)', text[max(0, m.start() - 120):m.end() + 60], re.I)]
        if exit_terms:
            notice = [m for m in durations if _months(m) * 30 >= 1]
            days = max((_months(m) * 30 for m in notice), default=0)
            found.append(('v2_exit_notice', 'severity', 1 if days >= 90 else 2, exit_terms[0],
                          'The agreement can end without cause; 90+ days of notice softens it.'))
            mutual_exit = re.search(r'(?:either|each)\s+party\s+(?:shall\s+have\s+the\s+right\s+to|may|can)\s+terminate\s+(?:this|the)\s+agreement'
                                    r'[^.;]{0,80}?(?:without\s+cause|for\s+convenience|for\s+any\s+reason|at\s+any\s+time)', text, re.I)
            unequal = mutual_exit and re.search(r'\b(?:but|however|whereas)\b', text[mutual_exit.end():], re.I)
            if mutual_exit and not unequal:
                found.append(('v2_mutual_exit', 'imbalance', 0, mutual_exit,
                              'Both sides have the same right to exit.'))
            elif not mutual_exit:
                found.append(('v2_one_sided_exit', 'imbalance', 2, exit_terms[0],
                              'Only one side is given the right to exit.'))
    # Money and percentage both measure size, so the larger reading wins (no averaging).
    sizes = []
    if category in {'Liquidated Damages', 'Minimum Commitment', 'Revenue/Profit Sharing', 'Post-Termination Services', 'Volume Restriction'}:
        amounts = list(MONEY.finditer(text))
        if amounts:
            m = max(amounts, key=_money)
            value = _money(m)
            sizes.append(('v2_money_size', 'exposure', 2 if value >= 1e6 else 1 if value >= 1e5 else 0, m,
                          'Size of the stated amount: $1M or more is extensive, under $100K is limited.'))
    if category in {'Revenue/Profit Sharing', 'Liquidated Damages'}:
        percents = list(PERCENT.finditer(text))
        if percents:
            m = max(percents, key=lambda x: float(x.group('p')))
            pct = float(m.group('p'))
            high = 25 if category == 'Revenue/Profit Sharing' else 50
            sizes.append(('v2_percent_size', 'exposure', 2 if pct >= high else 1 if pct >= 5 else 0, m,
                          f'Size of the stated share: {high}% or more is extensive, under 5% is limited.'))
    if sizes:
        found.append(max(sizes, key=lambda item: item[2]))
    return found


class _Shifted:
    """A regex match re-based onto the full passage (for matches found inside one sentence)."""
    def __init__(self, match, offset):
        self._match, self._offset = match, offset

    def group(self, *args):
        return self._match.group(*args)

    def start(self):
        return self._match.start() + self._offset

    def end(self):
        return self._match.end() + self._offset


NEAR_BLOCK = re.compile(r'\b(?:not|no|never|neither|nor|except|excepting|unless|other\s+than|save\s+for|could|might)\b(?:\W+\w+){0,3}\W*$', re.I)
HYPOTHETICAL = re.compile(r'\b(?:discuss(?:ed|ion|ing)?|hypothetical|suppose|assuming|proposed)\b|\?', re.I)


AFTER_BLOCK = re.compile(r'^\W*(?:\w+\W+){0,2}?(?:except\w*|unless|subject\s+to|provided\s+that|other\s+than|save\s+for)\b', re.I)


CLAUSE_NEGATION = re.compile(r'\b(?:not|no|never|neither|nor|nothing)\b[^,;:().!?]*$', re.I)
ABBREVIATION_DOT = re.compile(r'\b(?:Inc|Ltd|Corp|Co|Mr|Mrs|Dr|No|e\.g|i\.e)\.', re.I)
NOT_A_NEGATION = re.compile(r'\bno(?:t)?\s+(?:less|more|later|earlier|fewer|greater)\s+than\b|\bnot\s+to\s+exceed\b'
                            r'|\bshall\s+not\s+exceed\b|\bin\s+no\s+event\b|\bnon-\w+', re.I)


def v2_blocked(text, start, end=None):
    """Skip a match when a negation sits earlier in the same clause (no comma between),
    or an exception or hedge sits within three words of it."""
    window = NOT_A_NEGATION.sub(lambda m: ' ' * len(m.group()), text[max(0, start - 120):start])
    window = ABBREVIATION_DOT.sub(lambda m: m.group()[:-1] + ' ', window)
    before = bool(NEAR_BLOCK.search(text[max(0, start - 60):start])) or bool(CLAUSE_NEGATION.search(window))
    after = end is not None and bool(AFTER_BLOCK.search(text[end:end + 60]))
    return before or after


def v2_matches(text, category):
    found = []
    for rule_id, categories, signal, pattern, value, explanation in V2_RULES:
        if category in categories:
            for m in re.finditer(r'\b(?:' + pattern + r')\b', text, re.I):
                found.append((rule_id, signal, value, m, explanation))
    found += v2_computed(text, category)
    return found


# Clause types that are normally stated positively. If every occurrence of the core
# phrase is negated, excepted or hedged, the passage is not that clause and is deferred.
# (Types whose normal form is negative, like Non-Compete or "no third-party
# beneficiaries", are not listed.)
AFFIRMATIVE_CORE = {
    'Audit Rights': r'audit\w*|inspect\w*|examin\w*',
    'Exclusivity': r'exclusiv\w*',
    'License Grant': r'grant\w*|licen[cs]\w*|right\s+to\s+use',
    'Affiliate License-Licensee': r'grant\w*|licen[cs]\w*',
    'Affiliate License-Licensor': r'grant\w*|licen[cs]\w*',
    'Irrevocable Or Perpetual License': r'irrevocabl\w*|perpetu\w*',
    'Unlimited/All-You-Can-Eat-License': r'unlimited|any\s+number',
    'Revenue/Profit Sharing': r'royalt\w*|share\w*|pay\w*',
    'Rofr/Rofo/Rofn': r'first\s+(?:refusal|offer|negotiation)|option',
    'Source Code Escrow': r'escrow',
    'Joint Ip Ownership': r'joint\w*|co-?own\w*',
    'Liquidated Damages': r'liquidated|termination\s+fee|pay\w*',
    'Most Favored Nation': r'favou?r\w*|best|lowest',
    'Renewal Term': r'renew\w*|extend\w*',
    'Warranty Duration': r'warrant\w*',
    'Termination For Convenience': r'terminat\w*',
    'Ip Ownership Assignment': r'assign\w*|vest\w*|property|own\w*',
}
NONEXCLUSIVE = re.compile(r'\bnon(?:\s*-\s*|\s+)exclusive\w*', re.I)


def core_negated(text, category):
    pattern = AFFIRMATIVE_CORE.get(category)
    if not pattern:
        return False
    masked = NONEXCLUSIVE.sub(lambda m: ' ' * len(m.group()), text) if category == 'Exclusivity' else text
    hits = list(re.finditer(r'\b(?:' + pattern + r')\b', masked, re.I))
    return bool(hits) and all(match_is_uncertain(text, m.start(), m.end()) for m in hits)


def resolve_conflict(values):
    """Broad and narrow evidence for one signal meet in the middle, rounding toward caution."""
    return -(-sum(values) // len(values))


# Complex qualifications are deferred rather than interpreted by keyword alone.
UNCERTAINTY = re.compile(
    r'\b(?:not|no|never|neither|except\w*|unless|notwithstanding|provided that|'
    r'subject to|however|if|might|could|section|schedule|exhibit|whether|discuss(?:ed|ion|ing)?|hypothetical|suppose|assuming|proposed)\b', re.I)


# A matched positive limitation can itself contain "not" (e.g. "shall not exceed").
KNOWN_LIMITS = re.compile(r'\b(?:shall not exceed|not more than once)\b', re.I)


def rule_context(text, start, end):
    segments = list(_segments(text))
    indices = [index for index, (left, right) in enumerate(segments) if left < end and right > start]
    if not indices:
        return text
    first, last = min(indices), max(indices)
    left, right = segments[first][0], segments[last][1]
    context = text[left:right]
    if first:
        previous = text[segments[first - 1][0]:left]
        if re.search(r'\b(?:except|unless|notwithstanding|provided that|subject to)\b', previous, re.I):
            context = previous + context
    following = text[right:]
    if re.match(r'[\s.!?]*(?:except|unless|however|notwithstanding|provided that|subject to|this (?:cap|limit|limitation|restriction)|these (?:limits|limitations|restrictions))\b', following, re.I):
        context += following
    return context


INNER_NEGATION = re.compile(r'\b(?:not|no|never|neither|nor)\b', re.I)
ADJACENT_QUALIFIER = re.compile(r'\b(?:except\w*|unless|notwithstanding|provided\s+that|however|subject\s+to)\b', re.I)


def match_is_uncertain(text, start, end):
    # v2: a negation, exception or hedge right before the match, a qualifying
    # sentence next to it, or hypothetical wording defers a rule. Ordinary
    # qualifiers elsewhere in the same sentence no longer do.
    context = rule_context(text, start, end)
    segments = list(_segments(text))
    own = [(left, right) for left, right in segments if left < end and right > start]
    own_text = text[own[0][0]:own[-1][1]] if own else text
    adjacent = context.replace(own_text, ' ', 1) if own_text in context else ''
    return (v2_blocked(text, start, end) or bool(HYPOTHETICAL.search(context))
            or bool(ADJACENT_QUALIFIER.search(adjacent)))


def load_profiles(path=PROFILE_PATH):
    data = json.loads(Path(path).read_text())
    profiles = data['profiles']
    if set(profiles) != set(load_categories()):
        raise ValueError('Profiles must match all 41 categories')
    for profile in profiles.values():
        scores = profile['initial_scores']
        if set(scores) != set(SIGNALS) or any(type(score) is not int or not 0 <= score <= 2 for score in scores.values()):
            raise ValueError('Profile scores must be integers from 0 to 2')
    return data


def risk_level(total):
    if type(total) is not int or not 0 <= total <= 8:
        raise ValueError('Total must be an integer from 0 to 8')
    return 'Low' if total <= 2 else 'Medium' if total <= 5 else 'High'


def category_evidence_supported(text, category):
    """Relevance only, not interpretation or a new severity rule.

    Ignore headings; require operative transfer terms or liability/remedy
    limitations in the same sentence. Existing uncertainty checks still apply.
    Other categories retain their existing eligibility policy.
    """
    if category == 'Audit Rights':
        return audit_permission_present(text)
    if category == 'Exclusivity':
        # Only reject the two known non-operative forms, and retain passages
        # containing a separate positive commitment (including mixed periods).
        nonexclusive_pattern = r'\bnon(?:\s*-\s*|\s+)exclusive\b'
        # Mask only non-exclusive wording while checking for a separate
        # positive commitment. Preserve original evidence and offsets.
        commitment_text = re.sub(nonexclusive_pattern, lambda match: ' ' * len(match.group()), text, flags=re.I)
        exclusive = r'\bexclusiv(?:e|ely)\b'
        commitment = re.search(
            r'\b(?:shall|will|must|is|are|agrees?\s+to)\b[^.!?;]{0,180}' + exclusive + r'|'
            r'\b(?:grants?|appoints?)\b[^.!?;]{0,100}' + exclusive + r'|'
            r'\bpurchases?\b[^.!?;]{0,100}\bexclusively\b', commitment_text, re.I)
        nonexclusive = re.search(nonexclusive_pattern, text, re.I)
        definition = re.search(r'\b(?:means|defined\s+as|deemed)\b', text, re.I)
        return bool(commitment) or not (nonexclusive or definition)
    if category not in {'Anti-Assignment', 'Cap On Liability'}:
        return True
    for left, right in _segments(text):
        sentence = text[left:right].strip()
        if is_heading(sentence, category):
            continue
        if category == 'Anti-Assignment':
            transfer = re.search(r'\b(?:assign(?:ment|ed|ee|ees)?|transfer(?:red|able|s)?)\b', sentence, re.I)
            terms = re.search(
                r'\b(?:consent\w*|approv\w*|prohibit\w*|restrict\w*|void|notify|notification|'
                r'non[- ]assignable|non[- ]transferable|may\s+(?:not\s+)?(?:assign|transfer)|'
                r'(?:assignments?|transfers?)\s+(?:is|are|shall\s+be)\s+(?:permitted|allowed)|'
                r'fully\s+transferable|entitled\s+to\s+(?:assign|transfer)|'
                r'remain\s+(?:liable|bound)|agree\s+in\s+writing\s+to\s+be\s+bound)\b', sentence, re.I)
            if transfer and terms:
                return True
        else:
            if re.search(
                    r'\b(?:liabilit(?:y|ies)|damages)\b(?!\s+insurance\b)[^.!?;]{0,240}\b(?:limited\s+to|capped\s+at|shall\s+not\s+exceed)\b|'
                    r'\bremedies\s+shall\s+be\s+limited\s+to\b|'
                    r'\bin\s+no\s+event\b[^.!?;]{0,240}\b(?:liability|liable)\b[^.!?;]{0,160}\b(?:exceed|damages)\b|'
                    r'\b(?:sole|exclusive)\s+(?:(?:obligation|liability)\s+and\s+)?remed(?:y|ies)\b[^.!?;]{0,240}\b(?:is|are|shall|will)\b|'
                    r'\b(?:entire|sole)\s+liability\b[^.!?;]{0,240}\b(?:is|shall|will)\b|'
                    r'\b(?:states|constitutes)\s+the\s+entire\s+liability\b|'
                    r'\blimitation\s+of\s+liability\b[^.!?;]{0,240}\b(?:shall|is|applies)\b|'
                    r'\b(?:neither\s+party|\w+\s+shall\s+not)\s+(?:be\s+)?liable\b',
                    sentence, re.I):
                return True
    return False


def score_evidence(evidence, profiles=None):
    """Score one record returned by extract_evidence, preserving its provenance."""
    profiles = load_profiles() if profiles is None else profiles
    category = evidence['category']
    profile = profiles['profiles'][category]
    text = evidence['original_text']
    if not isinstance(text, str) or not text.strip():
        raise ValueError('Evidence text must not be empty')
    start = evidence['char_start']
    if type(start) is not int or start < 0 or evidence['char_end'] - start != len(text):
        raise ValueError('Evidence offsets do not match text')
    scores = profile['initial_scores'].copy()
    reasons = set(evidence.get('review_reasons', []))
    limitations = set(evidence.get('limitations', []))
    ordinary = {'heuristic_boundaries', 'provisional_rubric_and_wording_rules', 'no_wording_rule_matched'}
    limitations.update(reasons & ordinary)
    reasons -= ordinary
    limitations.add('provisional_rubric_and_wording_rules')
    rules = [rule for rule in RULES if category in rule[1]]
    if category in SCOPE_CUES:
        broad, narrow = SCOPE_CUES[category]
        rules += [
            ('broad_scope', (category,), 'scope', broad, 2, 'Explicit broad coverage.'),
            ('narrow_scope', (category,), 'scope', narrow, 0, 'Explicit restricted coverage.'),
        ]
    # v2: only hypothetical or discussion wording makes the whole passage uncertain.
    uncertain = bool(HYPOTHETICAL.search(text))
    if UNCERTAINTY.search(KNOWN_LIMITS.sub('stated limit', text)):
        limitations.add('qualifying_language_present')
    matches = []
    for rule_id, _, signal, pattern, value, explanation in rules:
        for match in re.finditer(r'\b(?:' + pattern.replace(' ', r'\s+') + r')\b', text, re.I):
            matches.append({
                'rule_id': category + ':' + rule_id, 'signal': signal,
                'proposed_score': value, 'quote': match.group(),
                'char_start': start + match.start(), 'char_end': start + match.end(),
                'explanation': explanation,
                'context_uncertain': match_is_uncertain(text, match.start(), match.end()) or bool(
                    INNER_NEGATION.search(KNOWN_LIMITS.sub('stated limit', match.group()))) or (
                    rule_id == 'audit_all_financial_records' and bool(re.search(
                        r'\b(?:only|solely|limited to|relevant to|relating to)\b', rule_context(text, match.start(), match.end()), re.I))),
                'context_only': rule_id in CONTEXT_ONLY_RULES,
            })
    for rule_id, signal, value, match, explanation in v2_matches(text, category):
        matches.append({
            'rule_id': category + ':' + rule_id, 'signal': signal,
            'proposed_score': value, 'quote': match.group(),
            'char_start': start + match.start(), 'char_end': start + match.end(),
            'explanation': explanation,
            'context_uncertain': match_is_uncertain(text, match.start(), match.end()),
            'context_only': False,
        })
    if category == 'License Grant' and re.search(r'\bworld[- ]?wide\b', text, re.I) and any(
            m['rule_id'].endswith((':license_purpose_restricted', ':license_use_restricted', ':v2_use_restricted')) for m in matches):
        reasons.add('license_scope_dimensions_conflict')
    unlocalized = evidence.get('localization') != 'heuristic_passage' or evidence.get('usable_for_scoring') is False
    blocked = unlocalized or (category == 'License Grant' and bool(license_nonoperative_reason(text)))
    if uncertain:
        reasons.add('negation_condition_or_reference_unresolved')
    if unlocalized:
        reasons.add('wording_adjustments_deferred_for_unlocalized_text')
    signal_sources = dict.fromkeys(SIGNALS, 'profile_default_unverified')
    for signal in SIGNALS:
        signal_matches = [match for match in matches if match['signal'] == signal]
        eligible = [match for match in signal_matches if not match['context_uncertain'] and not match['context_only']]
        values = {match['proposed_score'] for match in eligible}
        conflict = len(values) > 1
        if conflict:
            reasons.add('conflicting_rules_resolved:' + signal)
        apply = bool(values) and not blocked
        if apply:
            scores[signal] = resolve_conflict(sorted(values))
            signal_sources[signal] = 'wording_rule_provisional'
        for match in signal_matches:
            match['status'] = ('deferred_uncertainty' if blocked or match['context_uncertain']
                               else 'observed_context_only' if match['context_only']
                               else 'applied')
            match['starting_score'] = profile['initial_scores'][signal]
            match['final_score'] = scores[signal]
    if not matches:
        limitations.add('no_wording_rule_matched')
    if any(match['context_only'] for match in matches):
        reasons.add('context_does_not_establish_signal')
    if any(match['context_uncertain'] for match in matches):
        reasons.add('wording_adjustment_requires_context')
    substantive = category not in INFORMATIONAL and category != 'Competitive Restriction Exception'
    if substantive and signal_sources['severity'] == 'profile_default_unverified':
        limitations.add('business_consequence_unverified')
    if substantive and signal_sources['imbalance'] == 'profile_default_unverified':
        limitations.add('party_balance_unknown_not_confirmed')
    financial_categories = {'Insurance', 'Minimum Commitment', 'Revenue/Profit Sharing',
                            'Liquidated Damages', 'Cap On Liability', 'Uncapped Liability'}
    if category in financial_categories:
        if signal_sources['exposure'] == 'profile_default_unverified':
            reasons.add('financial_exposure_unverified')
        elif scores['exposure'] == 1:
            reasons.add('financial_materiality_unknown')
    eligible_for_triage = evidence.get('usable_for_scoring', not blocked) and not uncertain
    if not eligible_for_triage:
        reasons.add('numeric_triage_deferred_for_uncertainty')
    if core_negated(text, category):
        eligible_for_triage = False
        reasons.add('core_provision_negated_or_qualified')
    if substantive and definition_only(text):
        eligible_for_triage = False
        substantive = False
        reasons.add('definition_only_not_operative')
    elif substantive and acknowledgment_only(text):
        eligible_for_triage = False
        substantive = False
        reasons.add('acknowledgment_only_not_operative')
    elif category in CATEGORY_TERMS and not re.search(CATEGORY_TERMS[category], text, re.I):
        eligible_for_triage = False
        substantive = False
        reasons.add('clause_type_terms_absent')
    if category == 'Uncapped Liability' and not any(
            match['rule_id'].endswith((':liability_unbounded', ':v2_liability_unbounded')) and match['status'] == 'applied'
            for match in matches):
        eligible_for_triage = False
        reasons.add('unlimited_liability_not_established')
    if not category_evidence_supported(text, category):
        eligible_for_triage = False
        substantive = False
        reasons.add('category_relevant_provision_not_established')
    if category == 'License Grant' and (reason := license_nonoperative_reason(text)):
        eligible_for_triage = False
        substantive = False
        reasons.add(reason)
    insurance_matches = list(re.finditer(
            r'\b(?:shall|must|agrees? to|will|required to)\s+(?:at (?:its|their) (?:own )?expense,?\s+)?(?:maintain|carry|obtain|procure|provide|purchase)\b[^.!?;]{0,100}\binsurance\b', text, re.I))
    if category == 'Insurance' and not any(not match_is_uncertain(text, match.start(), match.end()) for match in insurance_matches):
        eligible_for_triage = False
        reasons.add('substantive_insurance_obligation_not_established')
    if category == 'License Grant' and re.search(
            r'\b(?:fully\s+licensed|licensed\s+and\s+registered|licensing\s+status)\b', text, re.I):
        grants = list(re.finditer(r'\bgrants?\b[^.!?;]{0,160}\b(?:rights?|licen[cs]e)\b', text, re.I))
        if not any(not match_is_uncertain(text, match.start(), match.end()) for match in grants):
            eligible_for_triage = False
            substantive = False
            reasons.add('licensing_status_is_not_a_rights_grant')
    total = sum(scores.values())
    return {
        **evidence,
        'starting_scores': profile['initial_scores'].copy(),
        'substantive_evidence': substantive, 'usable_for_scoring': eligible_for_triage,
        'numeric_score_status': 'provisional' if eligible_for_triage else 'deferred_review',
        'risk_scores': scores, 'risk_total': total, 'risk_level': risk_level(total),
        'risk_status': 'provisional_heuristic_not_human_reviewed',
        'signal_sources': signal_sources, 'rule_matches': matches,
        'profile_version': profiles['profile_version'], 'rule_version': RULE_VERSION,
        'needs_review': bool(reasons), 'review_reasons': sorted(reasons),
        'limitations': sorted(limitations),
    }


def score_clauses(evidence_records):
    profiles = load_profiles()
    return [score_evidence(record, profiles) for record in evidence_records]
