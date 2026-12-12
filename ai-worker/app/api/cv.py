"""API routes for CV extraction, vector embeddings, and semantic matching."""

from fastapi import APIRouter, File, HTTPException, UploadFile, status
from starlette.concurrency import run_in_threadpool

from app.schemas.ai import (
    CVExtractResponse,
    EmbeddingsRequest,
    EmbeddingsResponse,
    MatchRankRequest,
    MatchRankResponse,
    MatchScoreRequest,
    MatchScoreResponse,
    RankedCandidateResult,
)
from app.services.extractor import MAX_FILE_SIZE_BYTES, extract_cv_text
from app.services.providers import (
    RULE_ALGORITHM_VERSION,
    EmbeddingUnavailableError,
    ProviderConfigurationError,
    get_ai_provider,
)


router = APIRouter(prefix="/api/v1", tags=["AI & CV Processing"])


def _configured_provider():
    try:
        return get_ai_provider()
    except ProviderConfigurationError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc


@router.post(
    "/cv/extract",
    response_model=CVExtractResponse,
    summary="Extract text and profile entities from binary CV",
)
async def extract_cv(file: UploadFile = File(...)):
    """Extract raw text and structured resume entities from PDF or DOCX file."""
    if not file.filename:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Filename is missing.",
        )

    content = await file.read(MAX_FILE_SIZE_BYTES + 1)
    await file.close()
    try:
        raw_text, page_count = await run_in_threadpool(
            extract_cv_text,
            filename=file.filename,
            content=content,
            content_type=file.content_type or "",
        )
    except ValueError as e:
        error_msg = str(e)
        if "exceeds" in error_msg.lower():
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail=error_msg,
            )
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=error_msg,
        )

    provider = _configured_provider()
    parsed_data = await run_in_threadpool(provider.extract_entities, raw_text)

    return CVExtractResponse(
        raw_text=raw_text,
        parsed_data=parsed_data,
        char_count=len(raw_text),
        page_count=page_count,
    )


@router.post(
    "/embeddings",
    response_model=EmbeddingsResponse,
    summary="Generate 1536-dimensional vector embeddings",
)
async def generate_embeddings(request: EmbeddingsRequest):
    """Generate dense vector embeddings (1536d) for input text strings."""
    if not request.texts:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Texts array cannot be empty.",
        )

    provider = _configured_provider()
    try:
        response = await run_in_threadpool(
            provider.generate_embeddings_with_provenance,
            request.texts,
        )
    except EmbeddingUnavailableError as e:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(e),
        ) from e

    return response


@router.post(
    "/match/score",
    response_model=MatchScoreResponse,
    summary="Calculate match score and evaluation rationale",
)
async def calculate_match_score(request: MatchScoreRequest):
    """Calculate semantic and skill matching score between job and CV."""
    if not request.cv_text.strip():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="CV text cannot be empty.",
        )

    provider = _configured_provider()
    return await run_in_threadpool(provider.calculate_match, request)


def _score_and_rank_candidates(provider, request: MatchRankRequest) -> MatchRankResponse:
    scored = []
    for candidate in request.candidates:
        score_req = MatchScoreRequest(
            job_id=request.job_id,
            job_title=request.job_title,
            job_description=request.job_description,
            job_requirements=request.job_requirements,
            cv_text=candidate.cv_text,
            candidate_skills=candidate.candidate_skills,
        )
        res = provider.calculate_match(score_req)
        scored.append((candidate.candidate_id, res))

    scored.sort(
        key=lambda item: (
            -item[1].overall_score,
            item[0],
        )
    )

    first_breakdown = scored[0][1].breakdown or {}
    ranked_candidates = [
        RankedCandidateResult(
            rank=idx,
            candidate_id=cand_id,
            overall_score=res.overall_score,
            skills_score=res.skills_score,
            experience_score=res.experience_score,
            breakdown=res.breakdown,
            rationale=res.rationale,
        )
        for idx, (cand_id, res) in enumerate(scored, start=1)
    ]

    return MatchRankResponse(
        job_id=request.job_id,
        job_title=request.job_title,
        total_candidates=len(ranked_candidates),
        provider=str(first_breakdown.get("provider", "deterministic")),
        scoring_source=str(first_breakdown.get("scoring_source", "deterministic_rule_engine")),
        fallback_used=bool(first_breakdown.get("fallback_used", False)),
        algorithm_version=str(first_breakdown.get("algorithm_version", RULE_ALGORITHM_VERSION)),
        ranked_candidates=ranked_candidates,
    )


@router.post(
    "/match/rank",
    response_model=MatchRankResponse,
    summary="Rank multiple candidate CVs for a single job description",
)
async def rank_candidates_for_job(request: MatchRankRequest):
    """Score and deterministically rank multiple CVs against one job description."""
    seen_ids = set()
    for candidate in request.candidates:
        if not candidate.candidate_id.strip():
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Candidate ID cannot be blank.",
            )
        if candidate.candidate_id in seen_ids:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Duplicate candidate_id '{candidate.candidate_id}' in ranking request.",
            )
        seen_ids.add(candidate.candidate_id)
        if not candidate.cv_text.strip():
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"CV text cannot be empty for candidate '{candidate.candidate_id}'.",
            )

    provider = _configured_provider()
    return await run_in_threadpool(_score_and_rank_candidates, provider, request)
