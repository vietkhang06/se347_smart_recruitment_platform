"""Safe CV text extraction engine supporting PDF and DOCX formats."""

import io
from typing import Tuple

from pypdf import PdfReader
from docx import Document


EXTRACTOR_VERSION = "extractor-v1.1.0"
MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024  # 10 MB
MAX_PDF_PAGES = 20
MAX_CHARACTERS = 500_000


class CVExtractionError(ValueError):
    """Structured extraction error with a stable machine-readable code."""

    def __init__(self, message: str, code: str = "CV_EXTRACTION_ERROR"):
        super().__init__(message)
        self.code = code


def sanitize_text(text: str) -> str:
    """Sanitize extracted text, stripping null bytes and bounding length."""
    if not text:
        return ""
    # Strip null bytes
    sanitized = text.replace("\x00", "")
    # Normalize excessive newlines
    lines = [line.strip() for line in sanitized.splitlines()]
    clean_text = "\n".join(line for line in lines if line)
    return clean_text[:MAX_CHARACTERS]


def extract_cv_text(filename: str, content: bytes, content_type: str = "") -> Tuple[str, int]:
    """
    Extract text and page count from binary PDF or DOCX content.
    Returns (raw_text, page_count).
    Raises ValueError for invalid, oversized, or corrupted files.
    """
    if len(content) > MAX_FILE_SIZE_BYTES:
        raise CVExtractionError("File size exceeds 10MB limit.", code="CV_FILE_TOO_LARGE")

    if not content:
        raise CVExtractionError("File content is empty.", code="CV_FILE_EMPTY")

    lower_filename = filename.replace("\\", "/").split("/")[-1].lower()
    if lower_filename.count(".") != 1:
        raise CVExtractionError(
            "Unsupported file format. Only PDF (.pdf) and Word (.docx) files are supported.",
            code="CV_UNSUPPORTED_FORMAT",
        )
    is_pdf = lower_filename.endswith(".pdf")
    is_docx = lower_filename.endswith(".docx")

    if is_pdf:
        # Validate PDF magic bytes
        if not content.startswith(b"%PDF"):
            raise CVExtractionError("Corrupted or invalid PDF header.", code="CV_CORRUPT_FILE")

        try:
            reader = PdfReader(io.BytesIO(content))
            page_count = len(reader.pages)
            if page_count > MAX_PDF_PAGES:
                raise CVExtractionError(
                    f"PDF exceeds maximum {MAX_PDF_PAGES} pages limit (found {page_count}).",
                    code="CV_PAGE_LIMIT_EXCEEDED",
                )

            extracted_pages = []
            for page in reader.pages:
                text = page.extract_text()
                if text:
                    extracted_pages.append(text)

            raw_text = sanitize_text("\n\n".join(extracted_pages))
        except CVExtractionError:
            raise
        except Exception as e:
            raise CVExtractionError("Failed to parse PDF document.", code="CV_CORRUPT_FILE") from e
        if not raw_text:
            raise CVExtractionError(
                "PDF has no extractable text; scanned PDFs require OCR before upload.",
                code="CV_NO_EXTRACTABLE_TEXT_PDF",
            )
        return raw_text, page_count

    elif is_docx:
        # Validate DOCX PK zip magic bytes
        if not content.startswith(b"PK\x03\x04"):
            raise CVExtractionError("Corrupted or invalid DOCX header.", code="CV_CORRUPT_FILE")

        try:
            doc = Document(io.BytesIO(content))
            paragraphs = [p.text for p in doc.paragraphs if p.text.strip()]

            # Extract from tables as well
            for table in doc.tables:
                for row in table.rows:
                    row_texts = [cell.text.strip() for cell in row.cells if cell.text.strip()]
                    if row_texts:
                        paragraphs.append(" | ".join(row_texts))

            raw_text = sanitize_text("\n".join(paragraphs))
        except CVExtractionError:
            raise
        except Exception as e:
            raise CVExtractionError("Failed to parse DOCX document.", code="CV_CORRUPT_FILE") from e
        if not raw_text:
            raise CVExtractionError("DOCX has no extractable text.", code="CV_NO_EXTRACTABLE_TEXT_DOCX")
        return raw_text, 1

    else:
        raise CVExtractionError(
            "Unsupported file format. Only PDF (.pdf) and Word (.docx) files are supported.",
            code="CV_UNSUPPORTED_FORMAT",
        )
