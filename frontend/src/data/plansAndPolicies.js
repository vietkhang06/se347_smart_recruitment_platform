export const PLAN_CATALOG = [
  {
    code: "starter",
    id: "starter",
    name: "Starter",
    tierRank: 0,
    monthlyPriceVnd: 0,
    yearlyPriceVnd: 0,
    activeJobsQuota: 2,
    monthlyCandidatesQuota: 30,
    memberQuota: 1,
    badge: "Mặc định miễn phí",
    tagline: "Khởi đầu tuyển dụng miễn phí cho mọi doanh nghiệp mới đăng ký.",
    highlight: false,
    features: [
      "2 tin tuyển dụng đang hoạt động cùng lúc",
      "Tiếp nhận tối đa 30 hồ sơ ứng tuyển/tháng",
      "1 tài khoản quản trị HR",
      "Quản lý quy trình tuyển dụng cơ bản & đặt lịch phỏng vấn"
    ],
    detailedBenefits: [
      { label: "Tin tuyển dụng hoạt động", value: "Tối đa 2 tin" },
      { label: "Hồ sơ ứng tuyển / tháng", value: "30 hồ sơ" },
      { label: "Thành viên đội ngũ HR", value: "1 thành viên" },
      { label: "Chấm điểm & xếp hạng CV bằng AI", value: "Cơ bản" },
      { label: "Báo cáo phân tích tuyển dụng", value: "Tổng quan cơ bản" },
      { label: "Xuất hóa đơn VAT & hỗ trợ ưu tiên", value: "Hỗ trợ qua email" }
    ]
  },
  {
    code: "growth",
    id: "growth",
    name: "Growth",
    tierRank: 1,
    monthlyPriceVnd: 1490000,
    yearlyPriceVnd: 14304000,
    activeJobsQuota: 15,
    monthlyCandidatesQuota: 500,
    memberQuota: 5,
    badge: "Phổ biến nhất",
    tagline: "Tối ưu tốc độ tuyển dụng cho doanh nghiệp đang mở rộng quy mô.",
    highlight: true,
    features: [
      "15 tin tuyển dụng đang hoạt động cùng lúc",
      "500 hồ sơ ứng tuyển & sàng lọc/tháng",
      "5 thành viên HR cùng quản lý",
      "Chấm điểm & xếp hạng CV bằng AI tự động",
      "Báo cáo phễu tuyển dụng & phân tích nâng cao"
    ],
    detailedBenefits: [
      { label: "Tin tuyển dụng hoạt động", value: "Tối đa 15 tin" },
      { label: "Hồ sơ ứng tuyển / tháng", value: "500 hồ sơ" },
      { label: "Thành viên đội ngũ HR", value: "5 thành viên" },
      { label: "Chấm điểm & xếp hạng CV bằng AI", value: "Tự động theo từng vị trí" },
      { label: "Báo cáo phân tích tuyển dụng", value: "Phễu & nguồn ứng viên nâng cao" },
      { label: "Xuất hóa đơn VAT & hỗ trợ ưu tiên", value: "Hóa đơn VAT + Hỗ trợ giờ hành chính" }
    ]
  },
  {
    code: "scale",
    id: "scale",
    name: "Scale",
    tierRank: 2,
    monthlyPriceVnd: 4990000,
    yearlyPriceVnd: 47904000,
    activeJobsQuota: 999,
    monthlyCandidatesQuota: 9999,
    memberQuota: 25,
    badge: "Quy mô lớn",
    tagline: "Toàn bộ sức mạnh tuyển dụng AI không giới hạn cho doanh nghiệp lớn.",
    highlight: false,
    features: [
      "Không giới hạn tin tuyển dụng đang hoạt động",
      "Kho ứng viên & tiếp nhận hồ sơ mở rộng không giới hạn",
      "Tối đa 25 thành viên & phân quyền nâng cao",
      "Xếp hạng AI ưu tiên tốc độ cao & báo cáo chuyên sâu",
      "Hỗ trợ ưu tiên 24/7 & chuyên viên đồng hành riêng"
    ],
    detailedBenefits: [
      { label: "Tin tuyển dụng hoạt động", value: "Không giới hạn" },
      { label: "Hồ sơ ứng tuyển / tháng", value: "Không giới hạn" },
      { label: "Thành viên đội ngũ HR", value: "Tối đa 25 thành viên" },
      { label: "Chấm điểm & xếp hạng CV bằng AI", value: "Ưu tiên xử lý không giới hạn" },
      { label: "Báo cáo phân tích tuyển dụng", value: "Đầy đủ + xuất báo cáo quản trị" },
      { label: "Xuất hóa đơn VAT & hỗ trợ ưu tiên", value: "Hóa đơn VAT + Hỗ trợ 24/7 riêng" }
    ]
  }
];

