# Module: Xem trước skin trình đọc (`/preview-skin`)

## Tổng quan
Công cụ chạy 100% phía client (tác giả: `kychitoge`) cho phép kiểm tra hợp lệ gói `.zip` hoặc tệp `skin.json` theo chuẩn vBook **Level 2** (`schema: 1`, `minApp <= 2`, hỗ trợ CSS `gradient`) và xem trước trực quan kiểu Studio toàn màn hình.

## Kiến trúc
- `src/engine/skin/types.ts`: Kiểu dữ liệu cho `skin.json`, 6 loại layer (`image`, `shape`, `set`, `text`, `texture`, `group`), `body.firstTop`, `when.if`, `ExprNum`, `timeline`, `palettes`, `imageSets` và `ExprContext` (gồm `timeText`, `battery`, `i`, `n`).
- `src/engine/skin/loader.ts`: Giải nén `.zip` bằng JSZip, kiểm tra kích thước (zip ≤ 32 MB, giải nén ≤ 128 MB chống zip bomb), bố cục thư mục (gốc hoặc 1 thư mục con), `schema == 1`, `minApp <= 2`, định dạng `id`, kiểm tra đệ quy `group` (tối đa 4 cấp, 64 lớp con), chặn path traversal (`..`, `:`, `\`, đường dẫn tuyệt đối) và tạo Blob URL cho ảnh.
- `src/engine/skin/expression.ts`: Tokenizer và Pratt Parser thuần TypeScript (không dùng `eval`/`Function`), hỗ trợ short-circuit cho `?:`, `&&`, `||`, giới hạn ≤ 512 ký tự, giá trị biểu thức động cho thuộc tính layer và `rect` (§7.1), tra cứu biến theo allowlist (gồm `time.text`, `battery`, `i`, `n`) và đủ 14 hàm theo spec §7.
- `src/engine/skin/color.ts`: Parse `#rrggbb`/`#rrggbbaa`, hậu tố `@NN%`, tham chiếu token tối đa 4 cấp, nội suy **Oklab** theo `timeline` (bước 15 phút, wrap qua nửa đêm), ghi đè theo `palettes` và giả lập **E-ink**.
- `src/engine/skin/gradient.ts`: Parse và kiểm duyệt CSS `linear-gradient` và `radial-gradient`, giải token màu của skin (hỗ trợ `transparent`), giới hạn 2–16 điểm dừng màu (stops), tự vô hiệu hóa ở chế độ **E-ink** và chặn cú pháp hoặc ký tự CSS không an toàn.
- `src/engine/skin/group.ts`: Quản lý lớp nhóm đệ quy `group` hỗ trợ `repeat`, `rotate`, `scale`, `translateX`, `translateY` cùng biến lặp `i`/`n`; áp dụng giới hạn ngân sách vẽ: tối đa `4` cấp lồng, `64` lớp con mỗi nhóm, `32` bản lặp (`repeat`), `256` lớp vẽ mỗi nhóm và `512` lớp vẽ mỗi trang.
- `src/engine/skin/geometry.ts`: Tính 4 anchor box (`page`, `top`, `body`, `bottom`), giải `rect` theo CSS-absolute rules (§4, §7.1) và tính `body.firstTop` cho trang đầu chương (tự chặn để vùng văn bản trang đầu giữ tối thiểu một nửa chiều cao vùng chữ thông thường).
- `src/engine/skin/when.ts`: Đánh giá điều kiện `pages`, `dark`, `time` (wrap qua nửa đêm) và `when.if` (biểu thức boolean Level 2).
- `src/engine/skin/textures.ts`: Port 1:1 thuật toán dựng 4 texture (`paper`, `do`, `linen`, `aged`) trên tile 180×180 dp với Mulberry32 PRNG (`seed = 7..10`), wrap 3×3 và ngưỡng luminance `0.4` (chi tiết tại `docs/modules/skin-texture-algorithm.md`).
- `src/engine/skin/audit.ts`: Kiểm định chất lượng skin sau bước validate (tương phản WCAG 2.1, chế độ tối, lề đầu trang, đồng bộ `minApp` Level 2 và ảnh `preview.jpg`).
- `src/components/skin-preview/`:
  - `SkinDropzone.tsx`: Vùng kéo thả phẳng duy nhất (Anti-Nesting) và danh sách lỗi/cảnh báo `divide-y`.
  - `AiSkinKitAccordion.tsx`: Mục thu gọn hướng dẫn tạo skin bằng AI, gắn liên kết tải bộ công cụ từ GitHub Release `skin-reader` và nút chép câu lệnh mẫu.
  - `SkinPage.tsx`: Vẽ trang đọc bằng DOM (1 dp = 1 CSS px), hỗ trợ phân trang CSS multi-column liền mạch khi áp dụng `body.firstTop`, cắt nền `gradient` theo `progress` trên thanh tiến độ `shape`, mặc định font `Sans` (`Inter`), hỗ trợ `Noto Serif` và `JetBrains Mono`.
  - `SkinReader.tsx`: Render qua `createPortal(..., document.body)`. Bố cục **Studio 2 cột** trên Desktop (`≥ 1024px`) và **tràn viền + Bottom Sheet** trên Mobile (`< 1024px`); cập nhật `time.text` theo phút thực khi ở chế độ giờ hiện tại, cấp giá trị `battery` mặc định `92`; nền sân khấu tự thích ứng theo độ sáng của skin; hỗ trợ kéo thả `.zip`/`skin.json` trực tiếp để nạp lại nhanh.
  - `ReaderControls.tsx`: Cột điều khiển phẳng `300px` chia mục bằng `divide-y` (thu gọn bằng phím `H`), khung hiển thị (`Dọc`, `Ngang`, `2 trang`, `Toàn khung`), thanh trượt giờ bước 15 phút, chế độ `Tối` / `E-ink` / `Trạng thái`, chuyển trang và chọn kiểu chữ.
- Kiểm thử tự động:
  - `src/engine/skin/__tests__/`: 10 tệp unit test bao phủ toàn bộ engine Level 1, Level 2 và audit (gồm `audit.test.ts`, `gradient.test.ts`, `level2.test.ts`, và bộ đối chứng contract viết độc lập `qa-contract.test.ts`).
  - `tools/skin-kit/test_vbook_skin_check.py`: Bộ kiểm thử contract độc lập bằng Python stdlib cho CLI `vbook_skin_check.py`.

## Kiểm định chất lượng skin (`src/engine/skin/audit.ts`)
Hàm `auditSkin(skin, opts)` rà soát skin đã hợp lệ và trả về danh sách cảnh báo tiếng Việt theo chuẩn khả năng đọc và checklist spec §11:
- **Độ tương phản WCAG 2.1 (`≥ 4.5:1`)**: Kiểm tra cặp `text`/`background` (có pha alpha khi màu chữ bán trong suốt) trên 3 phạm vi: token mặc định (`tokens`), từng mốc `timeline` kèm điểm giữa nội suy **Oklab** khi 2 mốc liền kề cách nhau hơn 15 phút, và toàn bộ bảng màu `palettes`.
- **Thiếu bảng màu tối cho nền sáng ban ngày**: Cảnh báo khi nền lúc `12:00` có độ sáng tương đối `> 0.4` nhưng chưa khai báo palette `when.dark: true`.
- **Chữ đầu trang sát thanh trạng thái**: Cảnh báo khi lớp `text` ở `anchor: "top"` đặt `rect.top < 14` dp.
- **Lệch phiên bản `minApp` Level 2**: Tự động phát hiện tính năng Level 2 (`body.firstTop`, `group`, `when.if`, biểu thức làm giá trị §7.1, biến `time.text` và `battery`) và cảnh báo nếu `minApp < 2`.
- **Thiếu ảnh xem trước trong `.zip`**: Cảnh báo khi gói `.zip` không có ảnh `preview.jpg` (480×640).

## Bộ công cụ tạo skin bằng AI (`tools/skin-kit/` và GitHub Release `skin-reader`)
- **Tệp nguồn**:
  - `tools/skin-kit/reader-skin.md`: Đặc tả chuẩn Level 2 dành cho AI và tác giả thiết kế skin.
  - `tools/skin-kit/vbook_skin_check.py`: Công cụ CLI Python 3.10+ gồm 4 lệnh: `check` và `pack` (chỉ dùng thư viện chuẩn Python, không cần cài thêm gói), cùng `render` và `preview` (yêu cầu Pillow để xuất ảnh PNG và `preview.jpg`).
- **Tích hợp trên `/preview-skin` (`AiSkinKitAccordion.tsx`)**: Mục thu gọn **Tạo skin bằng AI (ChatGPT, Claude, Gemini)** cung cấp liên kết tải trực tiếp [reader-skin.md](https://github.com/kychitoge/vbook-toolkit/releases/download/skin-reader/reader-skin.md) và [vbook_skin_check.py](https://github.com/kychitoge/vbook-toolkit/releases/download/skin-reader/vbook_skin_check.py), kèm nút **Chép câu lệnh mẫu** để chạy quy trình tạo, kiểm tra, render và đóng gói `.zip`.
- **Cập nhật không cần triển khai lại web**: Tải đè 2 tệp lên GitHub Release có tag `skin-reader` bằng giao diện GitHub Releases hoặc lệnh GitHub CLI:
  ```bash
  gh release upload skin-reader tools/skin-kit/reader-skin.md tools/skin-kit/vbook_skin_check.py --clobber
  ```

## Giới hạn so với ứng dụng Android/iOS
1. **Phông chữ (`serif`/`sans`/`mono`)**: Trình duyệt render bằng `Inter`, `Noto Serif`, và `JetBrains Mono` nên cách xuống dòng và ngắt trang có thể lệch vài dòng so với engine dựng chữ mặc định trên Android/iOS.
2. **Đơn vị**: Ánh xạ `1 dp = 1 CSS px`, `1 sp = 1 CSS px` (tỉ lệ chữ = 1).
3. **Khử răng cưa**: Tile texture và hình khối render bằng HTML5 Canvas / DOM thay vì Skia.
4. **Mức pin (`battery`)**: Trình xem trước dùng giá trị giả lập mặc định `92` thay vì đọc phần cứng thiết bị.
