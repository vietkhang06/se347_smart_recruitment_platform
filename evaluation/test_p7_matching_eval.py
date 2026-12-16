"""Regression tests for the P7 threshold and stability evaluation protocol."""

import pytest

from evaluation.evaluate_matching import compute_dcg, compute_tie_aware_ndcg
from evaluation.run_p7_matching_eval import (
    _assert_disjoint,
    compare_rounds,
    pilot_threshold_sweep,
    run_evaluation,
)


def test_preregistered_pilot_selection_excludes_unresolved_labels():
    pairs = [{"hybrid_score": score, "shortlist_eligible": label}
             for score, label in ((80, True), (65, True), (60, False), (99, None))]
    rows, threshold = pilot_threshold_sweep(pairs)
    assert threshold == 65
    selected = next(row for row in rows if row["shortlist_threshold"] == threshold)
    assert selected["unresolved_pairs_pending_reviewer"] == 1
    assert selected["confusion_matrix"] == {"TP": 2, "FP": 0, "FN": 0, "TN": 1}


def test_selection_uses_higher_threshold_to_break_equal_metrics():
    _, threshold = pilot_threshold_sweep([{"hybrid_score": 74, "shortlist_eligible": True}])
    assert threshold == 70


def test_evaluation_splits_have_one_way_calibration_and_full_rounds():
    report = run_evaluation(rounds=2)
    for profile in report["profiles"].values():
        pilot, holdout = profile["pilot"], profile["holdout"]
        assert pilot["ranking"]["total_pairs_evaluated"] == 18
        assert holdout["ranking"]["total_pairs_evaluated"] == 15
        assert pilot["classification"]["pilot_selected"]["evaluated_pairs"] == 16
        assert holdout["classification"]["pilot_selected"]["evaluated_pairs"] == 15
        assert holdout["classification"]["pilot_selected"]["shortlist_threshold"] == profile["pilot_selected_threshold"]
        for split in (pilot, holdout):
            assert split["stability"]["rounds"] == 2
            assert split["stability"]["all_full_results_identical"]
            assert split["stability"]["observed_pair_order_reversals_vs_first_round"] == 0


def test_split_rejects_equivalent_cv_text_even_with_different_ids():
    a = {"jobs": [{"jd_id": "first", "job_requirements": "x"}],
         "pairs": [{"pair_id": "first", "cv_id": "first", "cv_text": "A CV body"}]}
    b = {"jobs": [{"jd_id": "second", "job_requirements": "y"}],
         "pairs": [{"pair_id": "second", "cv_id": "second", "cv_text": "a cv  BODY"}]}
    with pytest.raises(ValueError, match="cv_text"):
        _assert_disjoint(a, b)


def test_stability_counts_actual_pair_order_reversals_and_score_drift():
    def result(order, scores):
        pairs = [{"pair_id": pair, "rule_score": scores[pair], "hybrid_score": scores[pair]} for pair in order]
        return {"per_pair_results": pairs, "per_job_breakdown": [{"job_id": "j", "ranked_candidates": pairs}]}

    before = result("abc", {"a": 80, "b": 60, "c": 50})
    after = result("cab", {"a": 70, "b": 60, "c": 90})
    stats = compare_rounds([before, after])
    assert stats["observed_rank_change_rounds"] == 1
    assert stats["observed_pair_order_reversals_vs_first_round"] == 2
    assert not stats["all_scores_identical"]
    assert stats["max_reported_score_population_stddev"] == 20


def test_tie_aware_ndcg_handles_large_tie_crossing_top_k():
    candidates = [{"hybrid_score": 80, "relevance_grade": 4}] + [
        {"hybrid_score": 50, "relevance_grade": grade} for grade in [3] * 25 + [0] * 25
    ]
    result = compute_tie_aware_ndcg(candidates, k=3)
    ideal = compute_dcg([4, 3, 3])
    worst = compute_dcg([4, 0, 0]) / ideal
    assert result["min_ndcg"] == round(worst, 4)
    assert result["max_ndcg"] == 1
    assert result["expected_ndcg"] == round((1 + worst) / 2, 4)
    assert result["has_top_k_ties"]
