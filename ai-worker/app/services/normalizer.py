"""Domain normalization and parsing engine for CVs and Job Descriptions (JDs).

Provides decoupled, deterministic text normalization for:
- Technical and functional skills (with canonical alias mappings)
- Work experience and durations (supporting Vietnamese and English)
- Education qualifications and institutions
- Job titles and seniority levels
- Human languages and proficiency levels
"""

from datetime import date
import re
import unicodedata
from typing import Any, Dict, List, Optional, Set, Tuple

from app.schemas.ai import (
    EducationItem,
    LanguageItem,
    ParsedCVData,
    ParsedJDData,
    WorkExperienceItem,
)


# =============================================================================
# Canonical Skill Taxonomy & Aliases
# =============================================================================

NORMALIZER_VERSION = "normalizer-v1.2.0"

CANONICAL_SKILL_MAP: Dict[str, str] = {
    # Languages
    "java": "Java",
    "python": "Python",
    "py": "Python",
    "javascript": "JavaScript",
    "js": "JavaScript",
    "typescript": "TypeScript",
    "ts": "TypeScript",
    "golang": "Go",
    "go language": "Go",
    "c#": "C#",
    "csharp": "C#",
    "c sharp": "C#",
    "c++": "C++",
    "cpp": "C++",
    "php": "PHP",
    "ruby": "Ruby",
    "rust": "Rust",
    "kotlin": "Kotlin",
    "swift": "Swift",
    "dart": "Dart",
    "scala": "Scala",

    # Frameworks & Libraries
    "spring boot": "Spring Boot",
    "springboot": "Spring Boot",
    "spring framework": "Spring",
    "spring cloud": "Spring Cloud",
    "spring security": "Spring Security",
    "spring mvc": "Spring MVC",
    "spring": "Spring",
    "fastapi": "FastAPI",
    "django": "Django",
    "flask": "Flask",
    "react": "React",
    "reactjs": "React",
    "react.js": "React",
    "vue": "Vue.js",
    "vuejs": "Vue.js",
    "vue.js": "Vue.js",
    "angular": "Angular",
    "angularjs": "Angular",
    "nextjs": "Next.js",
    "next.js": "Next.js",
    "nodejs": "Node.js",
    "node.js": "Node.js",
    "node js": "Node.js",
    "express": "Express",
    "expressjs": "Express",
    "nest": "NestJS",
    "nestjs": "NestJS",
    ".net core": ".NET Core",
    ".net": ".NET",
    "dotnet": ".NET",
    "asp.net": "ASP.NET",
    "laravel": "Laravel",

    # Databases & Storage
    "postgresql": "PostgreSQL",
    "postgres": "PostgreSQL",
    "pgsql": "PostgreSQL",
    "mysql": "MySQL",
    "sql server": "SQL Server",
    "mssql": "SQL Server",
    "oracle": "Oracle",
    "mongodb": "MongoDB",
    "mongo": "MongoDB",
    "redis": "Redis",
    "elasticsearch": "Elasticsearch",
    "cassandra": "Cassandra",
    "sqlite": "SQLite",
    "sql": "SQL",
    "nosql": "NoSQL",

    # Cloud & DevOps
    "docker": "Docker",
    "kubernetes": "Kubernetes",
    "k8s": "Kubernetes",
    "aws": "AWS",
    "amazon web services": "AWS",
    "gcp": "GCP",
    "google cloud": "GCP",
    "google cloud platform": "GCP",
    "azure": "Azure",
    "microsoft azure": "Azure",
    "ci/cd": "CI/CD",
    "cicd": "CI/CD",
    "jenkins": "Jenkins",
    "gitlab": "GitLab",
    "github": "GitHub",
    "github actions": "GitHub Actions",
    "terraform": "Terraform",
    "ansible": "Ansible",
    "linux": "Linux",
    "git": "Git",

    # Architecture, Protocols & Concepts
    "rest api": "REST API",
    "restful api": "REST API",
    "restful": "REST API",
    "rest apis": "REST API",
    "graphql": "GraphQL",
    "grpc": "gRPC",
    "microservices": "Microservices",
    "microservice": "Microservices",
    "kafka": "Kafka",
    "apache kafka": "Kafka",
    "rabbitmq": "RabbitMQ",
    "unit test": "Unit Testing",
    "unit testing": "Unit Testing",
    "system design": "System Design",

    # Web & UI
    "html": "HTML",
    "html5": "HTML",
    "css": "CSS",
    "css3": "CSS",
    "sass": "Sass",
    "tailwind": "Tailwind CSS",
    "tailwindcss": "Tailwind CSS",
    "bootstrap": "Bootstrap",
    "redux": "Redux",

    # Analytics & BI
    "power bi": "Power BI",
    "powerbi": "Power BI",
    "tableau": "Tableau",
    "data warehousing": "Data Warehousing",
    "data warehouse": "Data Warehousing",
}

# Prefer longer aliases and compile once; matching runs for each local clause.
_SKILL_PATTERNS = []
for _alias in sorted(CANONICAL_SKILL_MAP, key=len, reverse=True):
    _boundary = r"[\w#+]" if _alias in {"c#", "c++", ".net", ".net core"} else r"\w"
    _SKILL_PATTERNS.append((_alias, re.compile(rf"(?<!{_boundary}){re.escape(_alias)}(?!{_boundary})")))


def _normalize_text_for_search(text: str) -> str:
    """Normalize text into lowercased NFKC unicode form."""
    if not text:
        return ""
    normalized = unicodedata.normalize("NFKC", text)
    return normalized.lower()


