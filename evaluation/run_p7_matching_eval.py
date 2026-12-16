"""Evaluate P7 matching locally without changing the historical freeze artifacts."""

import argparse
import hashlib
import json
import platform
import statistics
import sys
from fractions import Fraction
from itertools import combinations
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
for path in (ROOT, ROOT / "ai-worker"):
    if str(path) not in sys.path:
        sys.path.insert(0, str(path))

from app.services.normalizer import NORMALIZER_VERSION
from app.services.providers import DETERMINISTIC_EMBEDDING_MODEL, RULE_ALGORITHM_VERSION
from evaluation.evaluate_matching import DATASET_PATH, classification_at_threshold, evaluate_dataset

HOLDOUT_PATH = DATASET_PATH.with_name("synthetic_holdout_cv_jd_eval_dataset.json")
PROFILES = {"rule_only": (1.0, 0.0), "offline_hybrid": (0.6, 0.4)}
THRESHOLDS = (50, 60, 65, 70, 75, 80, 85)


def _read_split(path):
    raw = path.read_bytes().replace(b"\r\n", b"\n")
    data = json.loads(raw)
    job_ids = {job["jd_id"] for job in data["jobs"]}
    pairs = data["pairs"]
    pair_ids = {pair["pair_id"] for pair in pairs}
    if not job_ids or len(job_ids) != len(data["jobs"]) or not pairs or len(pair_ids) != len(pairs):
        raise ValueError(f"{path.name}: expected nonempty jobs and pairs with unique ids")
    if {pair["jd_id"] for pair in pairs} != job_ids:
        raise ValueError(f"{path.name}: every pair must reference a known job and every job must have candidates")
    for pair in pairs:
        if type(pair["relevance_grade"]) is not int or not 0 <= pair["relevance_grade"] <= 4:
            raise ValueError(f"{path.name}: invalid relevance grade for {pair['pair_id']}")
        if pair["shortlist_eligible"] is not None and type(pair["shortlist_eligible"]) is not bool:
            raise ValueError(f"{path.name}: invalid shortlist label for {pair['pair_id']}")
    if not {False, True} <= {pair["shortlist_eligible"] for pair in pairs}:
        raise ValueError(f"{path.name}: the classification split needs positive and negative labels")
    return data, hashlib.sha256(raw).hexdigest()


def _assert_disjoint(pilot, holdout):
    def check_values(records_a, records_b, key):
        def normalized_keys(records):
            return {" ".join(record[key].casefold().split()) for record in records}
        if normalized_keys(records_a) & normalized_keys(records_b):
            raise ValueError(f"Pilot and holdout overlap on {key}")

    check_values(pilot["jobs"], holdout["jobs"], "jd_id")
    check_values(pilot["jobs"], holdout["jobs"], "job_requirements")
    for key in ("pair_id", "cv_id", "cv_text"):
        check_values(pilot["pairs"], holdout["pairs"], key)


def pilot_threshold_sweep(scored_pairs):
    """Select by exact pilot F1, then recall, then the higher threshold."""
    sweep = [classification_at_threshold(scored_pairs, threshold) for threshold in THRESHOLDS]

    def selection_key(row):
        counts = row["confusion_matrix"]
        tp, fp, fn = counts["TP"], counts["FP"], counts["FN"]
        return (
            Fraction(2 * tp, max(1, 2 * tp + fp + fn)),
            Fraction(tp, max(1, tp + fn)),
            row["shortlist_threshold"],
        )

    return sweep, max(sweep, key=selection_key)["shortlist_threshold"]


def _ranking(result):
    return {job["job_id"]: [pair["pair_id"] for pair in job["ranked_candidates"]]
            for job in result["per_job_breakdown"]}


def compare_rounds(results):
    baseline = _ranking(results[0])
    rank_change_rounds = reversals = 0
    for result in results[1:]:
        ranking = _ranking(result)
        rank_change_rounds += ranking != baseline
        for job, original in baseline.items():
            positions = {pair: idx for idx, pair in enumerate(ranking[job])}
            reversals += sum(positions[a] > positions[b] for a, b in combinations(original, 2))

    score_runs = [{pair["pair_id"]: (pair["rule_score"], pair["hybrid_score"])
                   for pair in result["per_pair_results"]} for result in results]
    pair_score_stats = {}
    for pair_id in score_runs[0]:
        stats = {}
        for idx, score_key in enumerate(("rule_score", "reported_score")):
            values = [run[pair_id][idx] for run in score_runs]
            stats[score_key] = {"min": min(values), "max": max(values), "population_stddev": statistics.pstdev(values)}
        pair_score_stats[pair_id] = stats

    return {
        "rounds": len(results),
        "all_scores_identical": all(run == score_runs[0] for run in score_runs),
        "all_full_results_identical": all(result == results[0] for result in results),
        "observed_rank_change_rounds": rank_change_rounds,
        "observed_pair_order_reversals_vs_first_round": reversals,
        "ranking_consistency_rate": (len(results) - rank_change_rounds) / len(results),
        "max_reported_score_population_stddev": max(s["reported_score"]["population_stddev"] for s in pair_score_stats.values()),
        "per_pair_score_stats": pair_score_stats,
    }


