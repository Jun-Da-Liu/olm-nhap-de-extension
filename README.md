# OLM Nhập đề độc lập 0.4.0

Tiện ích trình duyệt dành cho giáo viên đã có đề Word và muốn nhập nhiều câu cùng lúc vào học liệu nháp trên OLM. Chọn tệp `.docx` hoặc `.txt` trong tiện ích rồi kiểm tra từng nhóm trước khi nhập.

[**Tải bộ cài ZIP**](https://github.com/Jun-Da-Liu/olm-nhap-de-extension/archive/refs/heads/main.zip) · [**Xem hướng dẫn cài đặt**](#cài-đặt) · [**Tải Word mẫu 21 dạng**](mau-de/Mau_21_dang.docx)

## Nhập được những dạng nào?

- **12 dạng nhập qua Word**, gồm trắc nghiệm, đúng/sai, trả lời ngắn, điền khuyết, kéo thả và câu chùm.
- **5 dạng nhập qua Form**, gồm nối chéo, ghép nối kéo thả, ghép cặp, sắp xếp và FlashCard.
- **4 dạng có hướng dẫn**, gồm menu mở rộng, gạch dưới chọn từ đúng, tìm lỗi sai và danh sách câu hỏi. Giáo viên hoàn thiện các dạng này trên OLM.

## Cài đặt

1. Tải tệp ZIP và giải nén trên máy.
2. Mở trang quản lý tiện ích, ví dụ `chrome://extensions` trên Chrome.
3. Bật **Chế độ dành cho nhà phát triển**, chọn **Tải tiện ích đã giải nén** và trỏ tới thư mục [extension](extension).
4. Tải lại trang quản lý học liệu nháp trên OLM, mở tiện ích rồi bấm **Chọn đề Word**.
5. Nhập nhóm Word trước. Sau khi lưu và đóng hộp xem trước Word trên OLM, tiếp tục nhập nhóm Form.

Tiện ích làm việc trên học liệu nháp. Giáo viên xem trước nội dung và đáp án rồi chủ động xuất bản, giao bài trên OLM.

## Hướng dẫn và đề mẫu

- [Hướng dẫn ngắn gọn (.txt)](Huong_Dan/Huong_dan_ngan_gon.txt) dành cho người muốn cài và nhập đề nhanh.
- Mở [Hướng dẫn chi tiết (.html)](Huong_Dan/Huong_dan_chi_tiet.html) từ thư mục đã tải về để xem hình minh họa, ví dụ Word và tài liệu cho lập trình viên.
- [Mẫu Word đủ 21 dạng](mau-de/Mau_21_dang.docx)
- [Đề Toán lớp 4 gồm 50 câu](mau-de/De_Toan_Lop_4_50_Cau_21_Dang_OLM.docx)

Tệp [manifest.json](extension/manifest.json) khai báo Manifest V3. Phần đọc và chuyển đổi đề dùng JavaScript trong [word-source.js](extension/word-source.js). Các thao tác trên trang quản lý OLM nằm trong [content.js](extension/content.js) và [batch.js](extension/batch.js).

## Người duy trì

[Lưu Tuấn Đạt (Jun-Da-Liu)](https://github.com/Jun-Da-Liu)