# Split scope at sentence/list boundaries and at signals that start a new claim.
# Dots internal to skill aliases or decimals are not sentence boundaries.
_CLAUSE_BOUNDARY = re.compile(
    r"[\r\n;|!?•]+|(?<!\d)[–—]|[–—](?!\d)|\.(?=\s|$)|"
    r"\b(?:but\s+also|but|however|whereas|instead|although|nhưng|nhung|"
    r"tuy nhiên|tuy nhien|trong khi|còn)\b|"
    r"(?:(?<!\d),\s*(?=\S)|,\s+(?=\S)|\b(?:and|và|va|mà|ma)\s+)(?=[\"“']?(?:"
    r"(?:i\s+|tôi\s+|toi\s+)?(?:have|has|use[ds]?|using|worked|work|know|built|"
    r"no|not|without|never|lack\w*|experience|experienced|familiar|skilled|proficient|"
    r"strong|solid|expert|"
    r"có|co|dùng|dung|sử dụng|su dung|đã|da|làm|lam|không|khong|chưa|chua|"
    r"kinh nghiệm|kinh nghiem|thành thạo|thanh thao|vững|vung|giỏi|gioi|rành|ranh)\b|"
    r"\d+(?:[.,]\d+)?(?:\s*[-–—]\s*\d+(?:[.,]\d+)?|\s+(?:to|đến|den)\s+\d+(?:[.,]\d+)?)?\s*\+?\s*-?\s*"
    r"(?:years?|yrs?|months?|mos?|năm|nam|tháng|thang)\b))",
    re.IGNORECASE,
)

_POSTFIX_NEG_COMMA = re.compile(
    r"(\b(?:not\s+experienced|not\s+required|not\s+needed|not\s+used|not\s+supported|not\s+known|"
    r"no\s+(?:prior\s+)?(?:hands[- ]on\s+)?(?:experience|exp|knowledge)|"
    r"không\s+sử\s+dụng|khong\s+su\s+dung|không\s+dùng|khong\s+dung|"
    r"không\s+bắt\s+buộc|khong\s+bat\s+buoc|không\s+cần|khong\s+can|không\s+yêu\s+cầu|khong\s+yeu\s+cau|"
    r"chưa\s+dùng|chua\s+dung|chưa\s+sử\s+dụng|chua\s+su\s+dung|chưa\s+biết|chua\s+biet|"
    r"chưa\s+có\s+kinh\s+nghiệm|chua\s+co\s+kinh\s+nghiem|"
    r"không\s+có\s+kinh\s+nghiệm|khong\s+co\s+kinh\s+nghiem|"
    r"0\s+năm\s+kinh\s+nghiệm|0\s+nam\s+kinh\s+nghiem|"
    r"0\s+years?\s+of\s+experience)\s*\)?)\s*,\s*(?=\S)",
    re.IGNORECASE,
)

_SENTENCE_BOUNDARY = re.compile(
    r"[\r\n;|!?•]+|(?<!\d)[–—]|[–—](?!\d)|\.(?=\s|$)|"
    r"\b(?:but\s+also|but|however|whereas|instead|although|nhưng|nhung|"
    r"tuy nhiên|tuy nhien|trong khi|còn)\b",
    re.IGNORECASE,
)

_NEGATION = re.compile(
    r"\b(?:no\b(?!\s+(?:less|fewer)\s+than\b)|not\b(?!\s+(?:only|just|merely|"
    r"less than)\b)|without|never|lacks?|lack of|(?:do|does|did|have|has|had)[’']?n[’']t|"
    r"neither|nor|except(?:\s+for)?|excluding|"
    r"(?:không|khong)\b(?!\s+(?:chỉ|chi|những|nhung|ít hơn|it hon|dưới|duoi)\b)|"
    r"(?:chưa|chua)\b|(?:ngoại trừ|ngoai tru))\b|"
    r"\b(?:0|zero)\s*[- ]?\s*(?:(?:years?|yrs?|months?|mos?|năm|nam|tháng|thang)"
    r"\s+(?:of\s+)?)?(?:experience|exp|kinh nghiệm|kinh nghiem)\b|"
    r"\b(?:experience|exp|kinh nghiệm|kinh nghiem)\b[\s:]+(?:0|zero)\s*"
    r"(?:years?|yrs?|months?|mos?|năm|nam|tháng|thang)\b",
)

_NEGATION_SCOPE_BREAK = re.compile(
    r"\b(?:using|with|in|on|via|by|through|from|for|to|utilizing|leveraging|"
    r"sử dụng|su dung|dùng|dung|với|voi|trong|bằng|bang|trên|tren|qua)\b"
)

_NEGATION_BRIDGE_TERM = re.compile(
    r"\b(?:"
    r"experience|experienced|exp|exposure|background|knowledge|proficiency|proficient|"
    r"expertise|familiar|familiarity|skills?|skilled|comfortable|competent|versed|"
    r"work(?:ed|ing)?|use[ds]?|using|built|build(?:ing)?|develop(?:ed|ing)?|"
    r"cod(?:ed|ing)|written|writ(?:e|ing)|know(?:n|ing)?|"
    r"require(?:ment|ments|d|s)?|needed|need|able|how|ever|hands[- ]on|"
    r"kinh nghiệm|kinh nghiem|kiến thức|kien thuc|kỹ năng|ky nang|"
    r"làm việc|lam viec|làm|lam|tiếp xúc|tiep xuc|thành thạo|thanh thao|"
    r"quen(?:\s+thuộc|\s+thuoc)?|từng|tung|biết|biet|"
    r"yêu cầu|yeu cau|cần|bắt buộc|bat buoc|đòi hỏi|doi hoi|thể"
    r")\b|^(?:the|can(?:\s+thiet)?)$"
)

