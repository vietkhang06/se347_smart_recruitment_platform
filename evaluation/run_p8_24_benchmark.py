"""P8-24 locked quality benchmark: Precision/Recall/F1, NDCG@3, stability, and error analysis."""

import argparse
import hashlib
import json
import platform
import sys
from itertools import combinations
from pathlib import Path
from typing import Any, Dict, List

REPO_ROOT = Path(__file__).resolve().parents[1]
AI_WORKER_DIR = REPO_ROOT / "ai-worker"
EVAL_DIR = REPO_ROOT / "evaluation"
DATASETS_DIR = EVAL_DIR / "datasets"
for p in (str(REPO_ROOT), str(AI_WORKER_DIR)):
    if p not in sys.path:
        sys.path.insert(0, p)

from app.services.normalizer import NORMALIZER_VERSION
from app.services.providers import DETERMINISTIC_EMBEDDING_MODEL, RULE_ALGORITHM_VERSION
from evaluation.evaluate_matching import classification_at_threshold, evaluate_dataset
from evaluation.run_p7_matching_eval import compare_rounds

DATASETS = {
    "pilot": DATASETS_DIR / "pilot_cv_jd_eval_dataset.json",
    "synthetic_holdout": DATASETS_DIR / "synthetic_holdout_cv_jd_eval_dataset.json",
    "p8_24_locked": DATASETS_DIR / "p8_24_locked_cv_jd_eval_dataset.json",
}
PROFILES = {"rule_only": (1.0, 0.0), "offline_hybrid": (0.6, 0.4)}
THRESHOLDS = (50, 60, 65, 70, 75, 80, 85)


def _sha256_lf(path: Path) -> str:
    return hashlib.sha256(path.read_bytes().replace(b"\r\n", b"\n")).hexdigest()


def _classify_error_cause(pair_res: Dict[str, Any], raw_pair: Dict[str, Any], err_type: str) -> str:
    rationale_note = (raw_pair.get("annotation_rationale") or "").lower()
    details = pair_res.get("rule_details", {})
    if err_type == "FN":
        if "outside canonical taxonomy" in rationale_note or "vocabulary gap" in rationale_note:
            return "taxonomy_vocabulary_gap"
        if details.get("experience_basis") == "unknown":
            return "missing_duration_in_cv_conservative_penalty"
        if pair_res.get("experience_gated"):
            return "tenure_gating_strict"
        if pair_res.get("semantic_score", 0) < 55 and pair_res.get("rule_score", 0) >= 70:
            return "synthetic_sha256_noise_drag"
        return "strict_threshold_or_missing_skill"
    if err_type == "FP":
        if pair_res.get("skills_score") == 100 and (pair_res.get("experience_score") or 0) < 100:
            return "short_tenure_high_skill_score_linear_formula"
        if pair_res.get("missing_skills"):
            return "high_score_despite_missing_required_skills"
        if pair_res.get("semantic_score", 0) > 60 and pair_res.get("rule_score", 0) < 70:
            return "synthetic_sha256_noise_inflation"
        return "threshold_too_lenient"
    return "ranking_inversion"


def _error_analysis(eval_res: Dict[str, Any], raw_dataset: Dict[str, Any], threshold: int = 70) -> Dict[str, Any]:
    raw_by_id = {p["pair_id"]: p for p in raw_dataset["pairs"]}
    fp_cases: List[Dict[str, Any]] = []
    fn_cases: List[Dict[str, Any]] = []
    for pair in eval_res["per_pair_results"]:
        label = pair["shortlist_eligible"]
        if label is None:
            continue
        predicted = pair["hybrid_score"] >= threshold
        raw_pair = raw_by_id[pair["pair_id"]]
        if predicted and label is False:
            fp_cases.append({
                "pair_id": pair["pair_id"],
                "jd_id": pair["jd_id"],
                "relevance_grade": pair["relevance_grade"],
                "score": pair["hybrid_score"],
                "rule_score": pair["rule_score"],
                "skills_score": pair["skills_score"],
                "experience_score": pair["experience_score"],
                "semantic_score": pair["semantic_score"],
                "missing_skills": pair["missing_skills"],
                "experience_basis": pair.get("rule_details", {}).get("experience_basis"),
                "cause": _classify_error_cause(pair, raw_pair, "FP"),
                "annotation_rationale": raw_pair.get("annotation_rationale", ""),
            })
        elif not predicted and label is True:
            fn_cases.append({
                "pair_id": pair["pair_id"],
                "jd_id": pair["jd_id"],
                "relevance_grade": pair["relevance_grade"],
                "score": pair["hybrid_score"],
                "rule_score": pair["rule_score"],
                "skills_score": pair["skills_score"],
                "experience_score": pair["experience_score"],
                "semantic_score": pair["semantic_score"],
                "missing_skills": pair["missing_skills"],
                "experience_basis": pair.get("rule_details", {}).get("experience_basis"),
                "cause": _classify_error_cause(pair, raw_pair, "FN"),
                "annotation_rationale": raw_pair.get("annotation_rationale", ""),
            })

    discordant_pairs: List[Dict[str, Any]] = []
    for job in eval_res["per_job_breakdown"]:
        cands = job["ranked_candidates"]
        for a, b in combinations(cands, 2):
            ga, gb = a["relevance_grade"], b["relevance_grade"]
            sa, sb = a["hybrid_score"], b["hybrid_score"]
            if (ga > gb and sa < sb) or (ga < gb and sa > sb):
                higher, lower = (a, b) if ga > gb else (b, a)
                discordant_pairs.append({
                    "job_id": job["job_id"],
                    "higher_grade_pair": higher["pair_id"],
                    "higher_grade": higher["relevance_grade"],
                    "higher_score": higher["hybrid_score"],
                    "higher_missing_skills": higher["missing_skills"],
                    "higher_exp_basis": higher.get("rule_details", {}).get("experience_basis"),
                    "lower_grade_pair": lower["pair_id"],
                    "lower_grade": lower["relevance_grade"],
                    "lower_score": lower["hybrid_score"],
                    "lower_missing_skills": lower["missing_skills"],
                    "lower_exp_basis": lower.get("rule_details", {}).get("experience_basis"),
                })

    return {
        "threshold": threshold,
        "fp_count": len(fp_cases),
        "fn_count": len(fn_cases),
        "discordant_ranking_pair_count": len(discordant_pairs),
        "fp_cases": fp_cases,
        "fn_cases": fn_cases,
        "discordant_ranking_pairs": discordant_pairs,
    }


