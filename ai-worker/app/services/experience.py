"""Conservative evidence gate for the experience component of rule scoring."""

import re
from collections.abc import Collection
from datetime import date

from app.services.normalizer import (
    compute_non_overlapping_work_years,
    extract_experience_years,
    extract_negated_skills_from_text,
    extract_skills_from_text,
    split_skill_clauses,
    split_skill_sentences,
)


# A scope following a duration may refer to a domain outside the skill taxonomy.
# Do not treat e.g. '8 years of experience in retail' as unscoped total tenure.
_SCOPED_DURATION = re.compile(
    r"\b(?:experiences?|exp|work(?:ing)?|kinh nghiệm|kinh nghiem|làm việc|lam viec)\b"
    r"[^.;:]*?\b(?:in|with|using|specializing in|về|ve|với|voi|trong)\s+\S",
    re.IGNORECASE,
)


def experience_credit(
    text: str,
    reported_years: int | None,
    matched_skills: Collection[str],
    work_experience: Collection | None = None,
    reference_date: date | None = None,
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
    for sentence in split_skill_sentences(text):
        preceding_skills: set[str] = set()
        for clause in split_skill_clauses(sentence):
            skills = set(extract_skills_from_text(clause))
            years = extract_experience_years(clause)
            negated = extract_negated_skills_from_text(clause)
            if negated:
                preceding_skills -= negated
            if years:
                if skills:
                    if skills & matched:
                        linked.append(years)
                    preceding_skills |= skills
                elif not _SCOPED_DURATION.search(clause):
                    if preceding_skills:
                        if preceding_skills & matched:
                            linked.append(years)
                    else:
                        unscoped.append(years)
            elif skills:
                preceding_skills |= skills

    # Merge non-overlapping intervals from structured work experience entries.
    work_linked_years: int | None = None
    work_unscoped_years: int | None = None
    if work_experience and matched:
        ref = reference_date or date.today()
        relevant_items = [item for item in work_experience if set(item.skills or []) & matched]
        if relevant_items:
            work_linked_years = compute_non_overlapping_work_years(
                relevant_items, reference_date=ref, require_structured=True
            )
        elif len(matched) >= 2:
            unscoped_items = [item for item in work_experience if not item.skills]
            if unscoped_items:
                work_unscoped_years = compute_non_overlapping_work_years(
                    unscoped_items, reference_date=ref, require_structured=True
                )

    if linked and work_linked_years is not None:
        if work_linked_years >= max(linked):
            return work_linked_years, "work_history_skill_linked"
        return max(linked), "skill_linked_duration"
    if linked:
        return max(linked), "skill_linked_duration"
    if work_linked_years is not None:
        return work_linked_years, "work_history_skill_linked"
    if len(matched) >= 2 and unscoped:
        return max(unscoped), "unscoped_duration_multiple_skills"
    if len(matched) >= 2 and work_unscoped_years is not None:
        return work_unscoped_years, "unscoped_duration_multiple_skills"
    return default