_POSTFIX_NEGATION = re.compile(
    r"^\s*(?::\s*|[-(–—]\s*)?(?:is\s+|are\s+)?(?:"
    r"not\s+(?:required|needed|used|supported|known|experienced)|"
    r"no\s+(?:prior\s+)?(?:hands[- ]on\s+)?(?:experience|exp|knowledge)|"
    r"(?:0|zero)\s*(?:years?|yrs?|months?|mos?)(?:\s+(?:of\s+)?(?:experience|exp))?|"
    r"none\b|"
    r"(?:không|khong)\s+(?:bắt buộc|bat buoc|cần|can|yêu cầu|yeu cau|dùng|dung|sử dụng|su dung|biết|biet|có\s+kinh nghiệm|co\s+kinh nghiem)|"
    r"(?:chưa|chua)\s+(?:dùng|dung|sử dụng|su dung|biết|biet|từng\s+(?:dùng|dung|sử dụng|su dung)|có\s+kinh nghiệm|co\s+kinh nghiem|làm việc|lam viec)|"
    r"0\s*(?:năm|nam|tháng|thang)(?:\s+(?:kinh nghiệm|kinh nghiem))?)\b",
)


def split_skill_clauses(text: str) -> List[str]:
    """Split text into local skill/experience evidence clauses, retaining skill lists."""
    normalized = unicodedata.normalize("NFKC", text or "")
    normalized = _POSTFIX_NEG_COMMA.sub(r"\1\n", normalized)
    return [part.strip(" ,:\t") for part in _CLAUSE_BOUNDARY.split(normalized)
            if part.strip(" ,:\t")]


def split_skill_sentences(text: str) -> List[str]:
    """Split text at sentence/list/contrast boundaries without splitting commas."""
    normalized = unicodedata.normalize("NFKC", text or "")
    return [part.strip(" ,:\t") for part in _SENTENCE_BOUNDARY.split(normalized)
            if part.strip(" ,:\t")]


def _is_negated_at(clean_text: str, pos: int) -> bool:
    """Check whether the nearest preceding negation still governs position `pos`."""
    preceding = [m for m in _NEGATION.finditer(clean_text) if m.start() < pos]
    if not preceding:
        return False
    neg = preceding[-1]
    between = clean_text[neg.end():pos]
    for brk in _NEGATION_SCOPE_BREAK.finditer(between):
        prefix = between[:brk.start()].strip(" ,:-")
        if prefix and not _NEGATION_BRIDGE_TERM.search(prefix):
            return False
    return True


def _skill_polarities(text: str) -> Tuple[Set[str], Set[str]]:
    positive: Set[str] = set()
    negative: Set[str] = set()
    for clause in split_skill_clauses(text):
        clean_text = _normalize_text_for_search(clause)
        matches = sorted(_skill_spans(clean_text))
        for index, (start, end, skill) in enumerate(matches):
            # A postfix qualifier applies to its preceding skill, not the next clause.
            next_start = matches[index + 1][0] if index + 1 < len(matches) else len(clean_text)
            if _is_negated_at(clean_text, start) or _POSTFIX_NEGATION.match(clean_text[end:next_start]):
                negative.add(skill)
            else:
                positive.add(skill)
    return positive, negative


def extract_skills_from_text(text: str) -> List[str]:
    """Extract positively attested canonical skills, excluding negated mentions."""
    positive, _ = _skill_polarities(text)
    return sorted(positive)


def extract_negated_skills_from_text(text: str) -> Set[str]:
    """Return canonical skills mentioned negatively with no positive evidence elsewhere."""
    positive, negative = _skill_polarities(text)
    return negative - positive


def _skill_spans(clean_text: str) -> List[Tuple[int, int, str]]:
    matched: List[Tuple[int, int, str]] = []
    used_spans: List[Tuple[int, int]] = []

    for raw_skill, pattern in _SKILL_PATTERNS:
        canonical = CANONICAL_SKILL_MAP[raw_skill]
        for m in pattern.finditer(clean_text):
            start, end = m.span()
            # If this span overlaps an already matched longer span, skip it
            if any(start < e and s < end for s, e in used_spans):
                continue

            # Context check for 'spring' to avoid academic terms like 'spring 2024' or 'spring semester'
            if raw_skill == "spring":
                surrounding_after = clean_text[end:min(len(clean_text), end + 15)]
                if re.match(r"\s*(?:\d{4}|semester|break|kỳ|hoc ky)\b", surrounding_after):
                    continue

            used_spans.append((start, end))
            matched.append((start, end, canonical))

    return matched


def canonicalize_skill(skill: str) -> Optional[str]:
    """Return the canonical representation of a single skill string, if recognized."""
    if not skill or not skill.strip():
        return None
    raw = skill.strip().lower()
    return CANONICAL_SKILL_MAP.get(raw, skill.strip())


# =============================================================================
# Job Title Normalization
# =============================================================================

CANONICAL_TITLE_MAP: Dict[str, str] = {
    # Engineering / Development
    "software engineer": "Software Engineer",
    "kỹ sư phần mềm": "Software Engineer",
    "kỹ sư lập trình": "Software Engineer",
    "backend developer": "Backend Developer",
    "backend engineer": "Backend Developer",
    "lập trình viên backend": "Backend Developer",
    "frontend developer": "Frontend Developer",
    "frontend engineer": "Frontend Developer",
    "lập trình viên frontend": "Frontend Developer",
    "fullstack developer": "Full Stack Developer",
    "full stack developer": "Full Stack Developer",
    "lập trình viên fullstack": "Full Stack Developer",
    "mobile developer": "Mobile Developer",
    "lập trình viên di động": "Mobile Developer",
    "android developer": "Mobile Developer",
    "ios developer": "Mobile Developer",
    "devops engineer": "DevOps Engineer",
    "kỹ sư devops": "DevOps Engineer",
    "qa engineer": "QA Engineer",
    "tester": "QA Engineer",
    "kiểm thử viên": "QA Engineer",
    "qc engineer": "QA Engineer",
    "data scientist": "Data Scientist",
    "chuyên viên khoa học dữ liệu": "Data Scientist",
    "data engineer": "Data Engineer",
    "kỹ sư dữ liệu": "Data Engineer",
    "system administrator": "System Administrator",
    "quản trị hệ thống": "System Administrator",
    "solution architect": "Solution Architect",
    "kiến trúc sư giải pháp": "Solution Architect",
    "product manager": "Product Manager",
    "quản lý sản phẩm": "Product Manager",
    "project manager": "Project Manager",
    "quản lý dự án": "Project Manager",
}

