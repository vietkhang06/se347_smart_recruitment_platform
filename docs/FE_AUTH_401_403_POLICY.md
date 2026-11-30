# MatchaJob — Quy Định Chung Frontend Xử Lý Token, Role, `401` và `403`

> **Phạm vi:** Toàn bộ ứng dụng Frontend (`Candidate`, `Employer / Recruiter`, `Admin`, `Public`).
> **Chủ trì chốt quy chuẩn:** Bảo Khanh (`Zelrious` — `P6-04`).
> **Phối hợp áp dụng:** Nguyễn Thông (`PNT` — `P6-03` Candidate FE), Phúc Khang (`P6-05` Auth/RBAC BE), Việt Khang (`P6-02` Matching UI).
> **Đối chiếu Backend:** [`SECURITY_RBAC_AND_JWT_FLOW.md`](./SECURITY_RBAC_AND_JWT_FLOW.md) | [`Auth_API_Contract_v2.md`](./Auth_API_Contract_v2.md).

---

## 1. Nguyên tắc bất biến (Non-Negotiable Rules)

1. **Backend là nguồn chân lý duy nhất về bảo mật:** Frontend chỉ phản ánh trạng thái xác thực/phân quyền cho trải nghiệm người dùng; mọi kiểm tra JWT, vai trò (`RBAC`), trạng thái khóa tài khoản và quyền sở hữu (`ownership`) đều do Backend thực thi trên từng request.
2. **Không tự suy diễn Role/Company từ JWT hay UI switcher:**
   - Access token chỉ lưu một nơi duy nhất tại `localStorage` với khóa `matchajob_access_token` (`TOKEN_KEY` trong `frontend/src/services/dataMode.js`).
   - Frontend **không** decode JWT để lấy `role` hoặc `companyId`, **không** tự tin vào tab vai trò người dùng chọn trên form đăng nhập (ở API mode), và **không** gửi header định danh giả lập (`X-User-Id`, `X-Candidate-Id`).
   - Sau đăng nhập (`POST /api/v1/auth/login`) và mỗi lần tải lại trang/đồng bộ tab, danh tính chuẩn (`id`, `role`, `companies`, `companyId`) phải lấy từ `GET /api/v1/users/me`.
3. **Tách biệt tuyệt đối chế độ API và Mock:**
   - Khi `VITE_DATA_SOURCE=api`, mọi token giả (`fixture-session:...`) hoặc session mock cũ trong `localStorage` bị vô hiệu hóa ngay lập tức.
   - Khi API trả `401`, `403`, `4xx`, `5xx` hoặc mất mạng (`status = 0`), adapter ở API mode **tuyệt đối không fallback sang mock** và **không bao giờ báo lưu thành công giả**.

---

## 2. Ma trận xử lý chuẩn theo tình huống (`401` / `403` / `Role` / `Network`)

