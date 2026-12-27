"""Tests for CV Normalization and Canonical Taxonomy Engine."""

import pytest
from app.services.normalizer import (
    NORMALIZER_VERSION,
    canonicalize_skill,
    extract_contact_info,
    extract_education,
    extract_experience_years,
    extract_languages_from_text,
    extract_negated_skills_from_text,
    extract_skills_from_text,
    normalize_cv,
    normalize_jd,
    normalize_job_title,
    split_skill_clauses,
)


def test_skill_alias_canonicalization():
    assert canonicalize_skill("k8s") == "Kubernetes"
    assert canonicalize_skill("kubernetes") == "Kubernetes"
    assert canonicalize_skill("reactjs") == "React"
    assert canonicalize_skill("react.js") == "React"
    assert canonicalize_skill("golang") == "Go"
    assert canonicalize_skill("nodejs") == "Node.js"
    assert canonicalize_skill("postgres") == "PostgreSQL"
    assert canonicalize_skill("aws") == "AWS"
    assert canonicalize_skill("gcp") == "GCP"
    assert canonicalize_skill("cicd") == "CI/CD"
    assert canonicalize_skill("spring boot") == "Spring Boot"
    assert canonicalize_skill("fastapi") == "FastAPI"
    assert canonicalize_skill("powerbi") == "Power BI"
    assert canonicalize_skill("power bi") == "Power BI"
    assert canonicalize_skill("tableau") == "Tableau"
    assert canonicalize_skill("data warehousing") == "Data Warehousing"


def test_extract_bi_analytics_skills_from_text():
    text = "2+ years of experience with SQL, Python, PowerBI, Tableau, and data warehousing."
    skills = extract_skills_from_text(text)
    for expected_skill in ["SQL", "Python", "Power BI", "Tableau", "Data Warehousing"]:
        assert expected_skill in skills


def test_extract_skills_handles_casing_and_punctuation():
    text = "We use K8S, ReactJS, GoLang, and PostgreSQL for our microservices on AWS with CI/CD."
    skills = extract_skills_from_text(text)
    expected = ["AWS", "CI/CD", "Go", "Kubernetes", "Microservices", "PostgreSQL", "React"]
    for s in expected:
        assert s in skills


def test_extract_skills_vietnamese_context():
    text = "Kỹ năng chính: Lập trình Java, Spring Boot, cơ sở dữ liệu PostgreSQL và Docker."
    skills = extract_skills_from_text(text)
    assert "Java" in skills
    assert "Spring Boot" in skills
    assert "PostgreSQL" in skills
    assert "Docker" in skills


def test_ambiguous_prose_does_not_extract_false_skills():
    """Ordinary prose words ('rest', 'go', 'spring 2024', 'node 5') must not match technical skills."""
    text = "The rest of the company will go on vacation in spring 2024 to node 5."
    skills = extract_skills_from_text(text)
    assert skills == []


def test_spring_as_technical_skill_matches():
    """Spring matches when used in a technical context without a calendar year."""
    text = "Experienced in Spring Framework, Java, and Hibernate."
    skills = extract_skills_from_text(text)
    assert "Spring" in skills
    assert "Java" in skills


def test_experience_years_vietnamese_and_english():
    assert extract_experience_years("5 năm kinh nghiệm làm backend") == 5
    assert extract_experience_years("Có 3.5 năm kinh nghiệm phát triển phần mềm") == 4
    assert extract_experience_years("Over 4 years of experience with Python") == 4
    assert extract_experience_years("2 yrs of experience") == 2
    assert extract_experience_years("18 tháng kinh nghiệm") == 2


def test_unrelated_numbers_not_extracted_as_experience():
    """Birth years and study durations without working experience context must not be extracted."""
    text = "Học đại học 4 năm tại trường Bách Khoa. Sinh năm 1999. Chưa có kinh nghiệm đi làm."
    years = extract_experience_years(text)
    assert years == 0


def test_experience_years_does_not_invent_duration():
    assert extract_experience_years("") is None
    assert extract_experience_years("Lập trình viên nhiệt tình và đam mê học hỏi.") is None