SENIORITY_KEYWORDS: Dict[str, str] = {
    "intern": "Intern",
    "thực tập sinh": "Intern",
    "fresher": "Junior",
    "junior": "Junior",
    "middle": "Mid-level",
    "mid": "Mid-level",
    "mid-level": "Mid-level",
    "senior": "Senior",
    "lead": "Lead",
    "tech lead": "Lead",
    "trưởng nhóm": "Lead",
    "principal": "Principal",
    "staff": "Staff",
    "manager": "Manager",
    "trưởng phòng": "Manager",
    "director": "Director",
    "giám đốc": "Director",
}


def normalize_job_title(title: str) -> Tuple[Optional[str], Optional[str]]:
    """
    Normalize raw job title into (canonical_title, seniority).
    Preserves original title if canonical mapping is not found.
    """
    if not title or not title.strip():
        return None, None

    clean = title.strip()
    lower = clean.lower()

    # Detect seniority
    detected_seniority: Optional[str] = None
    for kw, level in SENIORITY_KEYWORDS.items():
        if re.search(rf"\b{re.escape(kw)}\b", lower):
            detected_seniority = level
            break

    # Find canonical role title
    canonical: Optional[str] = None
    for raw_kw, standard_title in CANONICAL_TITLE_MAP.items():
        if raw_kw in lower:
            canonical = standard_title
            break

    return canonical or clean, detected_seniority


# =============================================================================
# Language Extraction & Normalization
# =============================================================================

CANONICAL_LANGUAGE_MAP: Dict[str, str] = {
    "tiếng anh": "English",
    "english": "English",
    "tiếng việt": "Vietnamese",
    "vietnamese": "Vietnamese",
    "tiếng nhật": "Japanese",
    "japanese": "Japanese",
    "tiếng trung": "Chinese",
    "chinese": "Chinese",
    "mandarin": "Chinese",
    "tiếng hàn": "Korean",
    "korean": "Korean",
    "tiếng pháp": "French",
    "french": "French",
    "tiếng đức": "German",
    "german": "German",
}

PROFICIENCY_KEYWORDS: Dict[str, str] = {
    "bản ngữ": "Native",
    "native": "Native",
    "mẹ đẻ": "Native",
    "thành thạo": "Fluent",
    "fluent": "Fluent",
    "lưu loát": "Fluent",
    "chuyên nghiệp": "Professional",
    "professional": "Professional",
    "trung cấp": "Intermediate",
    "intermediate": "Intermediate",
    "khá": "Intermediate",
    "cơ bản": "Basic",
    "sơ cấp": "Basic",
    "basic": "Basic",
    "elementary": "Basic",
}


def extract_languages_from_text(text: str) -> List[LanguageItem]:
    """Extract normalized human languages and proficiency from text clause by clause."""
    if not text:
        return []

    languages: List[LanguageItem] = []
    seen: Set[str] = set()

    for line in text.splitlines():
        line_clean = line.strip()
        if not line_clean:
            continue

        # Split line by comma, semicolon or pipe to localize proficiency to individual language clauses
        clauses = re.split(r"[,;|]", line_clean)
        for clause in clauses:
            clause_clean = clause.strip()
            clause_lower = clause_clean.lower()

            for raw_lang, canonical_lang in CANONICAL_LANGUAGE_MAP.items():
                if re.search(rf"\b{re.escape(raw_lang)}\b", clause_lower):
                    if canonical_lang in seen:
                        continue

                    proficiency: Optional[str] = None

                    # Specific test scores check
                    ielts_match = re.search(r"ielts\s*(\d(?:\.\d+)?)", clause_lower)
                    toeic_match = re.search(r"toeic\s*(\d{3,4})", clause_lower)
                    jlpt_match = re.search(r"jlpt\s*(n[1-5])", clause_lower)

                    if ielts_match:
                        proficiency = f"IELTS {ielts_match.group(1)}"
                    elif toeic_match:
                        proficiency = f"TOEIC {toeic_match.group(1)}"
                    elif jlpt_match:
                        proficiency = f"JLPT {jlpt_match.group(1).upper()}"
                    else:
                        for prof_kw, prof_label in PROFICIENCY_KEYWORDS.items():
                            if re.search(rf"\b{re.escape(prof_kw)}\b", clause_lower):
                                proficiency = prof_label
                                break

                    languages.append(LanguageItem(language=canonical_lang, proficiency=proficiency))
                    seen.add(canonical_lang)

    return languages


# =============================================================================
# Experience Extraction & Normalization
# =============================================================================

