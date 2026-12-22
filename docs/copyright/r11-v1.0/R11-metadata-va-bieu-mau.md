# R11 计算机软件著作权登记申请 — Bảng Metadata Kỹ Thuật & Worksheet Điền Đơn (V1.0)

> **Lưu ý quan trọng:** Đây là bảng nháp kỹ thuật bám sát snapshot `75e03261670503e80911b516fb455e309532c2a4` (2026-12-22). **Không điền sẵn bất kỳ dữ liệu cá nhân nhạy cảm nào** (số hộ chiếu, số điện thoại, địa chỉ, email cá nhân, chữ ký). Các mục có dấu `[LAM TỰ ĐIỀN]` hoặc `[LAM XÁC NHẬN]` bắt buộc phải do Lam tự kiểm tra và điền trực tiếp trên hệ thống `https://www.ccopyright.com.cn/`.

---

## 1. Bảng Metadata Kỹ Thuật (Đã xác minh từ snapshot `75e0326`)

| Hạng mục | Giá trị xác minh | Bằng chứng / Ghi chú |
|---|---|---|
| Snapshot Git chốt V1.0 | `75e03261670503e80911b516fb455e309532c2a4` | Nhánh `main`, ngày 2026-12-22 |
| Repo GitHub | `https://github.com/lam01244410430/IMSF` (PUBLIC) | `createdAt`: `2026-11-18T17:00:35Z` |
| Ngày commit đầu tiên | `2026-11-19` (`fd66d7e`) | `git log --reverse` |
| Ngày hoàn thành bản V1.0 | `2026-12-22` (`75e0326`) | Commit chốt bản V1.0 |
| Số tệp mã nguồn (`.py`/`.ts`/`.tsx`, trừ test/deps) | **258 tệp** | Theo `scripts/generate_source_pdf.py` |
| Tổng dòng mã nguồn (`.py`/`.ts`/`.tsx`, không trống) | **29.865 dòng** | Khớp trực tiếp với phạm vi xuất PDF 60 trang |
| Tổng dòng toàn dự án (gồm thêm CSS/SCSS/Alembic/Scripts, trừ test/deps) | **39.661 dòng** (36.571 dòng không trống / 287 tệp) | Phân bổ: `app/` 6.429; `worker/` 541; `alembic/` 1.848; `scripts/` 874; `web/src/` 18.315; `frontend/src/` 11.654 |
| Ngôn ngữ lập trình chính | `Python; TypeScript; JavaScript; CSS` | Backend FastAPI + Web React/Vite + Mini Program Taro |
| Kiến trúc hệ thống | Đa nền tảng (Backend REST API + Async Worker + Web + WeChat Mini Program) | 1 đơn gộp toàn hệ thống theo quyết định chốt V1.0 |
| Triển khai công khai hiện có | Web: `https://imsf-web.vercel.app`; API: `https://imsf.go.altare.global` | Ghi nhận từ `README.md` và `docs/operations.md` |

---

## 2. Worksheet Biểu Mẫu R11 (Tiếng Trung — Đối chiếu từng trường trên CCopyright)

### 一、软件基本信息

| 申请表字段 | 建议填写内容（可直接复制） | 证据级别 / 备注 |
|---|---|---|
| 软件全称 | `IMSF家庭库存与账本管理软件` | 已确认（V1.0 法律全称） |
| 软件简称 | `IMSF` | 已确认 |
| 版本号 | `V1.0` | 已确认（与源程序/说明书页眉完全一致） |
| 软件作品说明 | `原创` | 独立原创开发，不涉及修改他人已登记软件 |
| 开发完成日期 | `2026-12-22` | **Verified**（快照 commit `75e0326` 提交日期） |
| 发表状态 | `已发表` | 已确认选择“已发表” |
| 首次发表日期 | `[LAM XÁC NHẬN]` | **未在仓库内证实首次公开发布日期**。可选参考依据（请 Lam 按实际最早对外公开行为三选一并留存截图）：<br>1) `2026-11-18`（GitHub 公开仓库创建日期 `2026-11-18T17:00:35Z`，Evidence: GitHub metadata）<br>2) `2026-11-19`（公开仓库首次代码提交日期 `fd66d7e`，Evidence: Git history）<br>3) 首次公网部署上线日期（如 Vercel `imsf-web.vercel.app` 首次公开访问日，请以 Vercel 部署记录为准） |
| 首次发表地点（国家/省份/城市） | `[LAM XÁC NHẬN]` | **禁止代填/编造**。请 Lam 按首次对外公开发布时的实际所在国家与城市如实填写（若在中国境内网络发布，填写对应省份与城市） |
| 开发方式 | `单独开发` | 主体为单一著作权人；参见 `ownership-explanation-draft.md` |

### 二、著作权人信息