@pytest.mark.parametrize(
    ("text", "skills", "negated", "years"),
    [
        ("No experience with Java but 4+ years of experience with Python.", ["Python"], {"Java"}, 4),
        ("Chưa có kinh nghiệm với Java nhưng 4+ năm kinh nghiệm với Python.", ["Python"], {"Java"}, 4),
        ("No experience with Java, Docker or K8s, 4 years of experience with .NET Core.",
         [".NET Core"], {"Docker", "Java", "Kubernetes"}, 4),
        ("Chua tung dung Java hay Docker; da lam viec voi Vue.js va Node.js.",
         ["Node.js", "Vue.js"], {"Docker", "Java"}, None),
        ("Never used K8s; now use Kubernetes. No Docker.", ["Kubernetes"], {"Docker"}, None),
        ("Python, not Java. AWS is not required; Docker required.", ["Docker", "Python"], {"AWS", "Java"}, None),
        ("Not only Java but also PostgreSQL.", ["Java", "PostgreSQL"], set(), None),
        ("Không chỉ Java mà còn PostgreSQL.", ["Java", "PostgreSQL"], set(), None),
        ("0 years of experience with Java.", [], {"Java"}, 0),
        ("Kinh nghiệm: 0 năm với Java.", [], {"Java"}, 0),
        ("Chưa có kinh nghiệm làm việc.", [], set(), 0),
        ("Java. Worked from 2020–2024. Experience: 2024 years.", ["Java"], set(), None),
        ("Kinh nghiệm: 4+ năm với Java.", ["Java"], set(), 4),
        ("4+ years of hands-on experience with Kubernetes.", ["Kubernetes"], set(), 4),
        ("Có 3,5 năm kinh nghiệm làm việc với Java.", ["Java"], set(), 4),
        ("0.25 years of experience with Java.", ["Java"], set(), 0),
    ],
)
def test_bilingual_normalizer_snapshot(text, skills, negated, years):
    cv = normalize_cv(text)
    assert (NORMALIZER_VERSION, cv.skills, extract_negated_skills_from_text(text), cv.experience_years) == (
        "normalizer-v1.2.0", skills, negated, years,
    )


def test_negation_scope_stops_at_unrelated_prepositional_phrase():
    jd = normalize_jd(
        "Platform Engineer",
        "Operate clusters without downtime using Kubernetes and Terraform. 3 years of experience.",
        "",
    )
    assert jd.required_skills == ["Kubernetes", "Terraform"]
    assert jd.required_experience_years == 3

    cv_text = "Built REST APIs without downtime using Docker and Kubernetes."
    assert extract_skills_from_text(cv_text) == ["Docker", "Kubernetes", "REST API"]
    assert extract_negated_skills_from_text(cv_text) == set()

    vi_text = "Vận hành hệ thống không gián đoạn với Kubernetes và Docker."
    assert extract_skills_from_text(vi_text) == ["Docker", "Kubernetes"]
    assert extract_negated_skills_from_text(vi_text) == set()

    for negated_text, expected_negated in [
        ("No experience with Java.", {"Java"}),
        ("Without using Docker.", {"Docker"}),
        ("Chưa có kinh nghiệm với Java.", {"Java"}),
        ("Chưa từng dùng Java hay Docker.", {"Docker", "Java"}),
        ("Chưa có kinh nghiệm thực tế với Java.", {"Java"}),
        ("Không có kinh nghiệm thực tế với Docker và Kubernetes.", {"Docker", "Kubernetes"}),
        ("Không yêu cầu sử dụng Docker và Kubernetes.", {"Docker", "Kubernetes"}),
        ("Không cần dùng Java.", {"Java"}),
        ("Không bắt buộc sử dụng AWS.", {"AWS"}),
        ("No experience in production with Java.", {"Java"}),
        ("No requirement for Docker.", {"Docker"}),
        ("Do not know how to use Java.", {"Java"}),
        ("Not familiar enough with Kubernetes.", {"Kubernetes"}),
        ("Không thể sử dụng Docker.", {"Docker"}),
        ("Khong can dung Java.", {"Java"}),
        ("Not able to use Java.", {"Java"}),
    ]:
        assert extract_skills_from_text(negated_text) == []
        assert extract_negated_skills_from_text(negated_text) == expected_negated

    for positive_text, expected_positive in [
        ("Built REST APIs without any downtime using Docker.", ["Docker", "REST API"]),
        ("Vận hành hệ thống không có gián đoạn với Kubernetes và Docker.", ["Docker", "Kubernetes"]),
        ("Operate clusters without the downtime using Kubernetes.", ["Kubernetes"]),
    ]:
        assert extract_skills_from_text(positive_text) == expected_positive
        assert extract_negated_skills_from_text(positive_text) == set()