export const PLAN_COMPARISON_ROWS = [
  {
    label: "Chi phí hàng tháng (đã gồm VAT)",
    starter: "0đ (Miễn phí)",
    growth: "1.490.000đ / tháng",
    scale: "4.990.000đ / tháng"
  },
  {
    label: "Chi phí theo năm (tiết kiệm 20%)",
    starter: "0đ / năm",
    growth: "14.304.000đ / năm",
    scale: "47.904.000đ / năm"
  },
  {
    label: "Tin tuyển dụng hoạt động",
    starter: "2 tin",
    growth: "15 tin",
    scale: "Không giới hạn"
  },
  {
    label: "Hồ sơ ứng tuyển mỗi tháng",
    starter: "30 hồ sơ",
    growth: "500 hồ sơ",
    scale: "Không giới hạn"
  },
  {
    label: "Thành viên quản trị HR",
    starter: "1 thành viên",
    growth: "5 thành viên",
    scale: "25 thành viên"
  },
  {
    label: "Đối sánh & xếp hạng CV bằng AI",
    starter: "Tiêu chuẩn",
    growth: "Nâng cao theo JD",
    scale: "Ưu tiên không giới hạn"
  },
  {
    label: "Báo cáo & phễu tuyển dụng",
    starter: "Tổng quan",
    growth: "Phân tích nâng cao",
    scale: "Toàn diện & xuất CSV"
  },
  {
    label: "Xuất hóa đơn điện tử VAT",
    starter: "—",
    growth: "Có",
    scale: "Có + Hợp đồng riêng"
  },
  {
    label: "Hỗ trợ khách hàng",
    starter: "Email hành chính",
    growth: "Ưu tiên giờ hành chính",
    scale: "Hỗ trợ ưu tiên 24/7"
  }
];

export const SUBSCRIPTION_POLICY_HIGHLIGHTS = [
  "Mọi tài khoản Nhà tuyển dụng mới đăng ký đều mặc định bắt đầu với gói Starter (0đ/tháng) hoàn toàn miễn phí.",
  "Bạn có thể nâng cấp lên gói cao hơn (Growth hoặc Scale) bất kỳ lúc nào; quyền lợi và hạn mức mới có hiệu lực ngay lập tức.",
  "MatchaJob không áp dụng hạ gói trực tiếp giữa chu kỳ đang sử dụng nhằm đảm bảo tính ổn định dữ liệu và hạn mức tin đăng.",
  "Khi bạn chọn Hủy gia hạn tự động, doanh nghiệp vẫn giữ trọn vẹn 100% quyền lợi gói đã thanh toán cho đến hết ngày hết hạn chu kỳ, sau đó tài khoản tự động chuyển về gói Starter miễn phí và không phát sinh chi phí mới."
];

