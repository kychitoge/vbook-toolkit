# Kiến Trúc & Sổ Ghi Nhận Quyết Định (Architecture Decision Records - ADR)

Tài liệu này lưu trữ các quyết định kiến trúc và chuẩn hóa giao diện hệ thống cho toàn bộ dự án `vbook-toolkit`. Mọi phiên làm việc tiếp theo phải tuân thủ nghiêm ngặt các nguyên tắc trong tài liệu này.

---

## [ADR-001] Chuẩn Hóa Design System & UI Handover từ Module Download sang Toàn Bộ Toolkit
- **Ngày**: 2026-10-12
- **Trạng thái**: Đã duyệt (Approved)
- **Bối cảnh**: 
  - Giao diện cũ của `/download` và một số công cụ trong Toolkit mang phong cách dashboard kỹ thuật thô cứng, lạm dụng `font-serif italic` gây lỗi vỡ font tiếng Việt trên trình duyệt Windows, gán cứng phiên bản tĩnh (`1.0.8`, `1.0.7`) và hiển thị khối màu đen lệch tone trên theme sáng.
  - Người dùng yêu cầu chuẩn hóa triệt để theo phong cách tối giản, thị giác cao cấp kiểu `eyedrop.ai` và văn phong Microsoft Clean UI dành cho End-User.
- **Quyết định của Tech Lead [Weekday]**:
  1. **Hệ màu nhận diện (Brand Tokens)**:
     - Màu chủ đạo: `#038fd2` (`brand-primary`), `#0277b0` (`brand-hover`).
     - Màu tương phản cao cấp: `#181d4a` (Deep Navy / Slate đậm) cho nút chính và tiêu đề.
     - Đồng bộ nền: Light Mode (`bg-[#f8fafc]` / `bg-white`), Dark Mode (`bg-slate-950` / `bg-slate-900`). Tuyệt đối không để khối đen cứng trên theme sáng.
  2. **Quy tắc Font chữ (Anti-Font Breakdown)**:
     - **CẤM**: Không sử dụng `font-serif` kết hợp `italic` cho văn bản tiếng Việt có dấu.
     - **BẮT BUỘC**: Sử dụng hệ thống font `font-sans` (Inter, Segoe UI, -apple-system). Tạo điểm nhấn bằng tương phản độ dày (`font-extrabold` / `font-bold` / `font-semibold`) thay vì chữ nghiêng.
  3. **Biểu tượng & Quy chuẩn Bo góc (Squircle / Pill System)**:
     - Logo App phải luôn được cắt tròn tuyệt đối bằng `rounded-full overflow-hidden`, không để 4 góc vuông thừa đè lên viền tròn.
     - Nút hành động chính (Primary CTAs): Dạng viên thuốc `rounded-full`, chiều cao chuẩn `h-14` đến `h-16`, hiệu ứng hover scale nhẹ `hover:scale-102`.
     - Thẻ chức năng (Feature Cards): Bo góc `rounded-[32px]` đến `rounded-[40px]`, viền mảnh `border-slate-200/80` (Dark: `border-slate-800`).
  4. **Quy tắc Dữ liệu & Phiên bản (No-Fallback & Real-time Resolution)**:
     - Tuyệt đối không gán cứng số phiên bản tĩnh vào code khi ứng dụng đang phát triển nhanh (2-3 ngày/bản).
     - Link mặc định ban đầu luôn trỏ an toàn về anchor phát hành chính thức (`#release-android`, `#release-desktop`).
     - Bóc tách phiên bản thời gian thực từ API `releases?per_page=30` bằng thuật toán chuẩn từ `vbookapp.com`.
  5. **Tối ưu Tương tác (Performance & Battery Saving)**:
     - Các hoạt ảnh tự động chạy (Auto-cycle Showcase) bắt buộc phải tích hợp `IntersectionObserver` để tự động ngắt timer khi người dùng cuộn ra ngoài màn hình.
  6. **Định vị Thương hiệu & Bản quyền**:
     - Định danh chính xác: vBook 1 là thế hệ cũ (đã ngừng phát triển); vBook hiện tại là thế hệ 2 vượt trội về mọi mặt.
     - Bản quyền chân trang đồng bộ: `© 2026 vBook · Đọc truyện và quản lý thư viện cá nhân`.
- **Hệ quả**:
  - Giao diện sạch sẽ, chuyên nghiệp, đồng bộ 100% giữa Light Mode và Dark Mode.
  - Khắc phục vĩnh viễn lỗi vỡ font tiếng Việt.
  - Chuẩn hóa nền tảng để áp dụng đồng loạt cho các trang còn lại: `/` (Home), `/premium`, `/name-color`, `/font-preview`, `/rule-tester`, `/get-name`.

---

