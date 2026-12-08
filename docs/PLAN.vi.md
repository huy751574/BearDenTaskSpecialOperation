# Bear Den Task Special Operation — kế hoạch framework

Một framework chạy **local** để dựng và vận hành một "công ty" gồm các agent: bạn khai báo công ty, phòng ban, vai trò; framework sinh ra agent + skill + tool, giao nhận task, chạy agent trong harness, ghi lại mọi thứ, và tự cải thiện có kiểm soát. Giao diện là **các thẻ (card)** trên trình duyệt, không có 3D.

Rút từ Bear Den Corporation: giữ những gì đã chứng minh là có ích, bỏ những gì gắn với trading và Cloudflare.

## 1. Nguyên tắc thiết kế

| Nguyên tắc | Lý do (bài học từ Bear Den) |
|---|---|
| Trạng thái là **file trong repo** (YAML / Markdown / JSONL), không cần database | Đọc được bằng mắt, git là lịch sử và là rollback |
| **Template + script**, không viết skill dài | Skill dài bị bỏ qua; một lệnh chạy được thì không sai được |
| Node.js thuần, **không cần `npm install`** | Cài là chạy; không có chuỗi phụ thuộc để lo |
| Agent chạy bằng **Claude Code** (`.claude/agents`, `.claude/skills`, chế độ headless) | Dùng đúng thứ đang dùng hằng ngày, không tự viết vòng lặp agent |
| Mỗi task viết code chạy trong **worktree riêng** | Không agent nào sửa đè lên việc của agent khác |
| Việc ra ngoài (push, deploy, gửi tin, xóa) cần **chủ duyệt** | Công tắc là của chủ; agent không tự bật |
| Tự cải thiện phải **đo được và hoàn tác được** | Không giữ một thay đổi prompt nào chưa qua replay |

## 2. Các chức năng tạo thành framework

### A. Mô hình công ty (corporation → office → role)
- `corp/company.yaml`: tên, sứ mệnh, mục tiêu, các công tắc của chủ.
- `corp/offices/<office>/office.yaml`: phòng ban, trưởng phòng, KPI, lệnh kiểm tra (gate) của phòng.
- `corp/offices/<office>/roles/<role>.yaml`: thẻ vai trò — nhiệm vụ, model, tool được dùng, skill, quyền (chỉ đọc / được sửa), báo cáo cho ai.
- **Quan hệ** khai báo ngay trong thẻ: `reports_to`, `hands_off_to`, `reviews`, `serves`, `escalates_to`.
- Công ty mẫu đi kèm: Owner Desk, PMO (điều phối), Engineering, QA & Review, Research, Ops, Learning Office.

### B. Sinh agent, skill, tool từ template
- `den add office <tên>`, `den add role <office>/<tên>`, `den add skill <tên>`, `den add tool <tên>`: tạo file từ `templates/`.
- `den build`: từ các thẻ vai trò sinh ra `.claude/agents/*.md` (model, tool, mô tả, quan hệ) và chỉ mục skill. Thẻ là nguồn gốc; file agent là sản phẩm sinh ra.
- Skill = một `SKILL.md` ngắn (khi nào dùng, lệnh nào chạy) + script trong `tools/`.
- Định tuyến model theo loại việc: lập kế hoạch → Opus, thực thi → Sonnet, tra cứu → Haiku (đổi được trong `company.yaml`).

### C. Giao nhận task
- Mỗi task là một file `tasks/T-0001.md` có phần đầu (trạng thái, người giao, người nhận, phòng, ưu tiên, phụ thuộc) và **brief theo mẫu**: mục tiêu, thế nào là xong, file liên quan, điều đã loại trừ, giới hạn.
- Vòng đời: `inbox → assigned → doing → review → done`, cùng `blocked` và `escalated` (lên chủ).
- Lệnh: `den task new | assign | start | handoff | review | block | done`. Mỗi lần chuyển trạng thái ghi một dòng vào sổ.
- **Handoff** có mẫu riêng (đã làm gì, còn gì, bằng chứng) để người nhận không phải dò lại.
- Review độc lập: vai trò review chỉ đọc, không tự sửa việc mình review.

### D. Tracking
- `ledger/events.jsonl`: sổ chỉ ghi thêm — mọi sự kiện (task, lần chạy agent, gate, quyết định, thay đổi prompt).
- `ledger/decisions.md`: quyết định của chủ, có ngày, để agent không hỏi lại.
- **Scorecard** theo agent và theo phòng: số task xong, tỉ lệ bị review trả về, số lần làm lại, thời gian, chi phí token.
- `den status`, `den report --daily`: tóm tắt từ sổ, không cần agent.

### E. Harness (chạy agent có kiểm soát)
- `den run <task>`: tạo worktree, gọi Claude Code headless với đúng agent / model / tool được phép, nạp brief, giới hạn ngân sách và thời gian, lưu transcript vào `runs/`.
- **Gate**: sau mỗi lần chạy, harness tự chạy các lệnh kiểm tra của phòng (test, typecheck, lint…). Agent nói "xong" không được tính; gate xanh mới được tính.
- `den run --batch`: chạy nhiều task độc lập song song, mỗi task một worktree.
- **Eval**: `evals/<bộ>/case-*.yaml` (đầu vào + tiêu chí chấm) để chạy lại một vai trò trên các ca cố định và so điểm.
- Chốt chặn: lệnh nguy hiểm (push, deploy, xóa, đọc file bí mật) bị từ chối ở tầng harness bằng hook, không dựa vào lời dặn trong prompt.

