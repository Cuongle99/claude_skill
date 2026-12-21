# Handoff report template

## Section đã làm

- **Nguồn thiết kế:** `<Figma node/name | demo URL + baseline path/section index | imported>`; phạm vi `<section>`.
- **Đích:** profile `<name/id>` → hook `<hook>` → content `<key/id>`, ngôn ngữ mặc định `#<id_lang>`, shop `#<id_shop>`.
- **Run:** `<run-id>`; trạng thái `awaiting_user`.

## Cấu trúc đã dựng

`Section <name/class> → Column(s) ... → widget ...`

- Điểm cấu hình quan trọng: ...
- Thay đổi so với blueprint/spec (nếu có) và lý do: ...

## Thay đổi và bằng chứng runtime

- File đã sửa: `<đường dẫn>` (chỉ ghi file thực sự đổi; SCSS của profile được dựng `profiles/<profileKey>.scss`, asset/override `.tpl`/config nếu có — mọi file trong shop phải nằm trong thư mục theme được chọn `themes/<theme>/`; file làm việc của plugin nằm trong workspace). Ghi rõ profile đích `profileKey` nếu có SCSS. Nếu có override `.tpl`: ghi rõ đường dẫn trong theme được chọn và lý do thực sự cần thiết.
- Ghi layout: `section apply` kết quả `<dry-run/apply>`, `beforeHash -> afterHash`, backup `<path>`, revision `<id>`, chỉ số section thay đổi `<...>`, các section khác/ngôn ngữ khác không đổi (theo apply result).
- Nếu không ghi layout: ghi rõ "chưa ghi" và lý do.

## Kiểm tra

- **QA:** `<PASS|FAIL>` — `<qa-report.html/json path>`; viewport đã kiểm: desktop `<width>` (cùng kích thước nguồn), tablet `<width>`, mobile `<width>`.
- **Kiểm tự động:** ảnh hỏng, link `#`/placeholder, URL ảnh công khai/không hotlink, tràn ngang, ngôn ngữ, console, tương tác `<...>`.
- **Sai lệch desktop còn lại:** `<chi tiết, mức ảnh hưởng, nguyên nhân>` hoặc "Không thấy sai lệch trong phạm vi đã so sánh; vẫn chưa xác minh ...".
- **Quyết định responsive (tablet/mobile):** `<cột, thứ tự, font, khoảng cách, crop, ẩn/hiện, lý do>`.
- **Chưa kiểm chứng / hạn chế:** ...

## Dừng chờ duyệt

Đã hoàn tất section này và đang dừng để người dùng kiểm tra. Không mở section tiếp theo cho đến khi có xác nhận rõ ràng.