_EXPERIENCE_LABEL = r"(?:kinh nghiệm|kinh nghiem|làm việc|lam viec|experience|exp|kn|work(?:ing)?)"
_DURATION = (
    r"(?P<amount>\d{1,3}(?:[.,]\d+)?|zero)"
    r"(?:\s*[-–—]\s*\d{1,3}(?:[.,]\d+)?|\s+(?:to|đến|den)\s+\d{1,3}(?:[.,]\d+)?)?"
    r"\s*\+?\s*-?\s*"
    r"(?P<unit>năm|nam|years?|yrs?|tháng|thang|months?|mos?)\b\s*\+?"
)
_DURATION_INTERVENING_WORDS = (
    r"(?:(?:hands[- ]on|professional|relevant|prior|previous|practical|production|commercial|"
    r"industry|software|backend|frontend|fullstack|devops|data|web|mobile|engineering|development|"
    r"thực tế|thuc te|thực chiến|thuc chien|làm việc|lam viec|đi làm|di lam)\s+)*"
)
_DURATION_SKILL_WORDS = (
    r"(?:(?!(?:no|not|without|zero|never|ago|later|before|after|since|until|when|where|that|which|who|"
    r"chưa|chua|không|khong|trước|truoc|sau|từ|tu|đến|den|khi)\b)"
    r"[a-zA-Z0-9à-ỹ+#./_-]+\s+){1,4}"
)
_DURATION_PATTERNS = (
    re.compile(
        rf"\b{_EXPERIENCE_LABEL}\b[\s:]+(?:(?:at least|over|more than|minimum|min\.?|>=|≥|"
        rf"tối thiểu|toi thieu|ít nhất|it nhat|hơn|hon|trên|tren|từ|tu)\s+)?{_DURATION}"
        rf"(?:\s+(?:trở lên|tro len))?"
    ),
    re.compile(
        rf"(?<![\w.,\-–—]){_DURATION}\s+(?:(?:trở lên|tro len|of)\s+)?"
        rf"{_DURATION_INTERVENING_WORDS}"
        rf"{_EXPERIENCE_LABEL}\b"
    ),
    re.compile(
        rf"(?<![\w.,\-–—]){_DURATION}\s+(?:of\s+)?"
        rf"{_DURATION_INTERVENING_WORDS}"
        rf"{_DURATION_SKILL_WORDS}"
        rf"{_EXPERIENCE_LABEL}\b"
    ),
)
_ZERO_EXPERIENCE = re.compile(
    r"\b(?:no|0|zero|(?:chưa|chua|không|khong)(?:\s+(?:có|co))?)\s+"
    r"(?:(?:practical|prior|previous|work|professional|paid|thực tế|thuc te)\s+)*"
    r"(?:kinh nghiệm|kinh nghiem|experience|exp)\b|"
    r"\b(?:kinh nghiệm|kinh nghiem|experience|exp)\b\s*[:=]\s*(?:0|zero)\s*$"
)


def extract_experience_years(text: str) -> Optional[int]:
    """Return an explicit duration, 0 for explicit absence, or None if unknown.

    When multiple positive durations appear across clauses, returns the maximum
    rather than summing or stopping at the first claim. A positive duration wins
    over a negative claim, which may describe another skill. Calendar dates and
    date ranges (e.g. 2020-2024) are not durations; explicit duration ranges
    (e.g. 3-5 years) use the conservative lower bound.
    """
    explicit_zero = False
    positive_durations: List[int] = []
    for clause in split_skill_clauses(text):
        clean_text = _normalize_text_for_search(clause)
        for pattern in _DURATION_PATTERNS:
            for match in pattern.finditer(clean_text):
                if _is_negated_at(clean_text, match.start()):
                    continue
                amount = match.group("amount")
                value = 0.0 if amount == "zero" else float(amount.replace(",", "."))
                if match.group("unit") in {"tháng", "thang", "month", "months", "mo", "mos"}:
                    value /= 12
                if 0 < value <= 40:
                    rounded = round(value)
                    if rounded > 0:
                        positive_durations.append(rounded)
                    else:
                        explicit_zero = True
                explicit_zero |= value == 0
        explicit_zero |= bool(_ZERO_EXPERIENCE.search(clean_text))
    if positive_durations:
        return max(positive_durations)
    return 0 if explicit_zero else None


_MONTH_NAME_MAP: Dict[str, int] = {
    "jan": 1, "january": 1,
    "feb": 2, "february": 2,
    "mar": 3, "march": 3,
    "apr": 4, "april": 4,
    "may": 5,
    "jun": 6, "june": 6,
    "jul": 7, "july": 7,
    "aug": 8, "august": 8,
    "sep": 9, "sept": 9, "september": 9,
    "oct": 10, "october": 10,
    "nov": 11, "november": 11,
    "dec": 12, "december": 12,
}

_DATE_TOKEN = (
    r"(?:(?:tháng|thang|t)\s*\d{1,2}/\d{4}"
    r"|\d{1,2}/\d{4}"
    r"|\d{4}[-/]\d{1,2}"
    r"|(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|"
    r"aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+\d{4}"
    r"|\d{4}"
    r"|present|current|now|hiện tại|hien tai|nay)"
)

_WORK_DATE_RANGE_PAT = re.compile(
    rf"(?P<start>{_DATE_TOKEN})(?:\s*[-–—]\s*|\s+(?:to|đến|den)\s+)(?P<end>{_DATE_TOKEN})",
    re.IGNORECASE,
)

_INLINE_HEADER_SEP = r"(?:\s*[:|–—]\s*|\s+-\s+)"

