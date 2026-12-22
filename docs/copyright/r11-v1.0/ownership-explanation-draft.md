# Bản Nháp Giải Trình Quyền Sở Hữu / 著作权归属情况说明（草稿）

> **TRẠNG THÁI: BẢN NHÁP / DRAFT — CHƯA KÝ, KHÔNG PHẢI VĂN BẢN PHÁP LÝ ĐÃ XÁC NHẬN.**
> Tài liệu này chỉ dùng để Lam (阮仁黄林) rà soát và giữ làm hồ sơ lưu nội bộ hoặc tham khảo khi CPCC yêu cầu bổ sung giải trình (`补正`). Không dùng thay thế cho cam kết có chữ ký tươi của Lam.

---

## 1. Bối cảnh cần làm rõ trong lịch sử Git (`main` @ `75e0326`)

Qua kiểm tra lịch sử commit của kho mã nguồn `https://github.com/lam01244410430/IMSF` tính đến snapshot V1.0 (`75e03261670503e80911b516fb455e309532c2a4`, ngày 2026-12-22), có 4 định danh tác giả Git xuất hiện trong `git shortlog -sn`:

| Định danh Git | Số commit | Vai trò thực tế | Tư cách quyền tác giả |
|---|---:|---|---|
| `lamvipboy777 <lamvipboy777@gmail.com>` | 102 | Tài khoản cá nhân của 阮仁黄林 (Lam) | **Chủ sở hữu duy nhất (`著作权人`)** |
| `Nguyen Nhan Hoang Lam <20807457+lam01244410430@users.noreply.github.com>` | 89 | Tài khoản GitHub của 阮仁黄林 (Lam) | **Chủ sở hữu duy nhất (`著作权人`)** |
| `devin-ai-integration[bot] <158243242+devin-ai-integration[bot]@users.noreply.github.com>` | 17 | Công cụ trợ lý lập trình AI (Devin) thực thi theo yêu cầu của Lam | Công cụ hỗ trợ — **không phải chủ thể quyền tác giả** |
| `Peter <peter@imsf.local>` | 4 | Trợ lý AI nội bộ hỗ trợ lập trình và biên soạn tài liệu theo chỉ đạo và phê duyệt của Lam (4 commit ngày 2026-11-21: `1081971`, `a9d927f`, `5a1ae14`, `4cc74ae`) | Trợ lý AI hỗ trợ — **không phải cá nhân đồng tác giả hay đồng chủ sở hữu** |

### Kết luận thực tế cho hồ sơ R11
- Phần mềm **IMSF家庭库存与账本管理软件 V1.0** được thiết kế, định hướng yêu cầu, kiểm duyệt và hoàn thiện dưới sự chỉ đạo duy nhất của **阮仁黄林** (`Nguyen Nhan Hoang Lam`).
- Không có cá nhân thứ hai hay tổ chức thứ hai cùng góp vốn/cùng sáng tạo với tư cách đồng tác giả (`合作开发`).
- Do đó, trên biểu mẫu R11 khai báo:
  - **著作权人:** `阮仁黄林`（外国自然人）
  - **开发方式:** `单独开发`
  - **权利取得方式:** `原始取得`
  - **权利范围:** `全部权利`

---

## 2. Bản nháp văn bản tiếng Trung (chỉ dùng nếu CPCC yêu cầu giải trình bổ sung / 仅供参考草稿)

> 以下内容为**待审核草稿**，仅在版权中心审查员要求就仓库提交记录或独立开发情况补充说明时，由著作权人本人核对事实、补充日期并**手写签字**后使用。

```text
关于《IMSF家庭库存与账本管理软件 V1.0》独立开发及著作权归属的说明（草稿）

中国版权保护中心：

本人 阮仁黄林（护照号码：[由本人填写]），系《IMSF家庭库存与账本管理软件》（简称：IMSF，版本号：V1.0）的唯一著作权人。

本软件由本人独立构思、设计、组织开发并完成全部架构决策与最终验收。开发过程中，本人使用自身设备及开源工具，并在本人指令与审核下借助人工智能编程辅助工具（仓库提交记录中显示为“Peter”及“devin-ai-integration[bot]”的辅助提交）协助完成部分代码编写与文档整理工作。上述人工智能辅助工具并非自然人或法人主体，不享有任何著作权权益。本软件不存在任何第三方合作开发、委托开发或职务开发情形，全部知识产权及软件著作权均归本人单独享有。

特此说明。

说明人（签字）：____________________
日期：______年____月____日
```

---

## 3. Lưu ý bổ sung Lam cần tự xác nhận

- Nếu tại thời điểm phát triển phần mềm (11/2026 – 12/2026), Lam đang là sinh viên/nhân sự thuộc một cơ sở giáo dục hoặc doanh nghiệp và CPCC hỏi về yếu tố nhiệm vụ công vụ (`职务作品`), Lam cần tự xác nhận phần mềm **không** sử dụng kinh phí, thiết bị chuyên dụng hay đề tài được giao của nhà trường/công ty (và nếu cần thì chuẩn bị thêm `非职务开发保证书` theo mẫu của CPCC).
- Bản thân các thư viện mã nguồn mở trong `requirements.txt`, `web/package.json`, `frontend/package.json` chỉ được cài đặt làm dependency bên ngoài và **không** được đưa vào 60 trang tệp PDF mã nguồn nộp cho CPCC.