@pytest.mark.parametrize(
    ("text", "expected_years"),
    [
        ("3-5 years of experience", 3),
        ("3–5 years of experience", 3),
        ("2-3 năm kinh nghiệm", 2),
        ("Experience: 3-5 years", 3),
        ("2020-2024", None),
        ("1 month experience", 0),
        ("1 tháng kinh nghiệm", 0),
        ("5 months of experience", 0),
        ("9 months of experience", 1),
        ("12 months of experience", 1),
        ("1 month experience with Docker. 3 years of experience with Java.", 3),
    ],
)
def test_experience_ranges_and_subyear_months(text, expected_years):
    assert extract_experience_years(text) == expected_years


def test_clause_boundaries_keep_aliases_lists_and_decimal_durations_intact():
    clauses = split_skill_clauses("No Java, Spring Boot or K8s, 3.5 years of experience with Vue.js and .NET Core.")
    assert clauses == ["No Java, Spring Boot or K8s", "3.5 years of experience with Vue.js and .NET Core"]


@pytest.mark.parametrize(
    ("text", "expected_clauses", "expected_skills", "expected_negated", "expected_years"),
    [
        (
            "No Java, 3-5 years of experience with Python.",
            ["No Java", "3-5 years of experience with Python"],
            ["Python"],
            {"Java"},
            3,
        ),
        (
            "Không dùng Java, 2-3 năm kinh nghiệm với Python.",
            ["Không dùng Java", "2-3 năm kinh nghiệm với Python"],
            ["Python"],
            {"Java"},
            2,
        ),
        (
            "No Java, 3–5 years of experience with Python.",
            ["No Java", "3–5 years of experience with Python"],
            ["Python"],
            {"Java"},
            3,
        ),
    ],
)
def test_comma_before_duration_range_splits_clause_and_preserves_positive_skills(
    text, expected_clauses, expected_skills, expected_negated, expected_years,
):
    assert split_skill_clauses(text) == expected_clauses
    assert extract_skills_from_text(text) == expected_skills
    assert extract_negated_skills_from_text(text) == expected_negated
    assert extract_experience_years(text) == expected_years


@pytest.mark.parametrize("requirements", ["No experience required.", "Kinh nghiệm: 0 năm."])
def test_jd_explicit_zero_is_not_replaced_by_a_description_duration(requirements):
    parsed = normalize_jd("Software Engineer", "4 years of experience.", requirements)
    assert parsed.required_experience_years == 0


def test_education_vietnamese_and_english():
    summary_vi, items_vi = extract_education("Tốt nghiệp Đại học Bách Khoa, Kỹ sư Công nghệ Thông tin, năm 2021.")
    assert summary_vi is not None
    assert "Đại học Bách Khoa" in summary_vi
    assert len(items_vi) >= 1
    assert items_vi[0].degree == "Bachelor"
    assert items_vi[0].graduation_year == 2021

    summary_en, items_en = extract_education("Master of Science in Computer Science, University of Science, 2022.")
    assert summary_en is not None
    assert "Master" in summary_en
    assert items_en[0].degree == "Master"
    assert items_en[0].graduation_year == 2022


def test_education_empty_does_not_invent_degree():
    summary, items = extract_education("Chưa có thông tin học vấn.")
    assert summary is None
    assert items == []


def test_job_title_normalization_and_seniority():
    title_vi, sen_vi = normalize_job_title("Senior Lập trình viên Backend")
    assert title_vi == "Backend Developer"
    assert sen_vi == "Senior"

    title_en, sen_en = normalize_job_title("Lead Software Engineer")
    assert title_en == "Software Engineer"
    assert sen_en == "Lead"

    title_fresher, sen_fresher = normalize_job_title("Fresher Frontend Developer")
    assert title_fresher == "Frontend Developer"
    assert sen_fresher == "Junior"


def test_language_extraction():
    text = """
    Ngoại ngữ:
    - Tiếng Anh: Thành thạo (IELTS 7.5)
    - Tiếng Nhật: Giao tiếp cơ bản (JLPT N3)
    - Tiếng Việt: Bản ngữ
    """
    langs = extract_languages_from_text(text)
    lang_map = {l.language: l.proficiency for l in langs}

    assert "English" in lang_map
    assert lang_map["English"] == "IELTS 7.5"
    assert "Japanese" in lang_map
    assert lang_map["Japanese"] == "JLPT N3"
    assert "Vietnamese" in lang_map
    assert lang_map["Vietnamese"] == "Native"