def run_evaluation(rounds=30, pilot_path=DATASET_PATH, holdout_path=HOLDOUT_PATH):
    if rounds < 1:
        raise ValueError("rounds must be positive")
    pilot, pilot_sha = _read_split(pilot_path)
    holdout, holdout_sha = _read_split(holdout_path)
    _assert_disjoint(pilot, holdout)
    holdout_source = holdout.get("label_source")
    if not isinstance(holdout_source, str) or not holdout_source.strip():
        raise ValueError("Holdout dataset must declare label_source")
    report = {
        "scope": "Deterministic in-process Python matching; neither live semantic quality nor backend evaluation.",
        "versions": {"normalizer": NORMALIZER_VERSION, "rule_algorithm": RULE_ALGORITHM_VERSION,
                     "synthetic_embedding_model": DETERMINISTIC_EMBEDDING_MODEL, "python": platform.python_version()},
        "method": {"rounds": rounds, "comparison": "fresh full scoring for each split and profile each round",
                   "selection": "Maximize pilot F1, then pilot recall, then higher threshold; no holdout tuning.",
                   "configured_thresholds": {"review": 50, "shortlist": 70}, "prediction_rule": "score >= threshold",
                   "tie_break": "descending score, ascending pair ID; pairwise ties get 0.5 credit; expected NDCG@3 averages ties",
                   "offline_fusion": "Python round(rule_weight * rule_score + semantic_weight * synthetic_score); no backend or live provider"},
        "datasets": {
            "pilot": {"version": pilot["dataset_version"], "sha256_lf_normalized": pilot_sha,
                      "label_source": "Historical proposed annotations; unresolved shortlist labels are excluded from classification."},
            "holdout": {"version": holdout["dataset_version"], "sha256_lf_normalized": holdout_sha,
                        "label_source": holdout_source},
        },
        "profiles": {},
    }
    for name, weights in PROFILES.items():
        pilot_results = [evaluate_dataset(pilot_path, *weights, include_rule_details=True) for _ in range(rounds)]
        sweep, selected = pilot_threshold_sweep(pilot_results[0]["per_pair_results"])
        # The selected threshold is already fixed before evaluating any holdout scores.
        holdout_results = [evaluate_dataset(holdout_path, *weights, include_rule_details=True) for _ in range(rounds)]
        profile = {
            "weights": dict(zip(("rule_weight", "semantic_weight"), weights)),
            "pilot_threshold_sweep": sweep,
            "pilot_selected_threshold": selected,
        }
        for split, results in (("pilot", pilot_results), ("holdout", holdout_results)):
            first = results[0]
            pairs = first["per_pair_results"]
            profile[split] = {
                "ranking": first["overall_summary"],
                "score_separation": first["score_separation"],
                "per_job_metrics": [{key: value for key, value in job.items() if key != "ranked_candidates"}
                                    for job in first["per_job_breakdown"]],
                "per_pair_results": pairs,
                "classification": {"configured_review": classification_at_threshold(pairs, 50),
                                   "configured_shortlist": first["classification"],
                                   "pilot_selected": classification_at_threshold(pairs, selected)},
                "stability": compare_rounds(results),
            }
        report["profiles"][name] = profile
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--rounds", type=int, default=30)
    parser.add_argument("--output", type=Path, help="Write JSON; defaults to stdout.")
    args = parser.parse_args()
    if args.rounds < 1:
        parser.error("--rounds must be positive")
    report = run_evaluation(args.rounds)
    rendered = json.dumps(report, indent=2, ensure_ascii=False) + "\n"
    if args.output:
        args.output.write_text(rendered, encoding="utf-8")
    else:
        print(rendered, end="")
    return 0 if all(profile[split]["stability"]["all_full_results_identical"]
                    for profile in report["profiles"].values() for split in ("pilot", "holdout")) else 1


if __name__ == "__main__":
    raise SystemExit(main())