### F. Tự cải thiện
- Sau mỗi task: **after-action** theo mẫu (dự kiến gì, xảy ra gì, bài học).
- Bài học thành **thẻ ghi nhớ** (`memory/<role>/*.md`, một sự kiện một file, có lý do và cách áp dụng); `den build` nạp các thẻ liên quan vào agent.
- **Đề xuất thay đổi** (prompt của vai trò, skill, gate) là một file trong `proposals/`: nêu vấn đề, thay đổi, cách đo.
- `den improve test <proposal>`: chạy bộ eval trước và sau, so điểm. Chỉ giữ khi tốt hơn; mọi thay đổi là một commit nên hoàn tác được.
- Giới hạn cứng: agent không được tự nới quyền, tự đổi gate, hay sửa công tắc của chủ. Những thứ đó chỉ đi qua đề xuất và chủ duyệt.
- Learning Office định kỳ gộp thẻ trùng, sửa thẻ cũ, không xóa bài học để lấy chỗ.

### G. Giao diện thẻ (không 3D)
- `den ui`: mở `http://localhost:<port>`, một trang tĩnh đọc `ui/data.json` do `den build` sinh ra.
- **Thẻ công ty**: sứ mệnh, mục tiêu, công tắc, số liệu tổng.
- **Thẻ phòng ban**: trưởng phòng, thành viên, KPI, task đang mở.
- **Thẻ agent**: vai trò, model, skill, tool, đang làm task nào, scorecard.
- **Thẻ task**: bảng kanban theo trạng thái; bấm vào xem brief, handoff, gate, transcript.
- **Quan hệ**: chế độ xem sơ đồ nối các thẻ (báo cáo cho ai, giao cho ai, review ai).
- **Dòng thời gian**: sổ sự kiện, lọc theo phòng / agent / task.
- Giai đoạn đầu chỉ xem; thao tác (giao task, duyệt) vẫn qua lệnh `den` hoặc nói với Claude.

### H. Cài đặt
- `install.ps1` (Windows) và `install.sh`: kiểm tra Node, git, Claude Code; đăng ký lệnh `den`; `den init` dựng công ty mẫu; `den doctor` kiểm tra lại.

## 3. Cấu trúc thư mục

```
BearDenTaskSpecialOperation/
  den.mjs                 # CLI, không phụ thuộc ngoài
  install.ps1  install.sh
  corp/                   # company.yaml, offices/<office>/{office.yaml, roles/*.yaml}
  templates/              # office, role, skill, tool, task-brief, handoff, after-action, proposal, eval-case
  tools/                  # script dùng chung: task, ledger, gate, worktree, run, eval, build, ui
  tasks/   ledger/   runs/   memory/   proposals/   evals/
  ui/                     # index.html + app.js + style.css (trang thẻ)
  .claude/agents/  .claude/skills/  .claude/settings.json   # sinh ra bởi `den build`
  tests/                  # node --test cho CLI và các tool
  docs/                   # hướng dẫn ngắn: bắt đầu, thêm phòng ban, viết skill, tự cải thiện
```

## 4. Lộ trình xây dựng

| Đợt | Nội dung | Xong khi |
|---|---|---|
| 1 | Khung repo, CLI `den`, template, mô hình công ty, `den add`, `den build`, công ty mẫu | Thêm một phòng mới bằng một lệnh và thấy agent của nó trong `.claude/agents` |
| 2 | Task, handoff, sổ sự kiện, `den status` | Một task đi hết vòng đời, mọi bước có trong sổ |
| 3 | Giao diện thẻ: công ty, phòng, agent, kanban, quan hệ, dòng thời gian | Mở trình duyệt thấy đúng trạng thái của đợt 1–2 |
| 4 | Harness: `den run`, worktree, gate, hook chặn, transcript, ngân sách | Một task thật do agent làm, gate xanh, có transcript |
| 5 | Tự cải thiện: after-action, thẻ ghi nhớ, đề xuất, eval trước/sau, scorecard | Một đề xuất được đo và giữ hoặc bỏ dựa trên điểm |
| 6 | Cài đặt, `den doctor`, tài liệu, test | Máy sạch cài và chạy được theo README |

Mỗi đợt là một nhóm commit, có test, chạy được độc lập.

## 5. Đã quyết (09/12/2026)

1. Tiếng Anh cho code, template, tài liệu và giao diện.
2. Làm xong toàn bộ rồi push một lần.
3. Giữ 7 phòng mẫu.
4. Giao diện bấm được: mọi nút chạy cùng hành động với lệnh `den`.
5. Tự cải thiện: không phình to (ngân sách kích thước, trần thẻ ghi nhớ), cải thiện được chính mình hoặc qua agent khác, không ai tự duyệt đề xuất của mình.