def test_contact_info_extraction_does_not_invent_defaults():
    text = "Nguyễn Văn Hùng\nEmail: hung.nv@example.com\nĐiện thoại: 0912345678"
    name, email, phone = extract_contact_info(text)
    assert name == "Nguyễn Văn Hùng"
    assert email == "hung.nv@example.com"
    assert phone == "0912345678"

    # Empty text must return None, not fake defaults
    name_empty, email_empty, phone_empty = extract_contact_info("")
    assert name_empty is None
    assert email_empty is None
    assert phone_empty is None


def test_normalize_cv_on_minimal_text_does_not_invent_data():
    minimal_cv = "Trần Trọng Nghĩa\nKhông có thông tin kỹ năng."
    parsed = normalize_cv(minimal_cv)

    assert parsed.full_name == "Trần Trọng Nghĩa"
    assert parsed.email is None
    assert parsed.phone is None
    assert parsed.skills == []
    assert parsed.experience_years is None
    assert parsed.education is None
    assert parsed.work_experience == []
    assert parsed.languages == []


def test_p8_22_postfix_negation_and_contrast_splitting():
    assert extract_skills_from_text("Docker (không sử dụng), Java, PostgreSQL") == ["Java", "PostgreSQL"]
    assert extract_negated_skills_from_text("Docker (không sử dụng), Java, PostgreSQL") == {"Docker"}
    assert extract_skills_from_text("AWS (not experienced), Spring Boot") == ["Spring Boot"]
    assert extract_negated_skills_from_text("AWS (not experienced), Spring Boot") == {"AWS"}
    assert extract_skills_from_text("Java - chưa có kinh nghiệm, Python - 4+ năm kinh nghiệm") == ["Python"]
    assert extract_negated_skills_from_text("Java - chưa có kinh nghiệm, Python - 4+ năm kinh nghiệm") == {"Java"}
    assert extract_experience_years("Java - chưa có kinh nghiệm, Python - 4+ năm kinh nghiệm") == 4
    assert extract_skills_from_text("No experience with Java, strong in Python and PostgreSQL.") == ["PostgreSQL", "Python"]
    assert extract_negated_skills_from_text("No experience with Java, strong in Python and PostgreSQL.") == {"Java"}


def test_p8_22_extended_4plus_and_max_duration():
    assert extract_experience_years("Kinh nghiệm: từ 4+ năm trở lên với Java, PostgreSQL.") == 4
    assert extract_experience_years("Yêu cầu: từ 3+ năm trở lên kinh nghiệm làm việc với React, TypeScript.") == 3
    assert extract_experience_years("4+ years of backend experience with Java, Spring Boot, and Docker.") == 4
    assert extract_experience_years("4+ years of production experience in Kubernetes and Terraform.") == 4
    assert extract_experience_years("1 year of experience with Docker. 4+ years of experience with Java and Spring Boot.") == 4


def test_p8_22_overlapping_work_periods_and_education_exclusion():
    text = (
        "Education:\n"
        "University of Technology (09/2017 - 06/2021), Bachelor of Computer Science\n"
        "Work Experience:\n"
        "Senior Backend Developer - AlphaTech (01/2021 - 12/2023)\n"
        "- Java, Spring Boot, PostgreSQL\n"
        "Part-time Consultant - BetaLab (01/2022 - 12/2023)\n"
        "- Java, Docker\n"
    )
    parsed = normalize_cv(text)
    assert len(parsed.work_experience) == 2
    assert parsed.experience_years == 3
    assert parsed.skills == ["Docker", "Java", "PostgreSQL", "Spring Boot"]


def test_p8_22_jd_preferred_before_required_does_not_swallow_mandatory():
    parsed = normalize_jd("Backend Developer", "Preferred: Kafka\nRequired: Java, Spring Boot", "")
    assert parsed.required_skills == ["Java", "Spring Boot"]
    assert parsed.preferred_skills == ["Kafka"]


