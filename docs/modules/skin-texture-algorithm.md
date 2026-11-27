# vBook Procedural Texture Algorithm (`paper`, `do`, `linen`, `aged`)

Tài liệu tham khảo thuật toán dựng 4 texture nền đọc sách mặc định của vBook (`Ljbe` / `Ls3i` trong `vBook_1.2.9`), dùng làm chuẩn cho `src/engine/skin/textures.ts`.

## 1. Kiến trúc tile 180×180 dp
1. Dựng tile vuông `180 × 180` dp (nhân `devicePixelRatio` tối đa 3x trên màn hình HiDPI).
2. Vẽ nền `paper` token (fallback `background`) đục 100%, bo góc theo `radius` nếu có.
3. Chọn màu hạt theo relative luminance của màu `paper`:
   - `luminance > 0.4` → `#3A2A14` (`rgb(58, 42, 20)`)
   - `luminance <= 0.4` → `#FFFFFF` (`rgb(255, 255, 255)`)
4. Phủ tile lặp vô hạn (`background-repeat: repeat`, `180px 180px`) với độ mờ `layer.opacity`.

## 2. Seamless Wrapping 3×3 & PRNG
- PRNG: **Mulberry32** với seed cố định `paper: 7`, `do: 8`, `linen: 9`, `aged: 10`.
- Mọi phần tử (trừ sợi lưới `linen` kéo dài trọn 180 dp) được vẽ lặp qua lưới 3×3 (`dx, dy ∈ [-180, 0, +180]`) khi nằm trong vùng mở rộng `[-margin, 180 + margin]`.

## 3. Thông số 4 Texture (đúng thứ tự gọi RNG)
| Texture | `seed` | Lớp 1 (Blotches) | Lớp 2 (Speckles) | Lớp 3 (Đặc trưng) |
|---|---|---|---|---|
| `paper` | `7` | `26` vệt, `r: 10..42`, `a: 0.03..0.06` | `5000` hạt, `a: 0.05..0.13` | — |
| `do` | `8` | `22` vệt, `r: 12..46`, `a: 0.03..0.07` | `3500` hạt, `a: 0.05..0.12` | `170` sợi dó Quadratic Bezier (`a: 0.10..0.22`, `w: 0.5..1.1`, `len: 6..20`) |
| `linen` | `9` | `12` vệt, `r: 16..50`, `a: 0.02..0.04` | *(sau lớp 3)* `900` hạt, `a: 0.03..0.07` | Lưới dọc/ngang bước `2.5 dp`, dày `0.9 dp`, `a: 0.03..0.09` |
| `aged` | `10` | `30` vệt, `r: 14..56`, `a: 0.05..0.10` | `4000` hạt, `a: 0.05..0.13` | `14` đốm ố nhỏ (`r: 2..6`, `a: 0.10..0.18`) |