export const WEB_POLICIES = {
  terms: {
    id: "terms",
    title: "Điều khoản dịch vụ",
    icon: "bi-file-earmark-text",
    updatedAt: "Cập nhật lần cuối: 01/11/2026",
    intro:
      "Khi đăng ký tài khoản hoặc sử dụng nền tảng tuyển dụng MatchaJob, bạn xác nhận đã đọc, hiểu và đồng ý tuân thủ các điều khoản sử dụng dưới đây.",
    sections: [
      {
        heading: "1. Quy định về tài khoản người dùng",
        items: [
          "Ứng viên và Nhà tuyển dụng chịu trách nhiệm cung cấp thông tin chính xác, trung thực khi đăng ký và cập nhật hồ sơ.",
          "Mỗi địa chỉ email chỉ gắn với một tài khoản duy nhất. Người dùng có trách nhiệm bảo mật mật khẩu và không chia sẻ phiên đăng nhập trái phép.",
          "Nhà tuyển dụng cần hoàn tất thông tin doanh nghiệp hợp lệ trước khi đăng tin tuyển dụng và sử dụng các công cụ đánh giá hồ sơ."
        ]
      },
      {
        heading: "2. Quy chuẩn nội dung tin tuyển dụng & hồ sơ ứng tuyển",
        items: [
          "Tin tuyển dụng phải minh bạch về vị trí, yêu cầu công việc, địa điểm làm việc và tuân thủ pháp luật lao động Việt Nam.",
          "Nghiêm cấm đăng tải nội dung lừa đảo, thu phí ứng viên trái quy định, phân biệt đối xử hoặc xâm phạm quyền sở hữu trí tuệ.",
          "MatchaJob có quyền tạm ẩn, từ chối duyệt hoặc khóa tài khoản nếu phát hiện hành vi vi phạm nghiêm trọng."
        ]
      },
      {
        heading: "3. Quyền sở hữu & thay đổi dịch vụ",
        items: [
          "Giao diện, mã nguồn, mô hình gợi ý/đối sánh AI và nhãn hiệu MatchaJob thuộc quyền sở hữu của MatchaJob.",
          "MatchaJob có thể nâng cấp tính năng hoặc điều chỉnh điều khoản định kỳ và sẽ thông báo rõ ràng trên hệ thống."
        ]
      }
    ]
  },
  privacy: {
    id: "privacy",
    title: "Chính sách quyền riêng tư",
    icon: "bi-shield-lock",
    updatedAt: "Cập nhật lần cuối: 01/11/2026",
    intro:
      "MatchaJob cam kết bảo vệ dữ liệu cá nhân của ứng viên và thông tin doanh nghiệp theo tiêu chuẩn bảo mật hiện đại và Nghị định bảo vệ dữ liệu cá nhân.",
    sections: [
      {
        heading: "1. Dữ liệu chúng tôi thu thập",
        items: [
          "Thông tin tài khoản: họ tên, địa chỉ email, số điện thoại, vai trò và thông tin doanh nghiệp (với Nhà tuyển dụng).",
          "Dữ liệu nghề nghiệp: hồ sơ ứng viên, tệp CV tải lên, lịch sử ứng tuyển và trạng thái phỏng vấn.",
          "Dữ liệu giao dịch gói dịch vụ: mã hóa đơn, gói đăng ký, chu kỳ sử dụng và phương thức thanh toán (không lưu trữ trực tiếp số thẻ CVV/mã PIN)."
        ]
      },
      {
        heading: "2. Bảo mật mật khẩu & lưu trữ an toàn",
        items: [
          "Mật khẩu người dùng luôn được băm một chiều an toàn bằng thuật toán BCrypt và không bao giờ lưu trữ dạng văn bản thuần.",
          "Liên kết khôi phục mật khẩu sử dụng mã ngẫu nhiên bảo mật, chỉ lưu giá trị băm SHA-256, giới hạn thời gian hiệu lực và tự hủy ngay sau một lần sử dụng.",
          "Phiên đăng nhập được bảo vệ bằng JWT Bearer và kiểm tra phân quyền chặt chẽ theo từng vai trò (Ứng viên, Nhà tuyển dụng, Quản trị viên)."
        ]
      },
      {
        heading: "3. Quyền kiểm soát dữ liệu của bạn",
        items: [
          "Bạn có quyền xem, chỉnh sửa hồ sơ cá nhân, thay đổi mật khẩu hoặc rút đơn ứng tuyển bất kỳ lúc nào.",
          "MatchaJob không bán hoặc chia sẻ trái phép thông tin liên hệ và CV của ứng viên cho bên thứ ba ngoài phạm vi tuyển dụng bạn đã chọn."
        ]
      }
    ]
  },
  billing: {
    id: "billing",
    title: "Chính sách Gói dịch vụ & Thanh toán",
    icon: "bi-credit-card-2-front",
    updatedAt: "Cập nhật lần cuối: 01/11/2026",
    intro:
      "Chính sách này quy định minh bạch về gói miễn phí mặc định, quy trình nâng cấp thanh toán, nguyên tắc không hạ gói trực tiếp và quyền lợi khi hủy gia hạn trên MatchaJob.",
    sections: [
      {
        heading: "1. Gói mặc định khi đăng ký mới",
        items: [
          "Mọi tài khoản Nhà tuyển dụng sau khi đăng ký thành công sẽ mặc định sử dụng gói Starter (0đ/tháng) với 2 tin hoạt động và 30 hồ sơ/tháng.",
          "Gói Starter không yêu cầu thẻ thanh toán và không bao giờ tự động trừ phí."
        ]
      },
      {
        heading: "2. Quy trình nâng cấp & thanh toán",
        items: [
          "Doanh nghiệp có thể nâng cấp từ Starter lên Growth hoặc Scale, hoặc từ Growth lên Scale theo chu kỳ Tháng hoặc Năm (tiết kiệm 20%).",
          "Hỗ trợ thanh toán qua VietQR Chuyển khoản 24/7, Thẻ quốc tế Visa/Mastercard và Hợp đồng xuất hóa đơn VAT doanh nghiệp.",
          "Ngay sau khi xác nhận thanh toán thành công, hạn mức tin đăng, lượt hồ sơ và tính năng AI của gói mới được kích hoạt tức thì cùng mã hóa đơn điện tử minh bạch."
        ]
      },
      {
        heading: "3. Nguyên tắc không hạ gói trực tiếp & Hủy gia hạn tự động",
        items: [
          "Hệ thống không hỗ trợ hạ trực tiếp từ gói cao xuống gói thấp hơn trong thời gian chu kỳ trả phí đang còn hiệu lực.",
          "Nếu không có nhu cầu tiếp tục gia hạn, doanh nghiệp chọn nút \"Hủy gia hạn tự động\" trong mục Gói dịch vụ. Toàn bộ quyền lợi gói đã thanh toán (Growth/Scale) vẫn được giữ nguyên 100% cho đến hết ngày hết hạn chu kỳ.",
          "Sau thời điểm hết hạn chu kỳ, tài khoản sẽ tự động chuyển về gói Starter (0đ/tháng) mà không phát sinh bất kỳ khoản phí gia hạn nào.",
          "Trước khi chu kỳ hiện tại kết thúc, doanh nghiệp vẫn có thể bấm \"Bật lại gia hạn tự động\" bất kỳ lúc nào nếu muốn duy trì gói."
        ]
      },
      {
        heading: "4. Hóa đơn VAT & Hỗ trợ hoàn tiền",
        items: [
          "Giá niêm yết trên MatchaJob đã minh bạch chi phí dịch vụ; mọi giao dịch trả phí đều được lưu trong Lịch sử hóa đơn để tra cứu và xuất biên lai.",
          "Hỗ trợ rà soát hoàn tiền trong vòng 7 ngày đầu tiên nếu doanh nghiệp gặp sự cố kỹ thuật không thể khắc phục hoặc thanh toán trùng lặp."
        ]
      }
    ]
  }
};