## [ADR-002] Chuyển Đổi Mô Hình Phân Phối Lên Store, Đóng Cổng Donate STK & Khai Tử Tính Năng Tên Nhiều Màu
- **Ngày**: 2026-10-28
- **Trạng thái**: Đã duyệt (Approved)
- **Bối cảnh**:
  - vBook Android đã chính thức phát hành trên Google Play Store (`com.vbook.android`). Các bản APK độc lập trên GitHub đã dừng ở bản `1.1.1` và không còn cập nhật OTA. Các dòng máy Android đời mới bắt buộc cài đặt qua CH Play / App Store do hệ điều hành chặn cài đặt file APK ngoài. Các gói cài đặt máy tính (Desktop) vẫn tiếp tục được phát hành qua GitHub.
  - Do phát hành trên Google Play và App Store, chính sách bắt buộc mọi giao dịch số mở khóa tính năng phải thông qua In-App Purchase. vBook chính thức ngừng nhận donate qua số tài khoản ngân hàng / ví điện tử.
  - Đồng thời, để tuân thủ chính sách kiểm duyệt Store về nội dung do người dùng tạo (UGC), tính năng Community (Chat và Diễn đàn) trên app đã bị xóa bỏ hoàn toàn.
- **Quyết định của Tech Lead [Weekday]**:
  1. **Trang Tải Ứng Dụng (`/download`)**:
     - Thay thế nút Android APK bằng nút tải chính thức **Google Play** (`https://play.google.com/store/apps/details?id=com.vbook.android`), đặt song song trang trọng cùng nút **App Store**.
     - Giữ nguyên giao diện tối giản theo phong cách `eyedrop.ai` đã chuẩn hóa tại ADR-001.
  2. **Trang Nâng Cấp Premium (`/premium` & `/donate`)**:
     - Tháo dỡ hoàn toàn toàn bộ thông tin thanh toán chuyển khoản: STK MB Bank, mã VietQR, ví MoMo, Viettel Money, PayPal.
     - Thay thế bằng hướng dẫn nâng cấp In-App Purchase 3 bước: Mở app -> Vào "Cài đặt vBook" (nút thứ 4 ở thanh điều hướng dưới cùng) -> Nâng cấp Premium trực tiếp qua tài khoản Google / Apple.
     - Giữ nguyên bảng so sánh quyền lợi đầy đủ.
  3. **Khai tử trang Tên Nhiều Màu (`/name-color`)**:
     - Xóa bỏ trang `/name-color`, gỡ khỏi danh sách `TOOLS_CONFIG`, gỡ khỏi Header và chuyển hướng route `/name-color` về `/`.
     - Cập nhật nhóm danh mục thành *"Tài khoản và Premium"*.
- **Hệ quả**:
  - Bảo vệ 100% người dùng khỏi rủi ro chuyển nhầm tiền vào STK không còn hỗ trợ kích hoạt.
  - Trải nghiệm tải ứng dụng đồng bộ hoàn hảo với các chợ ứng dụng chính thức (Google Play & Apple App Store).
  - Loại bỏ hoàn toàn mã nguồn thừa của tính năng Community đã ngừng hoạt động.

---

## [ADR-003] Kiến Trúc Engine Xem Trước Skin Trình Đọc vBook (`/preview-skin`)
- **Ngày**: 2026-11-27
- **Trạng thái**: Đã duyệt (Approved)
- **Bối cảnh**:
  - Người làm skin cho vBook cần một công cụ trên web để kiểm tra tính hợp lệ của gói `.zip` / `skin.json` và xem trước toàn màn hình theo giờ trong ngày, chế độ tối, E-ink và bố cục 2 trang trên tablet mà không phải cài đi cài lại lên app.
- **Quyết định của Tech Lead [Weekday]**:
  1. **Render bằng DOM định vị tuyệt đối (1 dp = 1 CSS px)**: Dễ dàng phân trang text bằng CSS multi-column và giữ sắc nét cho chữ tiếng Việt có dấu, đồng thời tách 4 texture (`paper`, `do`, `linen`, `aged`) ra render tile 180×180 dp bằng HTML5 Canvas rồi lặp lại qua CSS `background-repeat`.
  2. **Engine biểu thức tự viết (Tokenizer + Pratt Parser)**: Tuyệt đối không dùng `eval()` hay `new Function()`. Biểu thức giới hạn ≤ 512 ký tự, chỉ tra cứu biến phẳng được phép trong spec §7.
  3. **Port 1:1 thuật toán Texture của app**: Sử dụng Mulberry32 PRNG với seed `ordinal + 7` và thứ tự gọi RNG cố định theo `docs/modules/skin-texture-algorithm.md`.
  4. **Kiểm định qua Vitest**: Bổ sung unit test cho toàn bộ engine (expression, color/Oklab, geometry, when, loader, textures) để đảm bảo tương thích contract.
- **Hệ quả**:
  - Vận hành 100% client-side, chi phí $0.
  - Giao diện tuân thủ Anti-Nesting và Microsoft Writing Style Guide: vùng kéo thả phẳng, xem trước dạng Studio 2 cột (Desktop) / Tràn viền + Bottom Sheet (Mobile) render qua `createPortal` vào `document.body`, nền sân khấu thích ứng theo độ sáng skin, font đọc mặc định `Sans` (`Inter`) và nạp `Noto Serif` tránh vỡ dấu tiếng Việt.
  - Kiểm định qua `67` unit test Vitest (gồm `48` test cases đối chứng contract viết độc lập).
