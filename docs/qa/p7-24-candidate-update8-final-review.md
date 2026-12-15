# P7-24 - Candidate Update 8 - Final frontend regression QA

- Thoi diem: 2026-12-15 13:54:04 +07:00 (local timezone).
- Pham vi: P7-14, P7-19, P7-22, P7-24; chi cap nhat regression tests va bao cao QA.
- Base commit: e8ede3fecbbe630e359bfeb2b9705fa2d6c58ae1.
- Vitest: 335 tests PASS, 45 test files PASS.
- Lint: 76 warnings, 0 errors.
- Production build: PASS.
- Automated tests are not real-browser E2E and do not prove live Google/SMTP/media integrations.

## Bo sung kiem thu P7-22

- Hai saved-job PUT chay song song: PUT job-2 thanh cong, PUT job-1 that bai; job-2 phai duoc giu, job-1 rollback va backend IDs duoc reconcile.
- Backend PUT tra saved=false cho yeu cau save: khong duoc thong bao thanh cong; rollback UI.

## P7-14, P7-19 va P7-24: cho nghiem thu truc tiep

- Live email OTP, resend, Google OIDC: phu thuoc Backend PR #70 va cau hinh SMTP/OAuth.
- Avatar: can kiem tra upload/bind/GET me/refresh voi Backend media that.
- Saved Jobs: can kiem tra lai tu Backend/DB sach (fix SQL SavedJobService con la thay doi local chua commit).
- E2E mobile/desktop: can thu cong luong dang ky -> viec lam -> ung tuyen -> matching, bao gom error states va keyboard navigation.
- Khong thay doi Backend, Recruiter, Admin hay AI Worker trong ban QA nay.

## Evidence

- Log TEST/LINT/BUILD luu tai: C:\Users\ADMINI~1\AppData\Local\Temp\SE347_P73_QA_20261215_135337.
- Khong nhan da PASS E2E khi chua chay trong trinh duyet.