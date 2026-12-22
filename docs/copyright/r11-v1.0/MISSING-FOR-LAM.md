# Danh Sách Các Mục Còn Thiếu Thuộc Về Lam (`MISSING-FOR-LAM.md`)

Bộ hồ sơ kỹ thuật trong thư mục `docs/copyright/r11-v1.0/` đã sẵn sàng ở mức nháp hoàn chỉnh cho bản **IMSF家庭库存与账本管理软件 V1.0** (snapshot `75e0326`). Trước khi nộp lên `https://www.ccopyright.com.cn/`, **Lam cần tự thực hiện và hoàn thiện các mục sau** (các mục này không thể tự động hóa hoặc chứa thông tin cá nhân/pháp lý nhạy cảm):

## 1. Tài khoản & Xác thực danh tính trên CCopyright
- [ ] Đăng ký / đăng nhập tài khoản tại `https://www.ccopyright.com.cn/`.
- [ ] Hoàn tất **实名认证** với tư cách **外国自然人** (nếu chưa thực hiện).
- [ ] Nếu trước đây Lam hoặc bên thứ ba đã từng nộp hồ sơ IMSF ngoài repo, kiểm tra mục `用户中心 → 我的登记 → 软件登记` để tránh nộp trùng (`重复申请`).

## 2. Giấy tờ định danh chủ thể (`身份证明文件`, PDF)
- [ ] Chụp/scan rõ nét, phẳng, không lóa **hộ chiếu gốc** (`护照原件照片或扫描件`, định dạng PDF).
- [ ] Chuẩn bị **bản dịch tiếng Trung của hộ chiếu** có **chữ ký/dấu của người dịch** (`护照中文翻译件，需翻译者签章`, scan PDF).

## 3. Thông tin cá nhân & Mốc công bố phải tự điền trên đơn R11
- [ ] Điền trực tiếp trên form trực tuyến (không commit vào repo): số hộ chiếu (`证件号码`), quốc tịch (`国籍`), địa chỉ liên hệ (`联系地址`), số điện thoại (`联系电话`), email (`电子邮箱`).
- [ ] Chốt và điền **首次发表日期** (ngày công bố đầu tiên) và **首次发表地点** (quốc gia / tỉnh / thành phố công bố đầu tiên):
  - Có thể đối chiếu giữa ngày tạo repo công khai GitHub (`2026-11-18`), ngày commit đầu tiên (`2026-11-19`), hoặc ngày deploy public đầu tiên trên Vercel (`imsf-web.vercel.app`), rồi điền ngày thực tế sớm nhất mà Lam có thể giải trình nếu cần.
- [ ] Chọn hình thức nộp: tự nộp (`著作权人申请办理`) hay ủy quyền đại lý (`代理人申请办理`; nếu qua đại lý cần thêm `代理委托书`).

## 4. Rà soát & Phê duyệt 2 tệp PDF trước khi tải lên
- [ ] Mở kiểm tra `output/IMSF家庭库存与账本管理软件-V1.0-源程序鉴别材料.pdf` (60 trang, header `IMSF家庭库存与账本管理软件 V1.0`, số trang `1–60`, 52 dòng/trang).
- [ ] Mở kiểm tra `output/IMSF家庭库存与账本管理软件-V1.0-用户操作说明书.pdf` (11 trang trọn bộ, 13 ảnh chụp giao diện `zh-CN` thật, cùng header).
- [ ] Rà lại `ownership-explanation-draft.md` để xác nhận đúng sự thật về `单独开发` (không có đồng chủ sở hữu, không phải `职务开发`).

## 5. Ký tươi & Gửi nộp chính thức
- [ ] Sau khi điền xong đơn trực tuyến, tải xuống và in **《申请确认签章页》** (giữ nguyên nội dung, định dạng, tỷ lệ in).
- [ ] **Ký tên bằng bút mực tươi** (`本人手写签字`, CPCC **không** chấp nhận chữ ký điện tử).
- [ ] Scan PDF rõ nét và tải lên hệ thống CCopyright, kiểm tra lần cuối rồi bấm nộp chính thức.
- [ ] Lưu lại **số tiếp nhận (`流水号`)** và theo dõi mục `用户中心 → 消息中心` (nếu có yêu cầu `补正`, phải bổ sung trong vòng **30 ngày dương lịch**; thời hạn thẩm định tiêu chuẩn là **60 ngày dương lịch** kể từ ngày `受理`).