def test_rc01_skill_before_experience_and_negation_scoping():
    from app.schemas.ai import MatchScoreRequest
    from app.services.providers import DeterministicTestProvider

    provider = DeterministicTestProvider()
    job = dict(
        job_title="Python Developer",
        job_description="Build backend services in Python.",
        job_requirements="Requires 4 years of experience with Python.",
    )
    for cv_text in (
        "4 years of Python experience. No experience with Java.",
        "4 years of Python experience.",
        "No experience with Java. 4 years of Python experience.",
        "4 years of experience with Python. No experience with Java.",
        "4 năm kinh nghiệm Python. Không có kinh nghiệm Java.",
    ):
        res = provider.calculate_match(MatchScoreRequest(**job, cv_text=cv_text))
        assert res.overall_score == 100, (cv_text, res.overall_score, res.rationale)
        assert res.skills_score == 100
        assert res.experience_score == 100
        assert res.breakdown["credited_experience_years"] == 4
        assert res.breakdown["experience_basis"] == "skill_linked_duration"

    for cv_text in (
        "5 years of experience with Python. 2 years of experience with Java.",
        "2 years of experience with Java. 5 years of experience with Python.",
    ):
        res = provider.calculate_match(MatchScoreRequest(**job, cv_text=cv_text))
        assert res.overall_score == 100
        assert res.breakdown["credited_experience_years"] == 5

    # Ensure non-duration temporal phrases do not produce false duration matches.
    assert extract_experience_years("4 years ago I got experience with Python.") is None


def test_rc02_inline_education_and_skills_headers_excluded():
    from datetime import date
    from app.schemas.ai import MatchScoreRequest
    from app.services.providers import DeterministicTestProvider

    ref = date(2026, 12, 24)
    provider = DeterministicTestProvider()
    job = dict(
        job_title="Python Developer",
        job_description="Build backend services in Python.",
        job_requirements="Requires 4 years of experience with Python.",
    )
    for cv_text in (
        "Education: 01/2018 - 01/2022 Computer Science\nSkills: Python",
        "Học vấn: 01/2018 - 01/2022 Khoa học máy tính\nKỹ năng: Python",
        "Skills: Python",
    ):
        parsed = normalize_cv(cv_text, reference_date=ref)
        assert parsed.work_experience == [], cv_text
        assert parsed.experience_years is None, cv_text
        res = provider.calculate_match(MatchScoreRequest(**job, cv_text=cv_text))
        assert res.overall_score == 60, (cv_text, res.overall_score, res.rationale)
        assert res.skills_score == 100
        assert res.experience_score is None
        assert res.breakdown["credited_experience_years"] is None
        assert res.breakdown["experience_basis"] == "unknown"

    # Concurrent valid work experience during education must still be counted.
    concurrent = (
        "Education: 01/2018 - 01/2022 Computer Science\n"
        "Work Experience:\n"
        "Python Developer 01/2020 - 01/2022\n"
        "Skills: Python"
    )
    parsed_concurrent = normalize_cv(concurrent, reference_date=ref)
    assert len(parsed_concurrent.work_experience) == 1
    assert parsed_concurrent.experience_years == 2


def test_rc03_future_and_ongoing_work_intervals_respect_reference_date():
    from datetime import date
    from app.services.normalizer import (
        compute_non_overlapping_work_years,
        extract_work_history,
        parse_work_interval,
    )

    ref = date(2026, 12, 24)
    assert parse_work_interval("01/2028", "01/2033", reference_date=ref) is None
    assert parse_work_interval("01/2025", "01/2024", reference_date=ref) is None
    # Ongoing and future-ending jobs are capped at the reference month (2026-12 = 24 months from 2025-01).
    ongoing = parse_work_interval("01/2025", "Present", reference_date=ref)
    future_end = parse_work_interval("01/2025", "01/2030", reference_date=ref)
    assert ongoing == (2025 * 12, 2026 * 12 + 11)
    assert future_end == ongoing

    # Overlapping + future entry: future entry dropped, overlapping capped at 2026-12 -> 36 months = 3 years.
    text = (
        "Python Developer 01/2024 - 01/2026\n"
        "Backend Engineer 01/2025 - 01/2030\n"
        "Future Lead 01/2028 - 01/2032\n"
    )
    items = extract_work_history(text, reference_date=ref)
    assert len(items) == 2
    assert compute_non_overlapping_work_years(items, reference_date=ref) == 3

    future_only = normalize_cv("Python Developer 01/2028 - 01/2033", reference_date=ref)
    assert future_only.work_experience == []
    assert future_only.experience_years is None