| # | Tình huống | HTTP / Mã lỗi BE | Xóa token & phiên? | Điều hướng | Hành vi UI bắt buộc |
|---|---|---|---|---|---|
| **1** | **Đăng nhập sai email/mật khẩu** hoặc tài khoản đã xóa mềm (`POST /v1/auth/login`) | `401` (`INVALID_CREDENTIALS`) | Không có phiên cũ để xóa | Giữ nguyên `/login` | Hiện Alert lỗi trực tiếp trên form. **Không** phát sự kiện `matchajob:session-expired`. |
| **2** | **Đăng nhập bằng tài khoản bị khóa** (`POST /v1/auth/login`) | `403` (`ACCOUNT_SUSPENDED`) | Không tạo phiên | Giữ nguyên `/login` | Hiện Alert lỗi rõ ràng: tài khoản đang bị khóa bởi quản trị viên. |
| **3** | **Đăng nhập bằng tài khoản chưa xác minh** (`POST /v1/auth/login`) | `403` (`ACCOUNT_NOT_ACTIVATED`) | Không tạo phiên | Giữ nguyên `/login` | Hiện Alert lỗi rõ ràng: tài khoản chưa được kích hoạt/xác minh email. |
| **4** | **Token hết hạn / sai chữ ký / tài khoản bị admin khóa giữa phiên** (bất kỳ request có `Bearer <token>` nào trả `401`) | `401` (`UNAUTHORIZED`) | **CÓ** — xóa `TOKEN_KEY` & session ngay (chỉ khi token hiện tại trong `localStorage` khớp token của request lỗi, tránh race condition xóa nhầm phiên mới) | Route bảo vệ (`RequireRole`) chuyển sang `/login?role=<requiredRole>` kèm `state: { from, sessionExpired: true }` | Phát sự kiện `matchajob:session-expired`. Hiển thị **duy nhất 1 thông báo** (chống spam toast nếu nhiều API trả `401` song song) + banner cảnh báo trên `/login`. Lưu lại `from` để quay về sau khi đăng nhập lại đúng vai trò. |
| **5** | **Khôi phục phiên (`GET /v1/users/me`) bị từ chối** | `401` hoặc `403` | **CÓ** — xóa phiên cục bộ | Route bảo vệ chuyển về `/login` kèm thông báo hết phiên | Thông báo phiên đã hết hạn hoặc tài khoản không còn hiệu lực. |
| **6** | **Khôi phục phiên gặp lỗi mạng / timeout / lỗi máy chủ** | `0` hoặc `5xx` | **KHÔNG** — giữ nguyên token trong `localStorage` | Giữ nguyên route hiện tại | `RequireRole` hiển thị cảnh báo lỗi kết nối kèm nút **"Thử lại"** (`retry`), không tự logout oan người dùng khi rớt mạng tạm thời. |
| **7** | **Truy cập URL sai vai trò** (ví dụ: Candidate mở `/employer` hoặc `/admin`, Employer mở `/candidate/applications`) | Client guard (`RequireRole`) | **KHÔNG** — giữ nguyên phiên đang đăng nhập | Giữ nguyên URL hiện tại | Render khối `403` (`role="alert"`) ghi rõ vai trò yêu cầu và vai trò hiện tại, kèm nút quay về không gian đúng của mình (`/employer`, `/candidate/profile`, `/admin`) và Trang chủ (`/`). **Header luôn hiển thị menu theo `user.role` thật**, không đổi sang menu Employer/Admin theo URL. |
| **8** | **API trả `403` trong phiên hợp lệ** (sai role endpoint hoặc sai ownership: sửa tin công ty khác, xem đơn/CV không thuộc quyền) | `403` (`FORBIDDEN`) | **KHÔNG** — tuyệt đối giữ nguyên phiên, không phát `matchajob:session-expired` | Giữ nguyên màn hình hiện tại | Phát sự kiện `matchajob:access-denied` (chỉ phục vụ quan sát/log, không logout). Ném `HttpError(status: 403)` để màn hình hiện thông báo không đủ quyền, giữ nguyên dữ liệu cũ, không fallback mock. |
| **9** | **Route chi tiết yêu cầu đăng nhập khi chưa có phiên** (ví dụ: khách mở `/employer`, `/candidate/*`, hoặc gọi `GET /v1/jobs/{id}` khi chưa đăng nhập) | Chưa có `user` / `401` không kèm token | Không có phiên | Chuyển `/login?role=...` kèm `state.from` (hoặc hiện lời mời đăng nhập trên trang public) | Không phát `session-expired` (vì người dùng chưa từng đăng nhập). Sau khi đăng nhập hợp lệ quay lại đúng đường dẫn nếu vai trò được phép. |

---

## 3. Quy ước kỹ thuật dùng chung trong Frontend

Toàn bộ nhóm Frontend (`P6-03`, `P6-04`, `P6-02`) dùng chung các module sau — không tự cài đặt logic xử lý `401`/`403` rời rạc trong từng component:

| Module | Trách nhiệm chuẩn |
|---|---|
| `frontend/src/services/authPolicy.js` | Định nghĩa tên sự kiện (`AUTH_EVENTS`), chuẩn hóa thông điệp tiếng Việt cho mã lỗi `401`/`403`/`0` (`formatAuthHttpError`), quản lý thông báo hết phiên qua `sessionStorage` (`saveSessionNotice` / `peekSessionNotice` / `clearSessionNotice`), kiểm tra đường dẫn quay lại an toàn theo vai trò (`isReturnPathAllowedForRole`), ánh xạ trang chủ/cổng theo vai trò (`getRoleHomePath`, `getRoleWorkspacePath`, `getRoleLabel`). |
| `frontend/src/services/httpClient.js` | Tự đính `Authorization: Bearer <token>` khi `auth !== false`. Parse RFC 7807 `application/problem+json`. Với `401` kèm token hiện hành → bắn `CustomEvent("matchajob:session-expired")`. Với `403` kèm token → bắn `CustomEvent("matchajob:access-denied")`, **không logout**. Trả về `HttpError` có sẵn `status`, `code`, `data`, `retryable`, `isUnauthorized`, `isForbidden`, `isNetworkError`. |
| `frontend/src/context/AuthContext.jsx` | Khôi phục phiên bằng `authService.restore()`. Chặn trùng lặp thông báo khi nhiều API trả `401` cùng lúc (chỉ logout + bắn 1 toast + lưu `sessionNotice` duy nhất). Giữ nguyên token nếu lỗi mạng (`status === 0`) hoặc `5xx` khi restore. Xóa `sessionNotice` khi người dùng chủ động đăng xuất (`logout()`) hoặc đăng nhập lại thành công. |
| `frontend/src/components/auth/RequireRole.jsx` | Chờ `loading === false` trước khi chuyển hướng. Hiện nút **"Thử lại"** khi `restore()` gặp lỗi mạng. Chuyển `/login?role=<role>` kèm `state: { from, sessionExpired }` khi `!user`. Hiển thị màn hình `403` rõ vai trò + link về cổng đúng vai trò khi `user.role !== role`. |
| `frontend/src/pages/auth/LoginPage.jsx` | Hiển thị banner cảnh báo phiên hết hạn (`sessionNotice` / `state.sessionExpired`) khi bị đá về do `401`. Dịch rõ mã lỗi `INVALID_CREDENTIALS`, `ACCOUNT_SUSPENDED`, `ACCOUNT_NOT_ACTIVATED`. Sau login chỉ quay lại `state.from` nếu vượt qua `isReturnPathAllowedForRole(from, user.role)` (chống vòng lặp 403 khi đổi tài khoản khác vai trò). |
| `frontend/src/components/common/Header.jsx` | Hiển thị thanh điều hướng dựa hoàn toàn trên `user?.role` đã xác thực (không dựa vào `location.pathname.startsWith("/employer" \| "/admin")`), đảm bảo người dùng sai vai trò không bao giờ thấy menu nội bộ của vai trò khác. |

