# MatchaJob - Nền Tảng Tuyển Dụng Thông Minh (SE347)

> Hướng dẫn triển khai, seed/reset và backup/restore đã kiểm chứng: [Deployment Runbook](docs/DEPLOYMENT_RUNBOOK.md). Kết quả quality gate: [Final Acceptance Report](docs/FINAL_ACCEPTANCE_REPORT.md).

> P6-01 (01/12/2026): [Prompt thực thi](docs/P6_01_EXECUTION_PROMPT.txt) · [Kết quả kiểm chứng](docs/P6_01_VERIFICATION.md). Source hiện tại ở `frontend/`, `backend/`, `ai-worker/`; các tên `Frontend_React/`/`Frontend/` trong phần lịch sử bên dưới không dùng cho deployment hiện tại. Làm theo Runbook, không theo hướng dẫn thư mục cũ.

## Demo Compose (4 service)

Yêu cầu: Docker Desktop (Linux engine), Docker Compose v2, cổng host 5173 và 8081 còn trống. Các service gồm frontend, backend, ai-worker và PostgreSQL/pgvector. DB và AI chỉ nằm trong mạng Compose. Dữ liệu DB và CV nằm ở hai named volume riêng theo project name.

Trong PowerShell tại thư mục repository:

```powershell
Copy-Item .env.example .env
# Đổi POSTGRES_PASSWORD và JWT_SECRET trong .env trước khi dùng ngoài máy demo riêng.
docker compose --env-file .env up -d --build --wait --wait-timeout 300
.\scripts\smoke-demo.ps1
docker compose --env-file .env ps
docker compose --env-file .env logs --tail=100 backend ai-worker
docker compose --env-file .env down
```

`down` giữ nguyên volume; không dùng `down -v`. Nếu cổng đã dùng, sửa `FRONTEND_HOST_PORT`, `BACKEND_HOST_PORT` và URL `VITE_API_BASE_URL` trong `.env` cùng nhau. Mở frontend ở `http://localhost:<FRONTEND_HOST_PORT>`; backend readiness ở `http://localhost:<BACKEND_HOST_PORT>/api/actuator/health/readiness`. Nếu health lỗi, xem `docker compose ps` và logs; DB readiness phản ánh DB/pgvector, backend readiness kiểm tra cả AI. Khi thay mật khẩu DB cho volume đã có, biến môi trường mới không đổi mật khẩu trong DB cũ: dùng đúng mật khẩu ban đầu hoặc tạo project demo mới, không xóa volume cũ.

CV riêng tư chỉ nhận PDF/DOCX tối đa 10 MB mặc định. Server kiểm tra tên, nội dung và quyền sở hữu; download/preview qua API có xác thực, `nosniff` và `no-store`. AI worker không publish ra host. Không bật provider trả phí trong demo mặc định.

Kiểm tra tương đương CI tại local: `cd frontend; npm ci; npm run lint; npm test; npm run build`; `cd backend; mvn verify` (cần PostgreSQL/pgvector test riêng ở `localhost:5433`, database `matchajob_test`, user/password `matchajob_user`/`matchajob_password`; có thể đổi bằng `SPRING_TEST_DATASOURCE_URL`, `SPRING_TEST_DATASOURCE_USERNAME`, `SPRING_TEST_DATASOURCE_PASSWORD`); `cd ai-worker; python -m pip install -r requirements.txt; python -m pytest -q tests`; tại root chạy `docker compose --env-file .env.example config -q`. Compose config chỉ kiểm tra cú pháp, còn `up --wait` và smoke test mới xác nhận container chạy.

Để kiểm thử cô lập khi máy đã có MatchaJob khác, tạo một env riêng từ `.env.example`, đặt `COMPOSE_PROJECT_NAME` riêng và chọn cổng host khác. Truyền `-ProjectName` tương ứng cho smoke script.

Dự án nền tảng kết nối ứng viên và nhà tuyển dụng thông minh **MatchaJob** (SE347), được xây dựng bằng **React.js 19 + Bootstrap 5 + Chart.js + AOS** với cấu trúc module hóa sạch sẽ, khả năng mở rộng cao và trải nghiệm người dùng hiện đại.

---

## 📌 THÔNG BÁO CHUYỂN ĐỔI CÔNG NGHỆ (MIGRATION UPDATE)

Dự án hiện đã hoàn tất khởi tạo và chuyển đổi nền tảng sang stack công nghệ hiện đại tại thư mục **[`Frontend_React/`](./Frontend_React)**:
* **React.js 19 + Vite**: SPA hoàn chỉnh, chuyển trang tức thời không reload.
* **Bootstrap 5 & Icons**: Thiết kế giao diện responsive toàn diện trên Mobile / Tablet / Desktop.
* **Chart.js (`react-chartjs-2`)**: Trực quan hóa dữ liệu thống kê, hiệu suất tuyển dụng 7 ngày, phễu ứng viên và biểu đồ tăng trưởng Admin.
* **AOS (Animate On Scroll)**: Hiệu ứng chuyển động trực quan khi cuộn trang.
* **React Router v6/v7**: Quản lý định tuyến 13 màn hình chức năng.
* **Module hóa 18 Sub-views & Modals**: Cổng Nhà tuyển dụng (HR) và Quản trị viên (Admin) được chia tách thành các sub-view độc lập.

