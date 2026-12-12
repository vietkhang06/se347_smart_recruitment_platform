"""Conservative evidence gate for the experience component of rule scoring."""

import re
from collections.abc import Collection

from app.services.normalizer import (
    extract_experience_years,
    extract_skills_from_text,
    split_skill_clauses,
)


# A scope following a duration may refer to a domain outside the skill taxonomy.
# Do not treat e.g. '8 years of experience in retail' as unscoped total tenure.
_SCOPED_DURATION = re.compile(
    r"\b(?:experiences?|exp|work(?:ing)?|kinh nghiệm|kinh nghiem|làm việc|lam viec)\b"
    r"[^.;:]*?\b(?:in|with|using|specializing in|về|ve|với|voi|trong)\s+\S",
    re.IGNORECASE,
)


def experience_credit(
    text: str, reported_years: int | None, matched_skills: Collection[str],
) -> tuple[int | None, str]:
    """Return credited duration and its evidence basis, not an inferred employment history."""
    if reported_years == 0:
        # A scoped negative does not rule out positive evidence elsewhere.
        default = (0, "explicit_zero")
    elif reported_years is None:
        default = (None, "unknown")
    else:
        default = (0, "unverified_scope")

    linked: list[int] = []
    unscoped: list[int] = []
    matched = set(matched_skills)
    for clause in split_skill_clauses(text):
        years = extract_experience_years(clause)
        if not years:
            continue
        skills = set(extract_skills_from_text(clause))
        if skills & matched:
            linked.append(years)
        elif not skills and not _SCOPED_DURATION.search(clause):
            unscoped.append(years)

    if linked:
        return max(linked), "skill_linked_duration"
    if len(matched) >= 2 and unscoped:
        return max(unscoped), "unscoped_duration_multiple_skills"
    return default
