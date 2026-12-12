"""Safe CV text extraction engine supporting PDF and DOCX formats."""

import io
from typing import Tuple

from pypdf import PdfReader
from docx import Document


EXTRACTOR_VERSION = "extractor-v1.1.0"
MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024  # 10 MB
MAX_PDF_PAGES = 20
MAX_CHARACTERS = 500_000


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
        raise ValueError("File size exceeds 10MB limit.")

    if not content:
        raise ValueError("File content is empty.")

    lower_filename = filename.replace("\\", "/").split("/")[-1].lower()
    if lower_filename.count(".") != 1:
        raise ValueError("Unsupported file format. Only PDF (.pdf) and Word (.docx) files are supported.")
    is_pdf = lower_filename.endswith(".pdf")
    is_docx = lower_filename.endswith(".docx")

    if is_pdf:
        # Validate PDF magic bytes
        if not content.startswith(b"%PDF"):
            raise ValueError("Corrupted or invalid PDF header.")

        try:
            reader = PdfReader(io.BytesIO(content))
            page_count = len(reader.pages)
            if page_count > MAX_PDF_PAGES:
                raise ValueError(f"PDF exceeds maximum {MAX_PDF_PAGES} pages limit (found {page_count}).")

            extracted_pages = []
            for page in reader.pages:
                text = page.extract_text()
                if text:
                    extracted_pages.append(text)

            raw_text = sanitize_text("\n\n".join(extracted_pages))
        except Exception as e:
            if "pages limit" in str(e):
                raise
            raise ValueError("Failed to parse PDF document.") from e
        if not raw_text:
            raise ValueError("PDF has no extractable text; scanned PDFs require OCR before upload.")
        return raw_text, page_count

    elif is_docx:
        # Validate DOCX PK zip magic bytes
        if not content.startswith(b"PK\x03\x04"):
            raise ValueError("Corrupted or invalid DOCX header.")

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
        except Exception as e:
            raise ValueError("Failed to parse DOCX document.") from e
        if not raw_text:
            raise ValueError("DOCX has no extractable text.")
        return raw_text, 1

    else:
        raise ValueError("Unsupported file format. Only PDF (.pdf) and Word (.docx) files are supported.")