_EDUCATION_SECTION_HEADER = re.compile(
    r"^(?:education|academic|học vấn|hoc van|trình độ học vấn|trinh do hoc van)\b[:\s|–—-]*$",
    re.IGNORECASE,
)
_INLINE_EDUCATION_HEADER = re.compile(
    rf"^(?:education|academic|học vấn|hoc van|trình độ học vấn|trinh do hoc van){_INLINE_HEADER_SEP}\S",
    re.IGNORECASE,
)
_WORK_SECTION_HEADER = re.compile(
    r"^(?:work\s+experience|experience|employment(?:\s+history)?|professional\s+experience|"
    r"kinh nghiệm(?:\s+làm việc)?|kinh nghiem(?:\s+lam viec)?|quá trình làm việc|qua trinh lam viec)\b[:\s|–—-]*$",
    re.IGNORECASE,
)
_INLINE_WORK_HEADER = re.compile(
    rf"^(?:work\s+experience|experience|employment(?:\s+history)?|professional\s+experience|"
    rf"kinh nghiệm(?:\s+làm việc)?|kinh nghiem(?:\s+lam viec)?|quá trình làm việc|qua trinh lam viec){_INLINE_HEADER_SEP}(?P<rest>\S.*)$",
    re.IGNORECASE,
)
_OTHER_SECTION_HEADER = re.compile(
    r"^(?:skills?|technical\s+skills?|kỹ năng|ky nang|languages?|ngoại ngữ|ngoai ngu|"
    r"summary|tóm tắt|tom tat|projects?|dự án|du an|certifications?|chứng chỉ|chung chi|"
    r"awards?|giải thưởng|giai thuong|references?)\b[:\s|–—-]*$",
    re.IGNORECASE,
)
_INLINE_OTHER_HEADER = re.compile(
    rf"^(?:skills?|technical\s+skills?|kỹ năng|ky nang|languages?|ngoại ngữ|ngoai ngu|"
    rf"summary|tóm tắt|tom tat|projects?|dự án|du an|certifications?|chứng chỉ|chung chi|"
    rf"awards?|giải thưởng|giai thuong|references?){_INLINE_HEADER_SEP}\S",
    re.IGNORECASE,
)
_STRONG_EDUCATION_LINE_HINT = re.compile(
    r"\b(?:university|đại học|dai hoc|college|học viện|hoc vien|bachelor|b\.?sc|master|m\.?sc|ph\.?d|"
    r"cử nhân|cu nhan|kỹ sư công nghệ|tốt nghiệp|tot nghiep|graduated|gpa|coursework|"
    r"computer science|khoa học máy tính|khoa hoc may tinh|chuyên ngành|chuyen nganh|"
    r"degree|major|diploma)\b",
    re.IGNORECASE,
)
_WEAK_EDUCATION_LINE_HINT = re.compile(
    r"\b(?:student|sinh viên|sinh vien)\b",
    re.IGNORECASE,
)
_WORK_ROLE_LINE_HINT = re.compile(
    r"\b(?:developer|engineer|assistant|intern|consultant|analyst|architect|lead|manager|"
    r"specialist|researcher|lecturer|instructor|tutor|kỹ sư phần mềm|lập trình viên|thực tập sinh|trợ giảng)\b",
    re.IGNORECASE,
)
_PRESENT_TOKEN = re.compile(r"^(?:present|current|now|hiện tại|hien tai|nay)$", re.IGNORECASE)


def _is_month_precise_date(token: str) -> bool:
    t = (token or "").strip().lower()
    if not t or _PRESENT_TOKEN.fullmatch(t):
        return False
    return not bool(re.fullmatch(r"\d{4}", t))


def _parse_single_date(token: str, *, is_end: bool, reference_date: date) -> Optional[Tuple[int, bool]]:
    """Return (month_index, has_month_precision). month_index is year * 12 + (month - 1)."""
    t = (token or "").strip().lower()
    if not t:
        return None
    if _PRESENT_TOKEN.fullmatch(t):
        return reference_date.year * 12 + (reference_date.month - 1), True

    # Vietnamese: Tháng 01/2021 or T1/2021
    m = re.fullmatch(r"(?:tháng|thang|t)\s*(\d{1,2})/(\d{4})", t)
    if m:
        month, year = int(m.group(1)), int(m.group(2))
        if 1 <= month <= 12 and 1950 <= year <= 2100:
            return year * 12 + (month - 1), True
        return None

    # MM/YYYY
    m = re.fullmatch(r"(\d{1,2})/(\d{4})", t)
    if m:
        month, year = int(m.group(1)), int(m.group(2))
        if 1 <= month <= 12 and 1950 <= year <= 2100:
            return year * 12 + (month - 1), True
        return None

    # YYYY-MM or YYYY/MM
    m = re.fullmatch(r"(\d{4})[-/](\d{1,2})", t)
    if m:
        year, month = int(m.group(1)), int(m.group(2))
        if 1 <= month <= 12 and 1950 <= year <= 2100:
            return year * 12 + (month - 1), True
        return None

    # Month name YYYY
    m = re.fullmatch(r"([a-z]+)\s+(\d{4})", t)
    if m and m.group(1) in _MONTH_NAME_MAP:
        month, year = _MONTH_NAME_MAP[m.group(1)], int(m.group(2))
        if 1950 <= year <= 2100:
            return year * 12 + (month - 1), True
        return None

    # Year-only YYYY: [y1*12, y2*12 - 1] so 2020-2022 = 24 months
    m = re.fullmatch(r"(\d{4})", t)
    if m:
        year = int(m.group(1))
        if 1950 <= year <= 2100:
            return (year * 12 - 1 if is_end else year * 12), False
    return None


def parse_work_interval(
    start_date: Optional[str],
    end_date: Optional[str],
    reference_date: Optional[date] = None,
) -> Optional[Tuple[int, int]]:
    """Parse start/end date strings into inclusive month indices (start_idx, end_idx)."""
    if not start_date or not end_date:
        return None
    ref = reference_date or date.today()
    start_parsed = _parse_single_date(start_date, is_end=False, reference_date=ref)
    end_parsed = _parse_single_date(end_date, is_end=True, reference_date=ref)
    if not start_parsed or not end_parsed:
        return None
    start_idx, _ = start_parsed
    end_idx, _ = end_parsed
    if end_idx < start_idx:
        return None
    ref_idx = ref.year * 12 + (ref.month - 1)
    # Exclude intervals that have not started yet as of reference_date.
    if start_idx > ref_idx:
        return None
    # Cap ongoing/future-ending intervals at the reference month before merging.
    if end_idx > ref_idx:
        end_idx = ref_idx
    months = end_idx - start_idx + 1
    if months <= 0 or months > 480:
        return None
    return start_idx, end_idx


