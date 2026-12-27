"""Verification tests for P8-22 parser dataset, P8-23 alignment, and P8-24 locked benchmark."""

import hashlib
import json
from pathlib import Path

from evaluation.run_p8_22_parser_eval import evaluate_p8_22
from evaluation.run_p8_23_provider_alignment_check import evaluate_p8_23
from evaluation.run_p8_24_benchmark import DATASETS, run_p8_24_benchmark
from evaluation.run_p7_matching_eval import _assert_disjoint

REPO_ROOT = Path(__file__).resolve().parents[1]
MANIFEST_PATH = REPO_ROOT / "evaluation" / "p8_dataset_manifest.json"


def _sha256_lf(path: Path) -> str:
    return hashlib.sha256(path.read_bytes().replace(b"\r\n", b"\n")).hexdigest()


def test_p8_dataset_manifest_checksums_match():
    assert MANIFEST_PATH.is_file()
    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    datasets = manifest["datasets"]
    assert len(datasets) >= 4
    for name, entry in datasets.items():
        path = REPO_ROOT / entry["path"]
        assert path.is_file(), f"Missing dataset {name}: {path}"
        assert _sha256_lf(path) == entry["sha256_lf_normalized"], f"SHA-256 mismatch for {name}"
        raw = json.loads(path.read_text(encoding="utf-8"))
        assert raw["dataset_version"] == entry["version"]


def test_p8_24_locked_dataset_is_disjoint_from_pilot_and_holdout():
    pilot = json.loads(DATASETS["pilot"].read_text(encoding="utf-8"))
    holdout = json.loads(DATASETS["synthetic_holdout"].read_text(encoding="utf-8"))
    locked = json.loads(DATASETS["p8_24_locked"].read_text(encoding="utf-8"))
    _assert_disjoint(pilot, locked)
    _assert_disjoint(holdout, locked)
    assert all(type(pair["shortlist_eligible"]) is bool for pair in locked["pairs"])


def test_p8_22_all_labeled_parser_samples_pass():
    report = evaluate_p8_22()
    assert report["summary"]["total"] >= 25
    assert report["summary"]["all_passed"] is True, report["summary"]
    assert report["summary"]["failed"] == 0


def test_p8_23_provider_matrix_and_alignment_pass():
    report = evaluate_p8_23()
    assert report["summary"]["all_passed"] is True, report["summary"]
    assert report["summary"]["ranking_consistent_across_modes"] is True
    assert report["summary"]["no_fake_vector_labeled_as_real_semantic"] is True
    assert report["live_openai_executed"] is False


def test_p8_24_benchmark_stability_metrics_and_error_analysis():
    report = run_p8_24_benchmark(rounds=2)
    locked_rule = report["results"]["p8_24_locked"]["rule_only"]
    assert locked_rule["ranking"]["total_pairs_evaluated"] == 26
    assert locked_rule["stability"]["all_full_results_identical"] is True
    assert locked_rule["stability"]["observed_pair_order_reversals_vs_first_round"] == 0
    c70 = locked_rule["classification_threshold_70"]
    assert 0.0 <= c70["precision"] <= 1.0
    assert 0.0 <= c70["recall"] <= 1.0
    assert 0.0 <= c70["f1_score"] <= 1.0
    assert 0.0 <= locked_rule["ranking"]["mean_ndcg_at_3"] <= 1.0
    ea = locked_rule["error_analysis_at_70"]
    assert ea["fn_count"] >= 1  # Contains documented hard cases (missing duration / taxonomy gap)