| 申请表字段 | 建议填写内容 | 备注 |
|---|---|---|
| 著作权人姓名 | `阮仁黄林` | 已确认；须与护照中文翻译件及实名认证信息一致 |
| 类别 | `自然人`（`外国自然人`） | 已确认 |
| 国籍 | `[LAM TỰ ĐIỀN]` | 按护照国籍如实选择（如越南） |
| 证件类型 | `护照` | 须上传护照原件照片/扫描件 + 译者签章中文翻译件 |
| 证件号码 | `[LAM TỰ ĐIỀN]` | **留空，严禁写入仓库** |
| 省份 / 城市 / 联系地址 | `[LAM TỰ ĐIỀN]` | **留空，由 Lam 在线填写** |
| 联系电话 / 电子邮箱 | `[LAM TỰ ĐIỀN]` | **留空，由 Lam 在线填写** |

### 三、权利说明

| 申请表字段 | 建议填写内容 | 备注 |
|---|---|---|
| 权利取得方式 | `原始取得` | 独立原创开发 |
| 权利范围 | `全部权利` | 《计算机软件保护条例》第八条全部权利 |
| 鉴别材料交存方式 | `一般交存` | 源程序前30页+后30页（共60页）；用户操作说明书全本（11页，不足60页提交全本） |

### 四、软件技术特点（可直接用于在线填报）

| 申请表字段 | 建议填写内容（中文） |
|---|---|
| 开发的硬件环境 | `x86_64 通用计算服务器/个人计算机（CPU 4核及以上、内存 8GB 及以上、磁盘 50GB 及以上）` |
| 运行的硬件环境 | `服务端：x86_64/ARM64 云服务器（CPU 2核及以上、内存 2GB 及以上、磁盘 20GB 及以上）；客户端：支持现代浏览器的桌面/移动终端及智能手机` |
| 开发该软件的操作系统 | `Linux (Ubuntu 22.04/24.04) / Windows / macOS` |
| 软件开发环境 / 开发工具 | `Python 3.12、Node.js 22、Vite 8.3.8、Taro 4.3.3、TypeScript 5.9、Alembic、Git` |
| 该软件的运行平台 / 操作系统 | `服务端：Linux；客户端：Web 浏览器（Chrome/Edge/Firefox/Safari）及微信小程序（iOS/Android）` |
| 软件运行支撑环境 / 支持软件 | `FastAPI、Uvicorn、PostgreSQL 16（含 pgvector 扩展）、Redis 7、React 18、S3 兼容对象存储` |
| 编程语言 | `Python; TypeScript; JavaScript; CSS` |
| 源程序量（行数） | `29865`（注：核心代码 `.py/.ts/.tsx` 非空行数；若含样式与迁移脚本总计 39661 行，建议填 `29865` 与源程序 PDF 统计口径一致） |
| 开发目的 | `面向家庭日常饮食、库存与财务协作场景，提供“拍一张小票同步更新冰箱库存与家庭账本”的一体化管理工具，减少临期食材浪费并提升家庭记账效率。` |
| 面向领域 / 行业 | `家庭生活服务 / 个人与家庭财务及库存管理` |
| 软件的主要功能 | `1. 账号认证与家庭协作：支持Web端邮箱密码登录（argon2id哈希+限流保护）与微信小程序登录，支持多成员家庭数据隔离共享。2. 小票智能识别与2%对账核对：上传小票照片后经Redis异步队列调用OCR与大模型抽取商品明细与金额，偏差超2%自动拦截待人工核对，确认后单一事务同步入库并记账。3. 智能冰箱与临期一键追踪：按冷藏/冷冻/常温分区管理保质期，支持临期食材一键“已用完”或“再放三天”。4. 多币种家庭账本与月度统计：支持手动记账与14种货币独立汇总统计，不混算不换算。5. 社区菜谱与购物清单：支持按临期食材检索菜谱、点赞收藏并一键生成家庭购物清单。6. 家电保养与站内通知：记录设备保养周期与日志并关联支出，跨端同步未读提醒。7. 系统管理后台：提供白名单鉴权下的运营总览、用户启停、菜谱发布、系统监控与只追加审计日志。` |
| 软件的技术特点 | `采用前后端分离与多端协同架构（FastAPI + React/Vite Web + Taro微信小程序），使用PostgreSQL+pgvector存储结构化与向量数据，Redis驱动异步票据识别流水线并具备请求幂等键防重机制；独创2%小票财务对账校验与并发防覆盖机制（base_line_ids）；全站静态资源与系统字体自托管、无外部CDN依赖，支持深浅双主题无闪烁切换与中/越/英三语界面。` |

### 五、申请办理方式与签章

| 申请表字段 | 填写状态 |
|---|---|
| 申请办理方式 | `[LAM XÁC NHẬN]`（自行办理 / 委托代理） |
| 申请确认签章页 | `[LAM TỰ IN, KÝ TƯƠI VÀ SCAN PDF]` — 系统在线填报后下载打印，**本人手写签字**（不可电子签名），清晰扫描为 PDF 上传 |
