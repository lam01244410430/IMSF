# Bộ Hồ Sơ Chuẩn Bị Đăng Ký CCopyright R11 — IMSF V1.0

Thư mục này chứa toàn bộ nguồn tái tạo và tệp PDF đầu ra phục vụ hồ sơ đăng ký quyền tác giả phần mềm máy tính tại Trung Quốc (**中国版权保护中心 / CCopyright — Nghiệp vụ R11**) cho phần mềm:

- **Tên đầy đủ (`软件全称`):** `IMSF家庭库存与账本管理软件`
- **Tên viết tắt (`软件简称`):** `IMSF`
- **Phiên bản pháp lý (`版本号`):** `V1.0`
- **Chủ sở hữu (`著作权人`):** `阮仁黄林`（外国自然人）
- **Snapshot mã nguồn chốt bản V1.0:** commit `75e03261670503e80911b516fb455e309532c2a4` (nhánh `main`, 2026-12-22)

> **Lưu ý:** Bộ hồ sơ này chỉ là gói chuẩn bị để Lam rà soát và tự nộp. Chưa thực hiện nộp lên CCopyright, không chứa thông tin cá nhân nhạy cảm và không chứa chữ ký.

---

## 1. Danh sách Artifact trong thư mục

| Tệp / Thư mục | Mục đích |
|---|---|
| `output/IMSF家庭库存与账本管理软件-V1.0-源程序鉴别材料.pdf` | PDF mã nguồn R11 đúng **60 trang** A4 dọc (30 trang đầu + 30 trang cuối liên tiếp, 52 dòng/trang ≥ 50 dòng, header `IMSF家庭库存与账本管理软件 V1.0`, số trang góc trên phải `1–60`), trích xuất trực tiếp từ commit `75e03261670503e80911b516fb455e309532c2a4` |
| `output/IMSF家庭库存与账本管理软件-V1.0-用户操作说明书.pdf` | PDF sách hướng dẫn sử dụng tiếng Trung trọn bộ (**11 trang** A4 dọc < 60 trang, kèm **13 ảnh giao diện `zh-CN` thật**, cùng header & đánh số trang góc trên phải, không có trang chỉ có ảnh) |
| `R11-metadata-va-bieu-mau.md` | Bảng metadata kỹ thuật xác minh từ repo + worksheet điền biểu mẫu R11 tiếng Trung (trường cá nhân, ngày/địa điểm công bố và chữ ký để trống rõ cho Lam) |
| `ownership-explanation-draft.md` | Bản nháp giải trình quyền sở hữu (làm rõ 4 commit của `Peter` và 17 commit của `devin-ai-integration[bot]` là trợ lý AI hỗ trợ, chủ sở hữu duy nhất là `阮仁黄林`) |
| `MISSING-FOR-LAM.md` | Checklist từng bước còn thiếu thuộc về Lam trước khi nộp chính thức |
| `r11-config.json` | Cấu hình trung tâm của gói hồ sơ R11 V1.0 |
| `user-manual-zh.md` | Nguồn Markdown tiếng Trung để tái tạo PDF hướng dẫn sử dụng |
| `screenshots/` | 13 ảnh chụp giao diện `zh-CN` thật từ bản chạy cục bộ (không đụng production DB) |
| `scripts/generate_source_pdf.py` | Script tái tạo PDF mã nguồn 60 trang từ đúng git commit `75e03261670503e80911b516fb455e309532c2a4` |
| `scripts/generate_manual_pdf.py` | Script tái tạo PDF hướng dẫn sử dụng từ `user-manual-zh.md` và `screenshots/` |
| `scripts/verify_r11_pdfs.py` | Script kiểm chứng tự động định dạng CPCC cho cả 2 tệp PDF |

---

## 2. Cách tái tạo và kiểm chứng PDF

Yêu cầu môi trường Python có các thư viện `reportlab`, `pdfplumber`, `pillow` và font CJK `WenQuanYi Zen Hei` (`/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc`):

```bash
python3 -m venv /tmp/r11-venv
/tmp/r11-venv/bin/pip install reportlab pdfplumber pillow

# 1. Tái tạo PDF mã nguồn 60 trang từ đúng snapshot 75e0326
/tmp/r11-venv/bin/python docs/copyright/r11-v1.0/scripts/generate_source_pdf.py

# 2. Tái tạo PDF hướng dẫn sử dụng tiếng Trung
/tmp/r11-venv/bin/python docs/copyright/r11-v1.0/scripts/generate_manual_pdf.py

# 3. Kiểm chứng tự động cả 2 tệp PDF
/tmp/r11-venv/bin/python docs/copyright/r11-v1.0/scripts/verify_r11_pdfs.py
```

---

## 3. Quy trình sử dụng tiếp theo cho Lam

1. Đọc `MISSING-FOR-LAM.md` để chuẩn bị giấy tờ chủ thể (hộ chiếu + bản dịch tiếng Trung có ký/dấu người dịch) và chốt ngày/địa điểm công bố đầu tiên.
2. Mở kiểm tra cả 2 tệp trong `output/` và đối chiếu `R11-metadata-va-bieu-mau.md`.
3. Đăng nhập `https://www.ccopyright.com.cn/` (đã `实名认证`), chọn nghiệp vụ **R11 计算机软件著作权登记申请**, điền biểu mẫu, tải lên các tệp PDF, in và ký tươi `申请确认签章页`, scan tải lên để hoàn tất nộp đơn.
