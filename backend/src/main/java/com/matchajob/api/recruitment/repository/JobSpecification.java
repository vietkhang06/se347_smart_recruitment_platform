package com.matchajob.api.recruitment.repository;

import com.matchajob.api.recruitment.dto.JobSearchCriteria;
import com.matchajob.api.recruitment.model.Job;
import com.matchajob.api.recruitment.model.JobSkill;
import com.matchajob.common.time.VietnamDatePolicy;
import com.matchajob.user.model.Company;
import jakarta.persistence.criteria.*;
import org.hibernate.query.NullPrecedence;
import org.hibernate.query.criteria.HibernateCriteriaBuilder;
import org.springframework.data.jpa.domain.Specification;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;

public class JobSpecification {

    public static Specification<Job> build(JobSearchCriteria criteria) {
        return build(criteria, VietnamDatePolicy.todayVn());
    }

    public static Specification<Job> build(JobSearchCriteria criteria, LocalDate todayVn) {
        return (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();

            // 1. Luôn chỉ lấy jobs chưa bị soft-delete
            predicates.add(cb.isNull(root.get("deletedAt")));

            // 2. Lọc theo status và loại bỏ tin hết hạn khi lọc tin active
            if (criteria.getStatus() != null && !criteria.getStatus().isBlank()) {
                String targetStatus = criteria.getStatus().toLowerCase().trim();
                predicates.add(cb.equal(cb.lower(root.get("status")), targetStatus));
                if ("active".equals(targetStatus)) {
                    // Tin đang tuyển (active) phải còn hạn nộp hồ sơ theo ngày Việt Nam
                    LocalDate effectiveToday = todayVn != null ? todayVn : VietnamDatePolicy.todayVn();
                    predicates.add(cb.or(
                            cb.isNull(root.get("deadline")),
                            cb.greaterThanOrEqualTo(root.get("deadline"), effectiveToday)
                    ));
                }
            }

            // 3. Keyword search (title hoặc location)
            if (criteria.getKeyword() != null && !criteria.getKeyword().isBlank()) {
                String pattern = "%" + criteria.getKeyword().toLowerCase().trim() + "%";
                Predicate titleMatch = cb.like(cb.lower(root.get("title")), pattern);
                Predicate locMatch = cb.like(cb.lower(root.get("location")), pattern);
                Subquery<Integer> companyMatch = query.subquery(Integer.class);
                Root<Company> company = companyMatch.from(Company.class);
                companyMatch.select(cb.literal(1))
                        .where(cb.equal(company.get("id"), root.get("companyId")),
                                cb.isNull(company.get("deletedAt")),
                                cb.like(cb.lower(company.get("name")), pattern));
                predicates.add(cb.or(titleMatch, locMatch, cb.exists(companyMatch)));
            }

            // 4. Category
            if (criteria.getCategoryId() != null) {
                predicates.add(cb.equal(root.get("category").get("id"), criteria.getCategoryId()));
            }

            // 5. Level
            if (criteria.getLevel() != null && !criteria.getLevel().isBlank()) {
                predicates.add(cb.equal(cb.lower(root.get("level")), criteria.getLevel().toLowerCase()));
            }

            // 6. Work type
            if (criteria.getWorkType() != null && !criteria.getWorkType().isBlank()) {
                predicates.add(cb.equal(cb.lower(root.get("workType")), criteria.getWorkType().toLowerCase()));
            }

            // 7. Location cụ thể
            if (criteria.getLocation() != null && !criteria.getLocation().isBlank()) {
                predicates.add(cb.like(cb.lower(root.get("location")), "%" + criteria.getLocation().toLowerCase().trim() + "%"));
            }

            // 8. Salary filter
            if (criteria.getSalaryMin() != null) {
                Predicate minMatch = cb.greaterThanOrEqualTo(root.get("salaryMax"), criteria.getSalaryMin());
                Predicate singleMatch = cb.greaterThanOrEqualTo(root.get("salaryMin"), criteria.getSalaryMin());
                predicates.add(cb.or(minMatch, singleMatch));
            }
            if (criteria.getSalaryMax() != null) {
                Predicate maxMatch = cb.lessThanOrEqualTo(root.get("salaryMin"), criteria.getSalaryMax());
                predicates.add(maxMatch);
            }

            // 9. Skill filter (Job có chứa ít nhất 1 trong các skillIds truyền vào; dùng EXISTS để tránh DISTINCT nhân dòng)
            if (criteria.getSkillIds() != null && !criteria.getSkillIds().isEmpty()) {
                Subquery<Integer> skillExists = query.subquery(Integer.class);
                Root<JobSkill> jobSkillRoot = skillExists.from(JobSkill.class);
                skillExists.select(cb.literal(1))
                        .where(
                                cb.equal(jobSkillRoot.get("job"), root),
                                jobSkillRoot.get("skill").get("id").in(criteria.getSkillIds())
                        );
                predicates.add(cb.exists(skillExists));
            }

            // 10. Explicit NULLS LAST ordering for salary_desc (Spring Data JPA QueryUtils drops Sort.Order.nullsLast())
            String normalizedSort = criteria.getSortBy() == null ? "" : criteria.getSortBy().trim().toLowerCase();
            if ("salary_desc".equals(normalizedSort)
                    && query.getResultType() != Long.class
                    && query.getResultType() != long.class) {
                if (cb instanceof HibernateCriteriaBuilder hcb) {
                    query.orderBy(
                            hcb.desc(root.get("salaryMax")).nullPrecedence(NullPrecedence.LAST),
                            hcb.desc(root.get("id"))
                    );
                } else {
                    query.orderBy(
                            cb.asc(cb.selectCase().when(cb.isNull(root.get("salaryMax")), 1).otherwise(0)),
                            cb.desc(root.get("salaryMax")),
                            cb.desc(root.get("id"))
                    );
                }
            }

            return cb.and(predicates.toArray(Predicate[]::new));
        };
    }
}
