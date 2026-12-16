"""Exercise the P7 latency harness against the real in-process rank route."""

import pytest

from benchmarks.benchmark_rank_latency import make_payload, run_benchmark, summarize


def test_latency_samples_follow_nearest_rank():
    result = summarize(list(range(1, 21)))
    assert result["p50_ms"] == 10
    assert result["p95_ms"] == 19
    assert result["p99_ms"] == 20
    assert result["successful_samples"] == 20


def test_in_process_rank_route_reports_all_three_batch_sizes(monkeypatch):
    monkeypatch.setenv("AI_PROVIDER", "openai")
    result = run_benchmark(warmup=1, iterations=2)
    assert result["mode"] == "in_process_asgi_test_client"
    assert result["provenance"]["provider"] == "deterministic"
    assert [row["candidate_count"] for row in result["batches"]] == [1, 10, 50]
    for row in result["batches"]:
        assert row["successful_samples"] == len(row["samples_ms"]) == 2
        assert 0 < row["min_ms"] <= row["p50_ms"] <= row["p95_ms"] <= row["max_ms"]


def test_batch_payload_has_unique_ids_and_text_and_no_real_cvs():
    candidates = make_payload(50)["candidates"]
    assert len({candidate["candidate_id"] for candidate in candidates}) == 50
    assert len({candidate["cv_text"] for candidate in candidates}) == 50
    assert all(candidate["candidate_id"].startswith("synthetic-") for candidate in candidates)


def test_invalid_bench_arguments_are_rejected_before_sending_requests():
    with pytest.raises(ValueError, match="iterations"):
        run_benchmark(iterations=0)
    with pytest.raises(ValueError, match="origin"):
        run_benchmark(worker_url="http://user:secret@example.invalid/path")