def test_pr86_followup_rank_endpoint_regressions():
    from fastapi.testclient import TestClient
    from app.main import app

    client = TestClient(app)
    base_job = {
        "job_id": "qa-phase8-followup",
        "job_title": "Python Developer",
        "job_description": "Build backend services in Python.",
        "job_requirements": "Requires 4 years of experience with Python.",
    }
    payload = {
        **base_job,
        "candidates": [
            {
                "candidate_id": "rc03-future-after-valid",
                "cv_text": (
                    "Work Experience\n"
                    "Java Developer 01/2018 - 01/2022\n"
                    "Python Developer 01/2028 - 01/2033\n"
                    "- Built APIs using Python."
                ),
            },
            {
                "candidate_id": "rc03-reversed-after-valid",
                "cv_text": (
                    "Work Experience\n"
                    "Java Developer 01/2018 - 01/2022\n"
                    "Python Developer 01/2024 - 01/2023\n"
                    "- Built APIs using Python."
                ),
            },
            {
                "candidate_id": "rc02-certifications-dates",
                "cv_text": (
                    "Experience\n"
                    "Java Developer 01/2018 - 01/2022\n"
                    "Certifications\n"
                    "Python Certificate 01/2018 - 01/2022"
                ),
            },
            {
                "candidate_id": "rc02-student-assistant-work",
                "cv_text": (
                    "Work Experience\n"
                    "Python Student Assistant 01/2018 - 01/2022"
                ),
            },
            {
                "candidate_id": "rc02-education-emdash-after-work",
                "cv_text": (
                    "Work Experience\n"
                    "Java Developer 01/2013 - 01/2017\n"
                    "Education — Example University, BSc Computer Science 01/2018 - 01/2022, coursework in Python."
                ),
            },
            {
                "candidate_id": "rc02-education-pipe-after-work",
                "cv_text": (
                    "Work Experience\n"
                    "Java Developer 01/2013 - 01/2017\n"
                    "Education | Example University, BSc Computer Science 01/2018 - 01/2022, coursework in Python."
                ),
            },
            {
                "candidate_id": "rc02-education-hyphen-after-work",
                "cv_text": (
                    "Work Experience\n"
                    "Java Developer 01/2013 - 01/2017\n"
                    "Học vấn - Đại học CNTT, Khoa học máy tính 01/2018 - 01/2022, dự án môn học Python."
                ),
            },
        ],
    }
    resp = client.post("/api/v1/match/rank", json=payload)
    assert resp.status_code == 200, resp.text
    by_id = {c["candidate_id"]: c for c in resp.json()["ranked_candidates"]}

    # RC03: Invalid/future entries must close the previous job so Python bullets do not leak into Java tenure.
    # Candidate still has 4 reported Java years, so Python experience credit is gated to 0 (unverified_scope).
    for cid in ("rc03-future-after-valid", "rc03-reversed-after-valid"):
        c = by_id[cid]
        assert c["overall_score"] == 60, (cid, c)
        assert c["experience_score"] == 0, (cid, c)
        assert c["breakdown"]["credited_experience_years"] == 0, (cid, c)
        assert c["breakdown"]["experience_basis"] == "unverified_scope", (cid, c)
        assert c["breakdown"]["experience_gated"] is True, (cid, c)

    # RC02: Date ranges inside Certifications or inline Education (em-dash / pipe / hyphen) must not count as work.
    for cid in (
        "rc02-certifications-dates",
        "rc02-education-emdash-after-work",
        "rc02-education-pipe-after-work",
        "rc02-education-hyphen-after-work",
    ):
        c = by_id[cid]
        assert c["overall_score"] == 60, (cid, c)
        assert c["experience_score"] == 0, (cid, c)
        assert c["breakdown"]["credited_experience_years"] == 0, (cid, c)
        assert c["breakdown"]["experience_basis"] == "unverified_scope", (cid, c)
        assert c["breakdown"]["experience_gated"] is True, (cid, c)

    # RC02: Valid student job inside Work Experience must still be credited.
    student = by_id["rc02-student-assistant-work"]
    assert student["overall_score"] == 100, student
    assert student["experience_score"] == 100, student
    assert student["breakdown"]["credited_experience_years"] == 4, student
    assert student["breakdown"]["experience_basis"] == "work_history_skill_linked", student
