# Gehihi Calculator

Ứng dụng máy tính khoa học **Casio fx-580VN X** + **Đồ thị & Hình học Oxy 2D (phong cách StarNote)** + **Không gian 3D Oxyz (Three.js WebGL với Nét đứt tự động cạnh khuất)**, tối ưu đa cửa sổ / cửa sổ nổi cho Android Tablet (React + TypeScript + Vite + PWA + Capacitor).

## Tính năng nổi bật
- **Cửa sổ nổi & Đa cửa sổ Android (`AndroidManifest.xml`)**: `resizeableActivity="true"`, `configChanges="orientation|screenSize|smallestScreenSize|screenLayout|..."`, `minWidth="300dp"`, `minHeight="400dp"`, `hardwareAccelerated="true"`, 3 breakpoint tự động (`< 550dp`, `550–850dp`, `≥ 850dp`), Dark/Light Mode.
- **Casio fx-580VN X chuẩn 9 hàng phím + 12 MENU tiếng Việt**: MathIO KaTeX, `SHIFT`/`ALPHA`, `STO`/`RECALL`, `M+`/`M-`, `S⇔D`, `a b/c ⇔ d/c`, `SOLVE`, nút liên thông 1 chạm **"Vẽ đồ thị ngay"**.
- **Lõi Toán học 2 tầng (`src/engine/`)**: Phân số `BigInt` + căn thức chính xác + `@cortex-js/compute-engine` + `Decimal.js` (30 chữ số nội bộ, xuất 10 chữ số có nghĩa, snap-to-zero `1e-22`), tích phân Adaptive G7-K15, đạo hàm CAS + Richardson 5 điểm, giải PT bậc 2–4 (Viète/Ferrari + Horner-Newton), Gauss-Jordan trên `Fraction(BigInt)`, 52/52 unit test Vitest PASS.
- **Bảng vẽ & Đồ thị 2D Oxy (`src/canvas2d/`)**: Giữ cứng tỉ lệ 1:1, vẽ mượt 60fps kèm tiệm cận nét đứt, tự động bắt điểm cực trị/giao điểm, công cụ hình học Oxy + **Snap to Shape** (nắn đoạn thẳng, đường tròn, tam giác), tính nhanh Oxy.
- **Không gian 3D Oxyz (`src/canvas3d/`)**: Three.js + OrbitControls cảm ứng mượt, tạo nhanh 7 khối không gian, giải tích Oxyz (mặt phẳng, đường thẳng, mặt cầu + nổi bật giao điểm/giao tuyến), **nét đứt tự động cho cạnh khuất** bằng Depth-test hai pass, lưu trữ offline + Undo/Redo.

## Phát triển & Build APK
```bash
npm install
npm test
npm run build
npx cap sync android
cd android && ./gradlew assembleDebug
```
File APK đầu ra: `android/app/build/outputs/apk/debug/app-debug.apk`.
