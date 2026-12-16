"""Measure deterministic MatchaJob rank endpoint latency for 1, 10 and 50 synthetic CVs."""

import argparse
import json
import logging
import platform
import statistics
import sys
import time
from contextlib import contextmanager
from math import ceil
from pathlib import Path
from unittest.mock import patch
from urllib.parse import urlsplit

import httpx

WORKER_DIR = Path(__file__).resolve().parents[1]
if str(WORKER_DIR) not in sys.path:
    sys.path.insert(0, str(WORKER_DIR))

from app.schemas.ai import MatchRankResponse
from app.services.providers import DeterministicTestProvider

BATCH_SIZES = (1, 10, 50)
RANK_PATH = "/api/v1/match/rank"
CV_SCENARIOS = (
    "Platform Engineer with 5 years of experience with Kubernetes, Terraform, and AWS.",
    "Platform Technician with 4 years of experience with Terraform. No experience with Kubernetes or AWS.",
    "Database administrator with 8 years of experience with Oracle. Familiar with Terraform.",
    "Kỹ sư hạ tầng với 4 năm kinh nghiệm làm việc với Kubernetes, Terraform và AWS.",
    "Studio Photographer responsible for lighting design and photo editing.",
)


def make_payload(batch_size):
    return {
        "job_id": "p7-latency-synthetic",
        "job_title": "Platform Reliability Engineer",
        "job_description": "Operate an internal deployment platform.",
        "job_requirements": "Requires 4 years of hands-on experience with Kubernetes, Terraform, and AWS.",
        "candidates": [{"candidate_id": f"synthetic-{idx:03d}",
                        "cv_text": f"{CV_SCENARIOS[idx % len(CV_SCENARIOS)]} Internal project reference {idx}."}
                       for idx in range(batch_size)],
    }


def summarize(samples_ms):
    """Nearest-rank percentiles; one sample per successful, validated request."""
    sorted_ms = sorted(samples_ms)
    n = len(sorted_ms)
    return {
        "successful_samples": n,
        "mean_ms": statistics.fmean(sorted_ms),
        "p50_ms": sorted_ms[ceil(n * 0.50) - 1],
        "p95_ms": sorted_ms[ceil(n * 0.95) - 1],
        "p99_ms": sorted_ms[ceil(n * 0.99) - 1],
        "min_ms": sorted_ms[0],
        "max_ms": sorted_ms[-1],
    }


@contextmanager
def benchmark_client(worker_url, timeout_seconds):
    loggers = [logging.getLogger(name) for name in ("httpx", "matchajob.ai_worker")]
    original_levels = [logger.level for logger in loggers]
    for logger in loggers:
        logger.setLevel(logging.WARNING)
    try:
        if worker_url:
            with httpx.Client(base_url=worker_url, timeout=timeout_seconds, trust_env=False) as client:
                yield client
        else:
            from fastapi.testclient import TestClient
            from app.main import create_application

            # Keep one ASGI client open and force the deterministic provider even
            # if the environment configures a different provider.
            with patch("app.api.cv.get_ai_provider", return_value=DeterministicTestProvider()):
                with TestClient(create_application(), raise_server_exceptions=False) as client:
                    yield client
    finally:
        for logger, level in zip(loggers, original_levels):
            logger.setLevel(level)


def validate_rank(response, payload):
    response.raise_for_status()
    ranked = MatchRankResponse.model_validate(response.json())
    expected_ids = {item["candidate_id"] for item in payload["candidates"]}
    if (ranked.provider != "deterministic" or ranked.scoring_source != "deterministic_rule_engine"
            or ranked.fallback_used):
        raise ValueError("Expected the deterministic rule provider without fallback; configure the worker before benchmarking")
    if ranked.job_id != payload["job_id"] or ranked.total_candidates != len(expected_ids):
        raise ValueError("Unexpected job or total_candidates in rank output")
    items = ranked.ranked_candidates
    if len(items) != len(expected_ids) or {item.candidate_id for item in items} != expected_ids:
        raise ValueError("Rank output does not contain each requested candidate exactly once")
    if [item.rank for item in items] != list(range(1, len(items) + 1)):
        raise ValueError("Rank output positions are not contiguous from 1")
    ordering = [(-item.overall_score, item.candidate_id) for item in items]
    if ordering != sorted(ordering):
        raise ValueError("Rank output violates descending score / ascending candidate-id order")
    return ranked


