"""Tests for Phase 3 CV extraction, vector embeddings, and match scoring."""

import io
import math
import pytest
from fastapi.testclient import TestClient
from docx import Document
from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject

from app.main import app


@pytest.fixture
def client():
    with TestClient(app) as test_client:
        yield test_client


def create_sample_pdf(text: str = "") -> bytes:
    """Build a test PDF with a ToUnicode map so VI glyphs are extractable."""
    writer = PdfWriter()
    page = writer.add_blank_page(width=600, height=800)
    if text:
        codes = {char: i for i, char in enumerate(dict.fromkeys(text), start=1)}
        mappings = "\n".join(f"<{code:02X}> <{char.encode('utf-16-be').hex()}>" for char, code in codes.items())
        cmap = DecodedStreamObject()
        cmap.set_data((
            "/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n"
            "/CMapType 2 def\n1 begincodespacerange\n<00> <FF>\nendcodespacerange\n"
            f"{len(codes)} beginbfchar\n{mappings}\nendbfchar\nendcmap\n"
            "CMapName currentdict /CMap defineresource pop\nend\nend\n"
        ).encode("ascii"))
        font = DictionaryObject({
            NameObject("/Type"): NameObject("/Font"),
            NameObject("/Subtype"): NameObject("/Type1"),
            NameObject("/BaseFont"): NameObject("/Helvetica"),
            NameObject("/ToUnicode"): writer._add_object(cmap),
        })
        page[NameObject("/Resources")] = DictionaryObject({
            NameObject("/Font"): DictionaryObject({NameObject("/F1"): font}),
        })
        stream = DecodedStreamObject()
        payload = bytes(codes[char] for char in text).hex()
        stream.set_data(f"BT /F1 12 Tf 20 740 Td <{payload}> Tj ET".encode("ascii"))
        page[NameObject("/Contents")] = writer._add_object(stream)
    buf = io.BytesIO()
    writer.write(buf)
    return buf.getvalue()


def create_sample_docx() -> bytes:
    """Generate in-memory sample DOCX bytes with resume content."""
    doc = Document()
    doc.add_heading("Nguyen Van A", level=1)
    doc.add_paragraph("Senior Java Developer with 5 years experience in Spring Boot, PostgreSQL, and Docker.")
    doc.add_paragraph("Email: nguyenvana@example.com | Phone: 0901234567")
    doc.add_paragraph("Education: University of Science, B.S. Computer Science")
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


def test_cv_extract_docx(client: TestClient):
    docx_bytes = create_sample_docx()
    response = client.post(
        "/api/v1/cv/extract",
        files={"file": ("resume.docx", docx_bytes, "application/vnd.openxmlformats-officedocument.wordprocessingml.document")},
    )
    assert response.status_code == 200
    data = response.json()
    assert "Nguyen Van A" in data["raw_text"]
    assert data["parsed_data"]["email"] == "nguyenvana@example.com"
    assert data["parsed_data"]["phone"] == "0901234567"
    assert "Java" in data["parsed_data"]["skills"]
    assert "Spring Boot" in data["parsed_data"]["skills"]
    assert data["char_count"] > 50


@pytest.mark.parametrize("ext", ["pdf", "docx"])
@pytest.mark.parametrize("text", [
    "4+ years of experience with Python but no experience with Java",
    "4+ năm kinh nghiệm với Python nhưng chưa dùng Java",
], ids=["en", "vi"])
def test_cv_extract_bilingual_text(client: TestClient, ext, text):
    if ext == "pdf":
        content = create_sample_pdf(text)
    else:
        doc = Document()
        doc.add_paragraph(text)
        buf = io.BytesIO()
        doc.save(buf)
        content = buf.getvalue()
    response = client.post("/api/v1/cv/extract", files={"file": (f"cv.{ext}", content)})
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["page_count"] == 1
    assert data["raw_text"] == text
    assert data["parsed_data"]["skills"] == ["Python"]
    assert data["parsed_data"]["experience_years"] == 4