---

## 4. Hướng dẫn áp dụng cho các module Frontend (`P6-03` & `P6-04`)

1. **Khi gọi API đọc dữ liệu (GET):**
   - Bắt lỗi và hiện trạng thái lỗi kèm nút **"Thử lại"**.
   - Nếu `err.status === 401`: `httpClient` + `AuthContext` tự xử lý đăng xuất và chuyển `/login`, component không cần tự xóa `localStorage`.
   - Nếu `err.status === 403`: hiển thị thông báo rõ `formatAuthHttpError(err)` (ví dụ: *"Bạn không có quyền xem dữ liệu này."*), **không** xóa phiên, **không** hiển thị dữ liệu mock.
2. **Khi gọi API ghi dữ liệu (POST / PUT / PATCH / DELETE):**
   - Khóa nút bấm (`disabled={saving}`) trong lúc chờ phản hồi để chống gửi trùng.
   - Chỉ cập nhật state thành công và hiện toast thành công **sau khi** Promise từ Backend hoàn tất (`2xx`).
   - Khi thất bại (`400`, `401`, `403`, `404`, `409`, `500`, `0`), giữ nguyên trạng thái/dữ liệu cũ (hoặc dữ liệu trên form) và hiển thị lỗi rõ ràng bằng `formatAuthHttpError(err)`.
3. **Đồng bộ nhiều tab:**
   - Khi tab A đăng xuất hoặc bị `401`, sự kiện `storage` tự đồng bộ sang tab B để tránh thao tác trên phiên đã hết hiệu lực.

---

## 5. Checklist kiểm thử bắt buộc cho quy chuẩn `401` / `403`

- [ ] **TC-AUTH-01 (401 Login sai mật khẩu):** Nhập sai mật khẩu tại `/login` → nhận `401`, hiện lỗi tại form, không bắn `session-expired`, không lưu token.
- [ ] **TC-AUTH-02 (403 Tài khoản bị khóa khi Login):** Đăng nhập bằng tài khoản `suspended` → nhận `403 ACCOUNT_SUSPENDED`, hiện thông báo tài khoản bị khóa, không tạo phiên.
- [ ] **TC-AUTH-03 (401 Token hết hạn / bị sửa / bị khóa giữa phiên):** Đang ở `/employer` hoặc `/candidate/applications`, token mất hiệu lực rồi gọi API (hoặc gọi song song nhiều API) → nhận `401`, tự xóa token, hiện đúng **1** thông báo hết phiên, điều hướng về `/login?role=...` kèm banner cảnh báo và `state.from`.
- [ ] **TC-AUTH-04 (401 Recovery sau đăng nhập lại):** Đăng nhập lại đúng vai trò → quay về đúng trang trước đó (`state.from`) và xóa banner hết phiên. Nếu đăng nhập bằng tài khoản vai trò khác → bỏ qua `state.from` cũ và đi về trang chủ đúng vai trò mới.
- [ ] **TC-AUTH-05 (403 Route sai vai trò):** Candidate mở `/employer` (hoặc Employer mở `/candidate/applications`) → hiện màn hình `403`, **giữ nguyên phiên**, Header vẫn giữ đúng menu của vai trò đang đăng nhập, có nút quay về không gian đúng vai trò.
- [ ] **TC-AUTH-06 (403 API ownership/role):** Employer A gọi API sửa tin / xem đơn / tải CV thuộc Employer B → nhận `403`, **không logout**, hiện thông báo không có quyền, dữ liệu cũ không đổi.
- [ ] **TC-AUTH-07 (Mất mạng khi restore & thao tác):** Tắt backend/mạng → `restore()` không xóa token (hiện nút Thử lại); thao tác lưu báo lỗi mất kết nối và không báo thành công giả.
