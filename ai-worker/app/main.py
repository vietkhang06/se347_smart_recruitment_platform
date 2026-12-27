"""Main FastAPI application entry point for MatchaJob AI Worker."""

import time
from contextlib import asynccontextmanager
from fastapi import FastAPI, HTTPException, Request, status
from fastapi.responses import JSONResponse
from fastapi.exceptions import RequestValidationError
from app.api.health import router as health_router
from app.api.cv import router as cv_router
from app.core.config import get_settings
from app.core.logging import logger, setup_logging
from app.schemas.errors import ProblemDetail
from app.services.extractor import CVExtractionError
from app.services.providers import (
    EmbeddingUnavailableError,
    ProviderConfigurationError,
    get_ai_provider,
)


from starlette.exceptions import HTTPException as StarletteHTTPException


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Lifespan context manager handling application startup and graceful shutdown."""
    setup_logging()
    settings = get_settings()
    get_ai_provider()
    logger.info("Initializing %s v%s (environment: %s)...", settings.SERVICE_NAME, settings.VERSION, settings.APP_ENV)

    # Initialize application lifecycle state
    app.state.start_time = time.time()
    app.state.is_started = True
    app.state.is_ready = True
    logger.info("AI Worker foundation initialized and ready on port %d", settings.AI_WORKER_CONTAINER_PORT)

    yield

    # Graceful shutdown state transition
    logger.info("Initiating graceful shutdown of AI Worker...")
    app.state.is_ready = False
    logger.info("AI Worker successfully stopped.")


def create_application() -> FastAPI:
    """Application factory for MatchaJob AI Worker."""
    settings = get_settings()

    app = FastAPI(
        title="MatchaJob AI Worker",
        description="Specialized stateless compute microservice for MatchaJob AI operations.",
        version=settings.VERSION,
        lifespan=lifespan,
    )

    # Register routers
    app.include_router(health_router)
    app.include_router(cv_router)

    # Global RFC 7807 Exception Handlers
    @app.exception_handler(StarletteHTTPException)
    async def http_exception_handler(request: Request, exc: StarletteHTTPException):
        problem = ProblemDetail(
            type="https://matchajob.internal/errors/http-error",
            title=exc.detail if isinstance(exc.detail, str) else "HTTP Error",
            code="HTTP_ERROR",
            retryable=exc.status_code == 429 or exc.status_code >= 500,
            status=exc.status_code,
            detail=str(exc.detail),
            instance=str(request.url.path),
        )
        return JSONResponse(
            status_code=exc.status_code,
            content=problem.model_dump(),
            media_type="application/problem+json",
        )

    @app.exception_handler(ProviderConfigurationError)
    async def provider_configuration_exception_handler(request: Request, exc: ProviderConfigurationError):
        problem = ProblemDetail(
            type="https://matchajob.internal/errors/provider-configuration",
            title="Provider Configuration Error",
            code="PROVIDER_CONFIGURATION_ERROR",
            retryable=False,
            status=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
            instance=str(request.url.path),
        )
        return JSONResponse(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            content=problem.model_dump(),
            media_type="application/problem+json",
        )

    @app.exception_handler(EmbeddingUnavailableError)
    async def embedding_unavailable_exception_handler(request: Request, exc: EmbeddingUnavailableError):
        problem = ProblemDetail(
            type="https://matchajob.internal/errors/embedding-unavailable",
            title="Embedding Unavailable",
            code=exc.code,
            retryable=exc.retryable,
            status=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
            instance=str(request.url.path),
        )
        return JSONResponse(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            content=problem.model_dump(),
            media_type="application/problem+json",
        )

    @app.exception_handler(CVExtractionError)
    async def cv_extraction_exception_handler(request: Request, exc: CVExtractionError):
        status_code = (
            status.HTTP_413_REQUEST_ENTITY_TOO_LARGE
            if exc.code == "CV_FILE_TOO_LARGE"
            else status.HTTP_400_BAD_REQUEST
        )
        problem = ProblemDetail(
            type="https://matchajob.internal/errors/cv-extraction",
            title="CV Extraction Error",
            code=exc.code,
            retryable=False,
            status=status_code,
            detail=str(exc),
            instance=str(request.url.path),
        )
        return JSONResponse(
            status_code=status_code,
            content=problem.model_dump(),
            media_type="application/problem+json",
        )

    @app.exception_handler(RequestValidationError)
    async def validation_exception_handler(request: Request, exc: RequestValidationError):
        # Do not echo CV text or other request values in validation responses.
        problem = ProblemDetail(type="https://matchajob.internal/errors/validation-error",
                                title="Validation Error", status=422,
                                detail="Request fields do not match the agreed schema.",
                                instance=request.url.path, code="VALIDATION_ERROR", retryable=False)
        return JSONResponse(status_code=422, content=problem.model_dump(), media_type="application/problem+json")

    @app.exception_handler(Exception)
    async def generic_exception_handler(request: Request, exc: Exception):
        logger.exception("Unhandled server exception: %s", exc)
        problem = ProblemDetail(
            type="https://matchajob.internal/errors/internal-server-error",
            title="Internal Server Error",
            code="WORKER_INTERNAL_ERROR",
            retryable=True,
            status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="An unexpected error occurred while processing the request.",
            instance=str(request.url.path),
        )
        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content=problem.model_dump(),
            media_type="application/problem+json",
        )

    return app


app = create_application()