@pytest.mark.parametrize("ext", ["pdf", "docx"])
@pytest.mark.parametrize("kind", ["empty-bytes", "blank-document", "corrupt-body"])
def test_cv_extract_rejects_empty_and_corrupt_documents(client: TestClient, ext, kind):
    if kind == "empty-bytes":
        content, detail, code = b"", "File content is empty.", "CV_FILE_EMPTY"
    elif kind == "corrupt-body":
        header = b"%PDF-1.4" if ext == "pdf" else b"PK\x03\x04"
        content, detail, code = header + b" truncated body", f"Failed to parse {ext.upper()} document.", "CV_CORRUPT_FILE"
    else:
        if ext == "pdf":
            content = create_sample_pdf()
        else:
            buf = io.BytesIO()
            Document().save(buf)
            content = buf.getvalue()
        detail = f"{ext.upper()} has no extractable text"
        code = f"CV_NO_EXTRACTABLE_TEXT_{ext.upper()}"
    response = client.post("/api/v1/cv/extract", files={"file": (f"cv.{ext}", content)})
    assert response.status_code == 400
    body = response.json()
    assert detail in body["detail"]
    assert body["code"] == code
    assert body["retryable"] is False


def test_cv_extract_unsupported_format(client: TestClient):
    response = client.post(
        "/api/v1/cv/extract",
        files={"file": ("resume.txt", b"plain text content", "text/plain")},
    )
    assert response.status_code == 400
    assert "Unsupported file format" in response.json()["detail"]


def test_cv_extract_corrupt_pdf(client: TestClient):
    response = client.post(
        "/api/v1/cv/extract",
        files={"file": ("corrupt.pdf", b"NOT_A_REAL_PDF_DATA", "application/pdf")},
    )
    assert response.status_code == 400
    assert "Corrupted or invalid PDF header" in response.json()["detail"]


def test_cv_extract_ignores_spoofed_content_type_and_rejects_double_extension(client: TestClient):
    valid = create_sample_pdf()
    for name, data, mime in [
        ("resume.txt", valid, "application/pdf"),
        ("resume.exe.pdf", valid, "application/pdf"),
        ("resume.pdf", b"", "application/pdf"),
        ("resume.pdf", b"%PDF-1.4 fake", "application/pdf"),
    ]:
        response = client.post("/api/v1/cv/extract", files={"file": (name, data, mime)})
        assert response.status_code == 400


def test_cv_extract_rejects_oversized_stream(client: TestClient):
    response = client.post("/api/v1/cv/extract", files={
        "file": ("resume.pdf", b"%PDF" + b"x" * (10 * 1024 * 1024), "application/pdf")
    })
    assert response.status_code == 413


def test_embeddings_generation_deterministic(client: TestClient):
    payload = {
        "texts": [
            "Senior Backend Engineer with Java and Spring Boot experience",
            "Seeking Frontend Developer proficient in React and TypeScript"
        ]
    }
    response1 = client.post("/api/v1/embeddings", json=payload)
    assert response1.status_code == 200
    data1 = response1.json()
    assert data1["dimension"] == 1536
    assert data1["model"] == "deterministic-sha256-1536d-v1"
    assert len(data1["embeddings"]) == 2
    assert len(data1["embeddings"][0]) == 1536

    # Verify unit Euclidean norm (L2 norm ≈ 1.0)
    v1 = data1["embeddings"][0]
    l2_norm = math.sqrt(sum(x * x for x in v1))
    assert pytest.approx(l2_norm, 0.01) == 1.0

    # Repeat call and verify identical output (deterministic)
    response2 = client.post("/api/v1/embeddings", json=payload)
    assert response2.status_code == 200
    data2 = response2.json()
    assert data1["embeddings"] == data2["embeddings"]


def test_match_score_calculation(client: TestClient):
    payload = {
        "job_title": "Senior Backend Developer",
        "job_description": "We need an engineer to build scalable microservices.",
        "job_requirements": "Must have Java, Spring Boot, PostgreSQL, Docker.",
        "cv_text": "Nguyen Van A. 5 years experience with Java, Spring Boot, and PostgreSQL. Docker proficiency.",
        "candidate_skills": ["Java", "Spring Boot", "PostgreSQL", "Docker"]
    }
    response = client.post("/api/v1/match/score", json=payload)
    assert response.status_code == 200
    data = response.json()
    assert 0 <= data["overall_score"] <= 100
    assert "required_skills_matched" in data["breakdown"]
    assert "Java" in data["breakdown"]["required_skills_matched"]
    assert data["rationale"] is not None
