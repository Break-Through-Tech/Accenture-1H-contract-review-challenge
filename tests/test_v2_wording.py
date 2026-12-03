"""v0.13 real-wording rules. Sentences are written in the style of CUAD training-split
clauses; none are copied from the validation or test contracts."""
import unittest

from test_contextual_scoring import score
from risk_scoring.scoring import (CATEGORY_TERMS, V2_RULES, acknowledgment_only, definition_only,
                                  load_profiles, resolve_conflict)


class RealWordingRuleTests(unittest.TestCase):
    def test_rules_are_well_formed(self):
        categories = set(load_profiles()['profiles'])
        for rule_id, rule_categories, signal, _, value, _ in V2_RULES:
            self.assertTrue(rule_id.startswith('v2_'))
            self.assertIn(signal, ('severity', 'scope', 'imbalance', 'exposure'))
            self.assertIn(value, (0, 1, 2))
            self.assertTrue(set(rule_categories) <= categories)
        self.assertTrue(set(CATEGORY_TERMS) <= categories)

    def test_conflicts_meet_in_the_middle_rounding_up(self):
        self.assertEqual(resolve_conflict([0, 2]), 1)
        self.assertEqual(resolve_conflict([0, 1]), 1)
        self.assertEqual(resolve_conflict([1, 2]), 2)
        self.assertEqual(resolve_conflict([2]), 2)

    def test_ip_assignment_wording(self):
        result = score('Consultant hereby assigns to Company all right, title and interest in any improvements and derivative works.',
                       'Ip Ownership Assignment')
        self.assertEqual(result['risk_scores']['severity'], 2)
        self.assertEqual(result['risk_scores']['scope'], 2)
        self.assertTrue(result['usable_for_scoring'])

    def test_non_compete_length_after_termination(self):
        long = score('During the Term and for a period of three (3) years thereafter, Seller shall not compete with Buyer anywhere in the world.', 'Non-Compete')
        short = score('During the Term and for six (6) months after termination, Seller shall not engage in a competing business.', 'Non-Compete')
        self.assertEqual(long['risk_scores']['scope'], 2)
        self.assertEqual(short['risk_scores']['scope'], 1)
        self.assertEqual(long['risk_scores']['severity'], 2)

    def test_royalty_size_takes_the_larger_reading(self):
        result = score('Licensee shall pay a royalty equal to thirty percent (30%) of Net Sales, but not less than $50 per unit.',
                       'Revenue/Profit Sharing')
        self.assertEqual(result['risk_scores']['exposure'], 2)
        small = score('Licensee shall pay a royalty of two percent (2%) of Net Sales.', 'Revenue/Profit Sharing')
        self.assertEqual(small['risk_scores']['exposure'], 0)

    def test_money_amounts(self):
        big = score('Customer shall purchase a minimum of $2,500,000 of Products in each Contract Year.', 'Minimum Commitment')
        small = score('Customer shall purchase Products worth at least $20,000 per year.', 'Minimum Commitment')
        self.assertEqual(big['risk_scores']['exposure'], 2)
        self.assertEqual(small['risk_scores']['exposure'], 0)

    def test_cap_and_carve_outs(self):
        cap = score("Each party's aggregate liability shall not exceed the fees paid in the prior twelve months.", 'Cap On Liability')
        carve = score("Each party's aggregate liability shall not exceed the fees paid, except for a party's indemnification obligations.",
                      'Cap On Liability')
        self.assertEqual(cap['risk_scores']['exposure'], 1)
        self.assertEqual(carve['risk_scores']['exposure'], 2)
        uncapped = score('The limitations in this Section shall not apply to breaches of confidentiality.', 'Uncapped Liability')
        self.assertTrue(uncapped['usable_for_scoring'])
        self.assertEqual(uncapped['risk_scores']['exposure'], 2)

    def test_termination_for_convenience_notice_and_balance(self):
        one_sided = score('Company may terminate this Agreement at any time without cause upon thirty (30) days written notice.',
                          'Termination For Convenience')
        long_notice = score('Either party may terminate this Agreement for convenience upon one hundred eighty (180) days prior written notice.',
                            'Termination For Convenience')
        self.assertEqual((one_sided['risk_scores']['severity'], one_sided['risk_scores']['imbalance']), (2, 2))
        self.assertEqual((long_notice['risk_scores']['severity'], long_notice['risk_scores']['imbalance']), (1, 0))

    def test_change_of_control_consequence(self):
        result = score('Upon a change of control of Licensee, Licensor may terminate this Agreement immediately.', 'Change Of Control')
        notice = score('Licensee shall notify Licensor within ten days after any merger or acquisition.', 'Change Of Control')
        self.assertEqual(result['risk_scores']['severity'], 2)
        self.assertEqual(notice['risk_scores']['severity'], notice['starting_scores']['severity'])

    def test_negation_near_the_match_blocks(self):
        for text in ['Licensor does not grant a worldwide license.',
                     'Nothing in this Agreement grants Licensee a worldwide license.']:
            self.assertEqual(score(text, 'License Grant')['risk_scores']['scope'], 1)

    def test_unrelated_qualifier_elsewhere_does_not_block(self):
        text = 'Subject to the terms of this Agreement, Licensor grants Licensee a worldwide, perpetual license.'
        result = score(text, 'License Grant')
        self.assertEqual(result['risk_scores']['scope'], 2)
        self.assertTrue(result['usable_for_scoring'])

    def test_definitions_acknowledgments_and_off_topic_passages_excluded(self):
        self.assertTrue(definition_only('"Term" means the Initial Term and any Renewal Term.'))
        self.assertFalse(definition_only('"Term" means the Initial Term, and Licensee shall pay all fees.'))
        self.assertTrue(acknowledgment_only("Licensee acknowledges Licensor's right, title and interest in the Marks."))
        for text, category, reason in [
                ('"Renewal Term" means each one-year extension of the Initial Term.', 'Renewal Term', 'definition_only_not_operative'),
                ("Licensee acknowledges Licensor's right, title and interest in the Marks.", 'Covenant Not To Sue', 'acknowledgment_only_not_operative'),
                ('The marketing plan shall include sales forecasts for each country.', 'Insurance', 'clause_type_terms_absent')]:
            result = score(text, category)
            self.assertFalse(result['usable_for_scoring'])
            self.assertIn(reason, result['review_reasons'])

    def test_negated_core_provision_is_deferred(self):
        result = score('Distributor shall not be the exclusive distributor of the Products.', 'Exclusivity')
        self.assertFalse(result['usable_for_scoring'])
        self.assertIn('core_provision_negated_or_qualified', result['review_reasons'])
        positive = score('Company appoints Distributor as its exclusive distributor of the Products in the Territory.', 'Exclusivity')
        self.assertTrue(positive['usable_for_scoring'])

    def test_party_names_do_not_change_scores(self):
        text = 'Alpha may terminate this Agreement at any time without cause. Alpha hereby assigns all improvements to Beta.'
        swapped = text.replace('Alpha', 'TEMP').replace('Beta', 'Alpha').replace('TEMP', 'Beta')
        for category in ['Termination For Convenience', 'Ip Ownership Assignment']:
            self.assertEqual(score(text, category)['risk_scores'], score(swapped, category)['risk_scores'])


if __name__ == '__main__':
    unittest.main()
