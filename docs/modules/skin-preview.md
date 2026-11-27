# Module: Xem Trước Skin Trình Đọc (`/preview-skin`)

## Tổng quan
Công cụ client-side 100% (tác giả: `kychitoge`) cho phép kiểm tra hợp lệ gói `.zip` hoặc tệp `skin.json` theo chuẩn vBook (`schema: 1`, `minApp <= 1`) và xem trước trực quan kiểu Studio toàn màn hình.

## Kiến trúc
- `src/engine/skin/types.ts`: Kiểu dữ liệu cho `skin.json`, 5 loại layer (`image`, `shape`, `set`, `text`, `texture`), `timeline`, `palettes`, `imageSets`, `ExprContext`.
- `src/engine/skin/loader.ts`: Giải nén `.zip` bằng JSZip, kiểm tra kích thước (zip ≤ 32 MB, giải nén ≤ 128 MB chống zip bomb), layout (gốc hoặc 1 thư mục con), `schema == 1`, `minApp <= 1`, `id` regex, chặn path traversal (`..`, `:`, `\`, đường dẫn tuyệt đối), tạo Blob URL cho ảnh.
- `src/engine/skin/expression.ts`: Tokenizer + Pratt Parser thuần TypeScript (không dùng `eval`/`Function`), hỗ trợ short-circuit cho `?:`, `&&`, `||`, giới hạn ≤ 512 ký tự, tra cứu biến phẳng theo allowlist và đủ 14 hàm theo spec §7.
- `src/engine/skin/color.ts`: Parse `#rrggbb`/`#rrggbbaa`, hậu tố `@NN%`, tham chiếu token tối đa 4 cấp, nội suy **Oklab** theo `timeline` (bước 15 phút, wrap qua nửa đêm), ghi đè theo `palettes` và giả lập **E-ink**.
- `src/engine/skin/geometry.ts`: Tính 4 anchor box (`page`, `top`, `body`, `bottom`) và giải `rect` theo CSS-absolute rules (§4).
- `src/engine/skin/when.ts`: Đánh giá điều kiện `pages`, `dark`, `time` (wrap qua nửa đêm).
- `src/engine/skin/textures.ts`: Port 1:1 thuật toán dựng 4 texture (`paper`, `do`, `linen`, `aged`) trên tile 180×180 dp với Mulberry32 PRNG (`seed = 7..10`), wrap 3×3 và ngưỡng luminance `0.4` (chi tiết tại `docs/modules/skin-texture-algorithm.md`).
- `src/components/skin-preview/`:
  - `SkinDropzone.tsx`: Vùng kéo thả phẳng duy nhất (Anti-Nesting) + danh sách lỗi/cảnh báo `divide-y`.
  - `SkinPage.tsx`: Vẽ trang đọc bằng DOM (1 dp = 1 CSS px), phân trang bằng CSS multi-column, mặc định font `Sans` (`Inter`), hỗ trợ `Noto Serif` và `JetBrains Mono`.
  - `SkinReader.tsx`: Render qua `createPortal(..., document.body)`. Bố cục **Studio 2 cột** trên Desktop (`≥ 1024px`) và **tràn viền + Bottom Sheet** trên Mobile (`< 1024px`); nền sân khấu tự thích ứng theo độ sáng của skin; hỗ trợ kéo thả `.zip`/`skin.json` trực tiếp để nạp lại nhanh.
  - `ReaderControls.tsx`: Cột điều khiển phẳng `300px` chia mục bằng `divide-y` (thu gọn bằng phím `H`), khung hiển thị (`Dọc`, `Ngang`, `2 trang`, `Toàn khung`), thanh trượt giờ bước 15 phút, chế độ `Tối` / `E-ink` / `Trạng thái`, chuyển trang và chọn kiểu chữ.
- `src/engine/skin/__tests__/`: 7 file unit test (`67` test cases, gồm `48` test cases đối chứng contract viết độc lập tại `qa-contract.test.ts`).

## Giới hạn so với app native
1. **Phông chữ (`serif`/`sans`/`mono`)**: Trình duyệt render bằng `Inter` / `Noto Serif` / `JetBrains Mono` nên cách xuống dòng và ngắt trang có thể lệch vài dòng so với engine text native trên Android/iOS.
2. **Đơn vị**: Ánh xạ `1 dp = 1 CSS px`, `1 sp = 1 CSS px` (font scale = 1).
3. **Khử răng cưa**: Tile texture và hình khối render bằng HTML5 Canvas / DOM thay vì Skia.