def merge_experience_intervals(intervals: List[Tuple[int, int]]) -> int:
    """Merge inclusive month intervals and return total non-overlapping months."""
    valid = sorted((s, e) for s, e in intervals if s <= e)
    if not valid:
        return 0
    cur_start, cur_end = valid[0]
    total_months = 0
    for start, end in valid[1:]:
        if start <= cur_end + 1:
            if end > cur_end:
                cur_end = end
        else:
            total_months += cur_end - cur_start + 1
            cur_start, cur_end = start, end
    total_months += cur_end - cur_start + 1
    return total_months


def compute_non_overlapping_work_years(
    work_items: List[WorkExperienceItem],
    *,
    reference_date: Optional[date] = None,
    require_structured: bool = True,
) -> Optional[int]:
    """Compute rounded non-overlapping years from structured work history items."""
    if not work_items:
        return None
    ref = reference_date or date.today()
    intervals: List[Tuple[int, int]] = []
    has_month_precision = False
    for item in work_items:
        interval = parse_work_interval(item.start_date, item.end_date, reference_date=ref)
        if interval is None:
            continue
        intervals.append(interval)
        if _is_month_precise_date(item.start_date or "") or _is_month_precise_date(item.end_date or ""):
            has_month_precision = True
    if not intervals:
        return None
    if require_structured and not has_month_precision and len(intervals) < 2:
        return None
    merged_months = merge_experience_intervals(intervals)
    if merged_months <= 0:
        return None
    return int(merged_months / 12.0 + 0.5)


def extract_work_history(
    text: str,
    reference_date: Optional[date] = None,
) -> List[WorkExperienceItem]:
    """Extract structured work experience entries excluding education sections."""
    if not text:
        return []

    ref = reference_date or date.today()
    experiences: List[WorkExperienceItem] = []
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    section = "unknown"
    current_entry_lines: List[str] = []
    current_item: Optional[WorkExperienceItem] = None

    def _finalize_current() -> None:
        nonlocal current_item, current_entry_lines
        if current_item is not None:
            combined = "\n".join(current_entry_lines)
            current_item.skills = extract_skills_from_text(combined)
            if len(current_entry_lines) > 1:
                current_item.description = "\n".join(current_entry_lines[1:])
            experiences.append(current_item)
            current_item = None
            current_entry_lines = []

    for i, line in enumerate(lines):
        if _EDUCATION_SECTION_HEADER.match(line) or _INLINE_EDUCATION_HEADER.match(line):
            _finalize_current()
            section = "education"
            continue
        if _WORK_SECTION_HEADER.match(line):
            _finalize_current()
            section = "work"
            continue
        inline_work = _INLINE_WORK_HEADER.match(line)
        if inline_work:
            _finalize_current()
            section = "work"
            line = inline_work.group("rest").strip()
        elif _OTHER_SECTION_HEADER.match(line) or _INLINE_OTHER_HEADER.match(line):
            _finalize_current()
            section = "other"
            continue

        if section in {"education", "other"}:
            continue

        match = _WORK_DATE_RANGE_PAT.search(line)
        if match:
            # Always close any prior work entry before handling a new date-ranged entry,
            # even if the new entry is excluded or has an invalid/future date interval.
            _finalize_current()
            if _STRONG_EDUCATION_LINE_HINT.search(line) and not (
                section == "work" and _WORK_ROLE_LINE_HINT.search(line)
            ):
                continue
            if section != "work" and _WEAK_EDUCATION_LINE_HINT.search(line):
                continue
            start_date = match.group("start").strip()
            end_date = match.group("end").strip()
            interval = parse_work_interval(start_date, end_date, reference_date=ref)
            if interval is None:
                continue

            prefix = line[:match.start()].strip(" |(,-–—")
            candidate_title = None
            if prefix and len(prefix) > 3:
                candidate_title = prefix
            elif i > 0 and len(lines[i - 1]) < 80 and not _WORK_SECTION_HEADER.match(lines[i - 1]):
                candidate_title = lines[i - 1]

            months = interval[1] - interval[0] + 1
            current_item = WorkExperienceItem(
                job_title=candidate_title,
                company=None,
                duration_years=round(months / 12.0, 2),
                start_date=start_date,
                end_date=end_date,
                skills=[],
            )
            current_entry_lines = [line]
        elif current_item is not None and section in {"work", "unknown"}:
            # Stop collecting continuation lines when hitting a new labeled heading
            if re.match(r"^[A-ZÀ-Ỹ][^\n:]{1,40}:\s*$", line):
                _finalize_current()
            else:
                current_entry_lines.append(line)

    _finalize_current()
    return experiences


# =============================================================================
# Education Extraction & Normalization
# =============================================================================

DEGREE_TERMS: Dict[str, str] = {
    "tiến sĩ": "Ph.D.",
    "ph.d": "Ph.D.",
    "phd": "Ph.D.",
    "doctorate": "Ph.D.",
    "thạc sĩ": "Master",
    "thac si": "Master",
    "master": "Master",
    "m.s.": "Master",
    "m.sc.": "Master",
    "mba": "Master",
    "cử nhân": "Bachelor",
    "cu nhan": "Bachelor",
    "kỹ sư": "Bachelor",
    "ky su": "Bachelor",
    "bachelor": "Bachelor",
    "b.s.": "Bachelor",
    "b.sc.": "Bachelor",
    "b.a.": "Bachelor",
    "đại học": "Bachelor",
    "dai hoc": "Bachelor",
    "cao đẳng": "Associate",
    "cao dang": "Associate",
    "associate": "Associate",
    "diploma": "Diploma",
}


