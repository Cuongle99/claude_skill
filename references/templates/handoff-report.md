# Handoff report template

> Lưu bản đã điền vào `<run-dir>/handoff.md` **và** gửi cho người dùng. Đây là điểm nối tiếp cho phiên làm việc mới cùng với `state show` — báo cáo phải đủ để phiên mới hiểu đã làm gì, trạng thái hiện tại và bước tiếp theo.

## Section đã làm

- **Nguồn thiết kế:** `<Figma node/name | demo URL + baseline path/section index | imported>`; phạm vi `<section>`.
- **Đích:** profile `<name/id>` → hook `<hook>` → content `<key/id>`, ngôn ngữ mặc định `#<id_lang>`, shop `#<id_shop>`.
- **Run:** `<run-id>`; trạng thái `awaiting_user`; handoff lưu tại `<run-dir>/handoff.md`.

## Cấu trúc đã dựng

`Section <name/class> → Column(s) ... → widget ...`

- Điểm cấu hình quan trọng: ...
- Thay đổi so với blueprint/spec (nếu có) và lý do: ...

## Thay đổi và bằng chứng runtime

- File đã sửa: `<đường dẫn>` (chỉ ghi file thực sự đổi; SCSS của profile được dựng `profiles/<profileKey>.scss`, asset/override `.tpl`/config nếu có — mọi file trong shop phải nằm trong thư mục theme được chọn `themes/<theme>/`; file làm việc của plugin nằm trong workspace). Ghi rõ profile đích `profileKey` nếu có SCSS. Nếu có override `.tpl`: ghi rõ đường dẫn trong theme được chọn và lý do thực sự cần thiết.
- Ghi layout: `section apply` kết quả `<dry-run/apply>`, `beforeHash -> afterHash`, backup `<path>`, revision `<id>`, chỉ số section thay đổi `<...>`, các section khác/ngôn ngữ khác không đổi (theo apply result).
- Nếu không ghi layout: ghi rõ "chưa ghi" và lý do.

## Kiểm tra

- **QA tổng thể:** `<PASS | PASS_WITHIN_TOLERANCE | PASS_WITH_EXCEPTIONS | FAIL | NOT_VERIFIED>` — **Technical:** `<PASS|FAIL|NOT_VERIFIED>`, **Design fidelity:** `<PASS|WITHIN_TOLERANCE|PASS_WITH_EXCEPTIONS|FAIL|NOT_VERIFIED>`, **MATCH 100%:** `<YES|NO>` (chỉ YES khi 0 pixel lệch ở mọi viewport so sánh trong vùng/trạng thái đã chốt + QA kỹ thuật đạt), **ĐẠT TRONG DUNG SAI (layout ≤2px):** `<YES|NO>` (chỉ YES khi mọi sai khác đã xác minh chỉ do bố cục vị trí/kích thước/khoảng cách ≤2 px CSS, đủ số đo, không đổi màu/font/ảnh/nội dung; luôn `match100: false`). Report: `<qa/qa-report.html>`, `<qa/qa-report.json>`.
- **Viewport:** compare `<desktop <width> — đúng kích thước baseline>`; responsive-only `<tablet <width>, mobile <width> — chỉ kiểm tra kỹ thuật/responsive>`.
- **So khớp ảnh:** pixel lệch tuyệt đối `<absoluteDiffPixels/total, matchPercent>` (so RGBA ngưỡng 0, tính cả vùng không chồng lấp) và số pixel vượt dung sai `<toleranceExceededPixels>` (chỉ chẩn đoán, `--pixel-threshold`) cho từng viewport so sánh; dung sai bố cục tối đa **2 px CSS** cho vị trí/kích thước/khoảng cách (`layout.tolerancePx`, `maxDeltaPx`, `onlyLayout`, `pixelLayoutOnly`, `reason`); ảnh `<compare/<vp>-reference.png>`, `<compare/<vp>-live.png>`, `<compare/<vp>-diff.png>`; không resize ảnh, không dùng `--pixel-threshold` để chấp nhận lệch bố cục. Bảng thuộc tính (kỳ vọng – thực tế – độ lệch): `<tóm tắt các dòng FAIL/đáng chú ý, hoặc "tất cả khớp">`.
- **Kiểm tự động kỹ thuật:** ảnh hỏng, link `#`/placeholder, URL ảnh công khai/không hotlink, tràn ngang, ngôn ngữ, console/HTTP, tương tác `<...>`.
- **Sai lệch còn lại (desktop):** `<chi tiết, mức ảnh hưởng, nguyên nhân — đặc biệt khác biệt do font/cách render>` hoặc "Không thấy sai lệch trong phạm vi đã so sánh; vẫn chưa xác minh ...".
- **Ngoại lệ đã được duyệt (nếu có):** in **từng** ngoại lệ: `<viewport, code, property/text, region, số pixel lệch / maxDiffPixels (với pixel_diff), lý do, approvedBy, userMessage nguyên văn>` — báo "đạt có ngoại lệ", **không** ghi 100%.
- **SCSS audit (nếu run có sửa SCSS):** `<status PASS | PASS_WITH_WARNINGS | FAIL, <run-dir>/scss-audit.json, số khai báo thêm/sửa; liệt kê từng WARNING controlsChecked (control key + lý do) đang chờ người dùng duyệt>`.
- **Quyết định responsive (tablet/mobile):** `<cột, thứ tự, font, khoảng cách, crop, ẩn/hiện, lý do>`.
- **Chưa kiểm chứng / hạn chế:** `<...>` (không được ghi PASS nếu còn mục chưa xác minh trong viewport so sánh).

## Dừng chờ duyệt

Đã hoàn tất section này và đang dừng để người dùng kiểm tra. Không mở section tiếp theo cho đến khi có xác nhận rõ ràng.

- Nếu người dùng duyệt: phiên mới chạy `state approve --note "<lời người dùng>"` rồi nhận design source section kế tiếp.
- Nếu người dùng yêu cầu sửa: phiên mới dùng `state show` + báo cáo này để mở lại run `<run-id>` và quay về luồng sửa + QA của section hiện tại.