def run_benchmark(warmup=5, iterations=50, worker_url=None, timeout_seconds=10.0):
    if iterations <= 0 or warmup < 0 or timeout_seconds <= 0:
        raise ValueError("Expected iterations > 0, warmup >= 0 and timeout > 0")
    if worker_url:
        url = urlsplit(worker_url)
        if (url.scheme not in {"http", "https"} or not url.hostname or url.username is not None
                or url.path not in {"", "/"} or url.query or url.fragment):
            raise ValueError("--worker-url must be an HTTP(S) origin without credentials, path, query or fragment")

    report = {
        "mode": "worker_http" if worker_url else "in_process_asgi_test_client",
        "endpoint": (worker_url.rstrip("/") if worker_url else "") + RANK_PATH,
        "scope": "Worker rank endpoint only; no backend, queue, storage, document parsing, or external AI measurements.",
        "python": platform.python_version(),
        "platform": platform.platform(),
        "fixture": "Synthetic text for one JD; five rotating EN/VI scenarios, unique candidate ids and text.",
        "timed_boundary": "Client POST (JSON encoding, rank request processing, response serialization and transfer); excludes payload creation and response validation.",
        "request_concurrency": 1,
        "warmup_per_batch": warmup,
        "iterations_per_batch": iterations,
        "percentile_method": "nearest rank; ceil(percentile * n), 1-indexed",
        "batches": [],
    }
    with benchmark_client(worker_url, timeout_seconds) as client:
        baseline_provenance = None
        for batch_size in BATCH_SIZES:
            payload = make_payload(batch_size)
            samples = []
            baseline_ranking = None
            for iteration in range(warmup + iterations):
                start_ns = time.perf_counter_ns()
                response = client.post(RANK_PATH, json=payload)
                elapsed_ms = (time.perf_counter_ns() - start_ns) / 1_000_000
                ranked = validate_rank(response, payload)
                provenance = {key: getattr(ranked, key) for key in ("provider", "scoring_source", "algorithm_version", "fallback_used")}
                if baseline_provenance is None:
                    baseline_provenance = provenance
                elif provenance != baseline_provenance:
                    raise ValueError("Runtime provenance changed during benchmark")
                ranking = [(item.candidate_id, item.overall_score) for item in ranked.ranked_candidates]
                if baseline_ranking is None:
                    baseline_ranking = ranking
                elif ranking != baseline_ranking:
                    raise ValueError(f"Observed score or ranking drift at batch size {batch_size}")
                if iteration >= warmup:
                    samples.append(elapsed_ms)
            report["batches"].append({"candidate_count": batch_size, **summarize(samples), "samples_ms": samples})
        report["provenance"] = baseline_provenance
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--worker-url", help="Existing deterministic worker HTTP origin; omit for the in-process ASGI app.")
    parser.add_argument("--warmup", type=int, default=5)
    parser.add_argument("--iterations", type=int, default=50)
    parser.add_argument("--timeout", type=float, default=10.0, help="HTTP timeout in seconds in worker HTTP mode.")
    parser.add_argument("--output", type=Path, help="Write JSON; defaults to stdout.")
    args = parser.parse_args()
    try:
        report = run_benchmark(args.warmup, args.iterations, args.worker_url, args.timeout)
    except (ValueError, httpx.HTTPError) as exc:
        parser.exit(1, f"Latency benchmark did not complete: {exc}\n")
    rendered = json.dumps(report, indent=2, ensure_ascii=False) + "\n"
    if args.output:
        args.output.write_text(rendered, encoding="utf-8")
    else:
        print(rendered, end="")


if __name__ == "__main__":
    main()
