import { apiJobService } from "./apiJobService";
import { apiApplicationService } from "./apiApplicationService";
import { apiInterviewService } from "./apiInterviewService";
import { apiAdminService } from "./apiAdminService";
import {
  toEmployerStatisticsViewModel,
  toAdminStatisticsViewModel
} from "../../mappers/statisticsMapper";

/**
 * apiStatisticsService (Strict API mode — không fallback sang mock khi lỗi/mất mạng)
 * Tổng hợp & chuyển đổi số liệu cho Employer và Admin từ API thật.
 */
export const apiStatisticsService = {
  async getEmployerStatistics(companyId = "") {
    const [jobs, apps, interviews] = await Promise.all([
      apiJobService.getEmployerJobs(companyId),
      apiApplicationService.getApplications(companyId),
      apiInterviewService.getInterviews(companyId)
    ]);
    return toEmployerStatisticsViewModel(jobs, apps, interviews);
  },

  async getAdminStatistics() {
    const [jobStats, usersPage, reviews, reports] = await Promise.all([
      apiAdminService.getJobStats(),
      apiAdminService.getUsersPage({ page: 0, size: 1 }),
      apiAdminService.getReviews().catch(() => []),
      apiAdminService.getReports().catch(() => [])
    ]);

    return toAdminStatisticsViewModel({
      totalUsers: usersPage.totalElements,
      users: usersPage.items,
      activeJobsCount: Number(jobStats?.activeJobs ?? 0),
      pendingJobsCount: Number(jobStats?.pendingJobs ?? 0),
      jobStats,
      reviews,
      reports
    });
  }
};