def extract_education(text: str) -> Tuple[Optional[str], List[EducationItem]]:
    """
    Extract education summary string and structured education entries.
    Returns (None, []) if no education information is present.
    """
    if not text:
        return None, []

    items: List[EducationItem] = []
    summary: Optional[str] = None

    lines = [line.strip() for line in text.splitlines() if line.strip()]
    edu_pat = re.compile(
        r"(?:đại học|dai hoc|university|cử nhân|cu nhan|kỹ sư|ky su|thạc sĩ|thac si|tiến sĩ|tien si|bachelor|master|b\.s\.|m\.s\.|ph\.d\.|college|institute|học viện)[^\n.]*",
        re.IGNORECASE
    )

    for line in lines:
        match = edu_pat.search(line)
        if match:
            found_str = match.group(0).strip()
            if not summary:
                summary = found_str

            lower_line = line.lower()
            detected_degree = None
            for term, deg_label in DEGREE_TERMS.items():
                if term in lower_line:
                    detected_degree = deg_label
                    break

            year_match = re.search(r"\b(19\d{2}|20\d{2})\b", line)
            grad_year = int(year_match.group(1)) if year_match else None

            items.append(
                EducationItem(
                    degree=detected_degree,
                    institution=found_str,
                    graduation_year=grad_year
                )
            )

    return summary, items


# =============================================================================
# Contact Info (Name, Email, Phone) Extraction
# =============================================================================

def extract_contact_info(text: str) -> Tuple[Optional[str], Optional[str], Optional[str]]:
    """
    Extract full name, email, and phone without inventing defaults.
    Returns (full_name, email, phone).
    """
    if not text:
        return None, None, None

    # Email
    email_match = re.search(r"[a-zA-Z0-9_.+-]+@[a-zA-Z0-9-]+\.[a-zA-Z0-9-.]+", text)
    email = email_match.group(0) if email_match else None

    # Phone (Vietnamese & international format)
    phone_match = re.search(r"(?:\+?84|0)(?:\d{9,10})\b", text)
    phone = phone_match.group(0) if phone_match else None

    # Name extraction heuristic: first non-empty line without email, phone, or URL
    full_name: Optional[str] = None
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    for line in lines[:5]:
        if "@" in line or "http" in line or any(c.isdigit() for c in line if c not in "+-"):
            continue
        if 2 <= len(line) <= 50 and not any(kw in line.lower() for kw in ["curriculum", "resume", "cv", "hồ sơ", "ho so"]):
            full_name = line
            break

    return full_name, email, phone


# =============================================================================
# Unified CV & JD Normalizers
# =============================================================================

def normalize_cv(raw_text: str, reference_date: Optional[date] = None) -> ParsedCVData:
    """
    Full CV normalization pipeline.
    Transforms raw document text into standardized ParsedCVData.
    Does NOT invent fake candidate values.
    """
    if not raw_text or not raw_text.strip():
        return ParsedCVData()

    ref = reference_date or date.today()
    full_name, email, phone = extract_contact_info(raw_text)
    skills = extract_skills_from_text(raw_text)
    languages = extract_languages_from_text(raw_text)
    exp_years = extract_experience_years(raw_text)
    work_exp = extract_work_history(raw_text, reference_date=ref)
    if exp_years is None:
        exp_years = compute_non_overlapping_work_years(work_exp, reference_date=ref)
    edu_summary, edu_details = extract_education(raw_text)

    job_titles: List[str] = []
    for line in raw_text.splitlines():
        canonical_title, _ = normalize_job_title(line)
        if canonical_title and canonical_title in CANONICAL_TITLE_MAP.values():
            if canonical_title not in job_titles:
                job_titles.append(canonical_title)

    return ParsedCVData(
        full_name=full_name,
        email=email,
        phone=phone,
        job_titles=job_titles,
        skills=skills,
        languages=languages,
        experience_years=exp_years,
        work_experience=work_exp,
        education=edu_summary,
        education_details=edu_details,
    )


def normalize_jd(
    job_title: str,
    job_description: Optional[str] = "",
    job_requirements: Optional[str] = "",
) -> ParsedJDData:
    """
    Full JD normalization pipeline.
    Accepts raw JD fields, parses and normalizes requirements without inventing data.
    """
    title = (job_title or "").strip()
    canonical_title, seniority = normalize_job_title(title)

    desc = job_description or ""
    reqs = job_requirements or ""
    combined_body = f"{title}\n{desc}\n{reqs}"

    # Extract required skills primarily from requirements/description
    req_section = reqs or desc
    required_skills = extract_skills_from_text(req_section)
    if not required_skills:
        required_skills = extract_skills_from_text(combined_body)

    # Look for preferred / nice-to-have section without swallowing subsequent major sections
    preferred_skills: List[str] = []
    preferred_match = re.search(
        r"(?:preferred|nice to have|ưu tiên|uu tien|plus)[:\s]+([^\n]+(?:\n(?!\s*(?:required|requirements?|yêu cầu|yeu cau|bắt buộc|bat buoc|responsibilities|mô tả|mo ta|benefits|quyền lợi|quyen loi)\b)[^\n]+){0,4})",
        combined_body,
        re.IGNORECASE,
    )
    if preferred_match:
        preferred_skills = extract_skills_from_text(preferred_match.group(1))
        # Ensure preferred skills are not treated as missing mandatory requirements
        required_skills = [s for s in required_skills if s not in preferred_skills]

    exp_years = next(
        (years for years in map(extract_experience_years, (reqs, desc, title)) if years is not None),
        None,
    )
    edu_summary, _ = extract_education(reqs or desc)
    languages = extract_languages_from_text(reqs or desc)

    return ParsedJDData(
        job_title=title,
        canonical_title=canonical_title,
        seniority=seniority,
        required_skills=required_skills,
        preferred_skills=preferred_skills,
        required_experience_years=exp_years,
        required_education=edu_summary,
        required_languages=languages,
        raw_requirements=reqs,
    )