def run_p8_24_benchmark(rounds: int = 30) -> Dict[str, Any]:
    if rounds < 1:
        raise ValueError("rounds must be positive")
    dataset_meta = {}
    raw_datasets = {}
    for name, path in DATASETS.items():
        raw = json.loads(path.read_bytes().replace(b"\r\n", b"\n"))
        raw_datasets[name] = raw
        dataset_meta[name] = {
            "path": path.relative_to(REPO_ROOT).as_posix(),
            "version": raw["dataset_version"],
            "sha256_lf_normalized": _sha256_lf(path),
            "jobs": len(raw["jobs"]),
            "pairs": len(raw["pairs"]),
        }

    report: Dict[str, Any] = {
        "scope": "Deterministic in-process Python matching benchmark across pilot, synthetic_holdout, and locked P8-24 datasets. Offline SHA-256 vectors do NOT represent real semantic embedding quality.",
        "versions": {
            "normalizer_version": NORMALIZER_VERSION,
            "rule_algorithm_version": RULE_ALGORITHM_VERSION,
            "synthetic_embedding_model": DETERMINISTIC_EMBEDDING_MODEL,
            "python_version": platform.python_version(),
        },
        "conditions": {
            "rounds": rounds,
            "thresholds_swept": list(THRESHOLDS),
            "configured_review_threshold": 50,
            "configured_shortlist_threshold": 70,
            "provider": "deterministic",
            "live_openai_called": False,
        },
        "datasets": dataset_meta,
        "results": {},
    }

    for ds_name, ds_path in DATASETS.items():
        ds_entry: Dict[str, Any] = {}
        for prof_name, (rw, sw) in PROFILES.items():
            runs = [
                evaluate_dataset(ds_path, rw, sw, shortlist_threshold=70, include_rule_details=True)
                for _ in range(rounds)
            ]
            first = runs[0]
            pairs = first["per_pair_results"]
            ds_entry[prof_name] = {
                "weights": {"rule_weight": rw, "semantic_weight": sw},
                "ranking": first["overall_summary"],
                "score_separation": first["score_separation"],
                "classification_threshold_50": classification_at_threshold(pairs, 50),
                "classification_threshold_70": classification_at_threshold(pairs, 70),
                "threshold_sweep": [classification_at_threshold(pairs, t) for t in THRESHOLDS],
                "stability": {
                    k: v
                    for k, v in compare_rounds(runs).items()
                    if k != "per_pair_score_stats"
                },
                "error_analysis_at_70": _error_analysis(first, raw_datasets[ds_name], threshold=70),
                "per_job_metrics": [
                    {k: v for k, v in job.items() if k != "ranked_candidates"}
                    for job in first["per_job_breakdown"]
                ],
                "per_pair_results": pairs,
            }
        report["results"][ds_name] = ds_entry

    return report


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--rounds", type=int, default=30)
    parser.add_argument("--output", type=Path, default=EVAL_DIR / "results" / "p8_24_quality_benchmark.json")
    args = parser.parse_args()

    report = run_p8_24_benchmark(args.rounds)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    for ds_name, ds_res in report["results"].items():
        for prof_name, p in ds_res.items():
            c70 = p["classification_threshold_70"]
            rk = p["ranking"]
            ea = p["error_analysis_at_70"]
            print(
                f"{ds_name} | {prof_name}: P={c70['precision']:.4f} R={c70['recall']:.4f} F1={c70['f1_score']:.4f} | "
                f"NDCG@3={rk['mean_ndcg_at_3']:.4f} (tie-exp={rk['mean_ndcg_at_3_expected']:.4f}) | "
                f"PairAcc={rk['pairwise_ranking']['pooled_pairwise_accuracy']:.4f} | "
                f"FP={ea['fp_count']} FN={ea['fn_count']} Disc={ea['discordant_ranking_pair_count']} | "
                f"Stable={p['stability']['all_full_results_identical']}"
            )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
