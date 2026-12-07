# OLM Nhập đề độc lập 0.4.0

Tiện ích Chromium giúp giáo viên đưa đề Word vào học liệu nháp trên OLM. Tiện ích đọc tệp `.docx` hoặc `.txt` trực tiếp trong trình duyệt. Trong 21 dạng câu hỏi, 12 dạng nhập qua Word, 5 dạng nhập qua Form và 4 dạng có bước hoàn thiện thủ công.

## Cài đặt

1. Tải hoặc sao chép kho mã này về máy.
2. Mở trang quản lý tiện ích, ví dụ `chrome://extensions` trên Chrome.
3. Bật **Chế độ dành cho nhà phát triển**, chọn **Tải tiện ích đã giải nén** và trỏ tới thư mục [extension](extension).
4. Tải lại trang quản lý học liệu nháp trên OLM, mở tiện ích rồi bấm **Chọn đề Word**.
5. Nhập nhóm Word trước. Sau khi lưu và đóng hộp xem trước Word trên OLM, tiếp tục nhập nhóm Form.

## Hướng dẫn và đề mẫu

- Mở [Huong_Dan/index.html](Huong_Dan/index.html) từ thư mục đã tải về để xem hướng dẫn dành cho giáo viên và lập trình viên.
- [Mẫu Word đủ 21 dạng](mau-de/Mau_21_dang.docx)
- [Đề Toán lớp 4 gồm 50 câu](mau-de/De_Toan_Lop_4_50_Cau_21_Dang_OLM.docx)

Tệp [manifest.json](extension/manifest.json) khai báo Manifest V3. Phần đọc và chuyển đổi đề dùng JavaScript trong [word-source.js](extension/word-source.js). Các thao tác trên trang quản lý OLM nằm trong [content.js](extension/content.js) và [batch.js](extension/batch.js).