> 💡 **Tài liệu chuyển đổi chi tiết cho Teammates:**
> * [Xem hướng dẫn phát triển React chi tiết tại Frontend_React/README.md](./Frontend_React/README.md)

---

## 🚀 Hướng Dẫn Khởi Chạy Dự Án

### Lựa chọn 1: Khởi chạy phiên bản React Mới (Khuyên dùng)
```bash
# 1. Chuyển vào thư mục Frontend_React
cd Frontend_React

# 2. Cài đặt các thư viện (chỉ cần chạy lần đầu)
npm install

# 3. Khởi chạy máy chủ phát triển
npm run dev

# 4. Mở trình duyệt tại: http://localhost:5173/ (hoặc port hiển thị trên terminal)
```

### Lựa chọn 2: Khởi chạy phiên bản Vanilla HTML tĩnh cũ
1. Mở thư mục `Frontend/` bằng **VS Code**.
2. Chuột phải vào `index.html` → chọn **Open with Live Server**.
3. Trình duyệt sẽ mở tại: `http://localhost:5500/`.

---

## 📁 Cấu Trúc Dự Án

```text
se347_smart_recruitment_platform/
├── .gitignore              # Cấu hình loại trừ node_modules, dist, env, tài liệu nháp
├── index.html              # Entry point điều hướng
├── README.md               # Tài liệu tổng quan dự án (Tệp này)
│
├── Frontend_React/         # 🚀 PHÂN HỆ REACT.JS + BOOTSTRAP 5 + CHART.JS + AOS
│   ├── package.json        # Dependencies: react 19, bootstrap 5, chart.js, aos, react-router-dom
│   ├── vite.config.js      # Cấu hình Vite bundler
│   ├── public/assets/      # Logo SVG và ảnh nền minh họa vai trò
│   └── src/
│       ├── main.jsx        # Điểm khởi chạy: nạp Bootstrap 5, AOS, Theme & Auth Contexts
│       ├── App.jsx         # Cấu hình Routes cho toàn bộ 13 màn hình
│       ├── components/     # Header, Footer, JobCard, 4 Biểu đồ Chart.js (HR & Admin)
│       ├── context/        # ThemeContext (Dark/Light), AuthContext, FavoritesContext, ToastContext
│       ├── hooks/          # useAOS, useTheme...
│       ├── pages/          # Public (Home, Jobs, Detail), Auth, Candidate, Employer, Admin
│       ├── services/       # data.js, mockData.js, storage.js (ES6)
│       └── styles/         # tokens.css (Bảng màu xanh Matcha chuẩn #2d8653)
│
└── Frontend/               # 📦 PHÂN HỆ GỐC: HTML5/CSS3/Vanilla JS (MPA)
    ├── index.html          # Trang chủ
    ├── jobs.html           # Tìm kiếm việc làm
    ├── employer.html       # Cổng Nhà tuyển dụng
    ├── admin.html          # Cổng Quản trị viên
    ├── css/                # CSS gốc
    └── js/                 # JS gốc
```

---

## 🔑 Tài Khoản Demo Để Kiểm Thử Nhanh

Tại trang đăng nhập (`/auth/login`), sử dụng các nút **Dùng thử nhanh** ở cuối form:
- **Ứng viên Demo:** Truy cập cổng tìm việc, theo dõi đơn nộp, scan CV.
- **HR Demo:** Truy cập bảng điều khiển tuyển dụng, đăng tin mới, sàng lọc Kanban, xem thống kê hiệu suất.
- **Admin Demo:** Quyền điều phối toàn hệ thống, kiểm duyệt tin, xem nhật ký logs.

---

## 👥 BẢNG PHÂN CHIA NHIỆM VỤ DÀNH CHO TEAMMATES (TASK BOARD)

Bảng phân chia công việc để các thành viên trong nhóm có thể tiếp nhận và tiếp tục hoàn thiện dự án:

| STT | Phân hệ / Nhiệm vụ | Trạng thái | Teammate đảm nhiệm | Mô tả chi tiết |
| :---: | :--- | :---: | :---: | :--- |
| **1** | **Khởi tạo React + Bootstrap 5 + AOS + Chart.js** | ✅ **Hoàn thành** | Core Setup | Đã thiết lập khung Vite, Bootstrap, AOS, React Router và 4 biểu đồ Chart.js. |
| **2** | **Chuyển đổi 13 trang HTML sang React** | ✅ **Hoàn thành** | Core Setup | Đã chuyển đổi Public, Auth, Candidate, Employer và Admin Portals. |
| **3** | **Quản lý trạng thái Context API & Theme** | ✅ **Hoàn thành** | Core Setup | Theme Dark/Light, Auth phân quyền 3 vai trò, Toast, Favorites. |
| **4** | **Module hóa 18 Sub-views & Modals trong Portals** | ✅ **Hoàn thành** | Core Setup | Đã chia nhỏ toàn bộ các tab và modal trong `EmployerPortal` và `AdminPortal` thành các component độc lập (`views/`, `components/`). |
| **5** | **Bộ soạn thảo & Xem trước tin đăng (JobComposer & Preview)** | ✅ **Hoàn thành** | Core Setup | Lịch custom hạn nộp > 7 ngày, format lương, kéo giãn modal, đồng bộ UI xem trước toàn độ rộng chuẩn ứng viên, header 2 dòng gọn gàng, click khôi phục bản nháp với popup xác nhận, cảnh báo rời đi an toàn khi chưa hoàn thành tin đăng. |
| **6** | **Thẻ liên hệ HR phụ trách & Đồng bộ Hồ sơ (HRContactCard)** | ✅ **Hoàn thành** | Core Setup | Component dùng chung cố định ở cuối tin đăng (cả cổng Employer và Candidate Job Detail), tự động đồng bộ theo thời gian thực từ Hồ sơ chuyên viên HR (`ProfileView`). |
| **7** | **Kết nối Backend REST API** | ⏳ **Chờ tiếp nhận** | Teammate A | Thay thế mock data trong `src/services/` bằng các hàm gọi API thật qua `axios`/`fetch` tới `http://localhost:3000/api`. |
| **8** | **Tương tác Kéo-Thả (Drag & Drop) Kanban** | ⏳ **Chờ tiếp nhận** | Teammate B | Thêm tính năng kéo thả thẻ ứng viên giữa 5 cột giai đoạn tuyển dụng bằng `@hello-pangea/dnd` trong `PipelineView.jsx`. |
| **9** | **Bộ tải lên tệp CV thực tế (File Upload)** | ⏳ **Chờ tiếp nhận** | Teammate C | Bổ sung khung chọn tệp PDF và kiểm tra định dạng/dung lượng file CV ở trang Profile và Modal Ứng tuyển. |
| **10** | **Viết Unit Test & Kiểm thử Tự động** | ⏳ **Chờ tiếp nhận** | Teammate D | Cài đặt Vitest/React Testing Library để viết test cho Auth và Forms. |

---

## 🌟 TÍNH NĂNG MỚI NỔI BẬT: QUẢN LÝ TIN ĐĂNG & ĐỒNG BỘ HR

1. **Thẻ liên hệ HR phụ trách (`HRContactCard`)**:
   - Tái sử dụng đồng bộ giữa trang xem chi tiết việc làm công khai của Ứng viên (`JobDetailPage`) và màn hình xem trước của Nhà tuyển dụng (`JobPreviewModal` / Tab Xem trước).
   - Tự động lấy và cập nhật thông tin mới nhất từ Hồ sơ chuyên viên tuyển dụng (`ProfileView`: họ tên, chức danh, phòng ban, email, số điện thoại, giờ hỗ trợ, địa chỉ làm việc).
2. **Quản lý Bản nháp & Khôi phục nhanh (`JobComposerModal`)**:
   - Header 2 dòng tinh tế: Dòng 1 chỉ chứa huy hiệu và tiêu đề tin đăng; Dòng 2 chứa trạng thái bản nháp kèm các nút thao tác.
   - Hỗ trợ nhấp vào nhãn **"Bản nháp đã lưu"** để mở hộp thoại xác nhận khôi phục lại dữ liệu bản nháp gần nhất.
   - Nút **"Lưu nháp"** cho phép chủ động lưu nhanh dữ liệu biểu mẫu tại bất kỳ thời điểm nào.
   - Nút **"Xóa nháp"** hỗ trợ đặt lại toàn bộ biểu mẫu về trạng thái mẫu ban đầu.
3. **Cảnh báo rời đi an toàn (Safe Exit)**:
   - Khi bấm chuyển sang chỉnh sửa thông tin HR hoặc thoát modal (nút `X`, nút `Hủy bỏ`, phím ESC) mà chưa hoàn tất đăng tin, hệ thống tự động hiển thị hộp thoại xác nhận:
     *"Tin đăng của bạn chưa được hoàn thành, bạn có muốn rời đi không?"*
     - **"Có, để sau làm tiếp"**: Tự động lưu bản nháp form (ngoại trừ thông tin HR) và chuyển hướng an toàn.
     - **"Không, ở lại làm tiếp"**: Đóng cảnh báo và tiếp tục làm việc trên form.

---

## 💻 Công Nghệ Sử Dụng Toàn Dự Án
- **Framework & Libraries:** React.js 19, Vite, Bootstrap 5, Bootstrap Icons.
- **Biểu đồ & Phân tích:** Chart.js, `react-chartjs-2`.
- **Hiệu ứng chuyển động:** AOS (Animate On Scroll).
- **Điều hướng:** React Router DOM v7.
- **Lưu trữ phiên & Dữ liệu:** `localStorage` đồng bộ hai chiều có cơ chế fallback.

