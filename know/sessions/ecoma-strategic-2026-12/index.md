# Engagement: Ecoma strategic domain design (2026-12)

Pilot bốn Skill domain engineering (`strategic-domain-design`,
`tactical-domain-design`, `knowledge-engine`, `domain-foundation`) do Domain
Expert (user) kể chuyện nghiệp vụ qua 6 business stories và ratify kết quả.
Baseline discovery gốc nằm ngoài git (thư mục tmp bị gitignore) nên journal
này tự chứa các kết luận đã chốt — không tham chiếu ra ngoài.

## Decision rights

Domain Expert là người duyệt cuối mọi ranh giới và phân loại. Các quyết định
phân tích do analyst chốt theo ủy quyền, đều ghi trong decision log của
engagement và đã được expert ratify hàng loạt (trừ ghi chú ngược lại dưới
đây).

## Domain vision (expert confirmed)

> Ecoma là thị trường hai phía cho API LLM và năng lực GPU, vận hành với tư
> cách Merchant of Record. Nơi Ecoma đặt mô hình hóa sâu và đầu tư mạnh nhất
> là bốn năng lực core: tổ chức thị trường, quan hệ cung ứng, nền tảng LLM và
> nền tảng GPU. Vận hành tài chính ba bên là năng lực supporting: cần thiết
> và tự xây theo cơ chế riêng của marketplace (nhiều loại phí, T+30, chuyển
> đổi earning→usage) nhưng không tạo lợi thế cạnh tranh — đối thủ làm tốt
> hơn khiến mình mất margin, không mất khách. Các năng lực supporting được
> xây riêng nhưng không khác biệt hóa; các năng lực generic được xây theo mẫu
> hình tiêu chuẩn hiện có và nhận mức đầu tư kỹ thuật và ưu tiên thấp hơn
> core.

Tier là mức đầu tư mô hình hóa và ưu tiên, KHÔNG phải build-vs-buy; tiêu chí
phân tier là market impact, không phải bí mật quy tắc (expert: financial sẽ
không bao giờ có quy tắc đối thủ khó copy).

## Subdomain classification (vector 13/13, expert ratified)

- **Core (4)**: Marketplace, Provider Management, LLM, GPU.
- **Supporting (5)**: Financial (invariants tiền bắt buộc bất kể tier),
  Consumer Management, Dispute Resolution, Trust & Compliance, Service
  Operations (**candidate — chưa đăng ký**, xem Open items).
- **Generic (4)**: IAM, Consent, Communication, Audit.

## Key boundary decisions (evidence: expert stories)

- **Account = IAM Identity**: shared authn identity; email ↔ ≤1 Account;
  suspension đảo ngược được, cascade freeze chủ thể owned + revoke
  session/token/credential tức thời; email change giữ nguyên identity/history;
  audit tham chiếu Account. Balance account thuộc Balance Management, gắn theo
  ORG. Máy (workload/agent) KHÔNG phải chủ thể hạng nhất — chỉ hành động qua
  OAuth2 scope/API key scoped của chủ thể.
- **IAM Organization** dùng một model chung cho Consumer ORG và Provider ORG
  (membership owner/member + permission); Workspace + Workspace Quota cấp dưới
  ORG; invitation cố định theo email đích.
- **LLM (6 context)**: LLM Supply (upstream endpoint pair url/apikey, protocol
  compat, RPM/TPM/Concurrent limits, selection algorithm, health
  healthy/degraded/down) → LLM Listing (display model name + upstream mapping,
  PPR/PPT, peak/off-peak, minimum fee, capabilities) → Inference Access
  (entitlement, concurrency theo balance threshold, quota
  org/workspace/api key); Model Routing consumer-managed (alias + candidate
  list + strategy priority/round_robin/weighted/lowest customer price);
  Usage Measurement (LLM) = provider-reported, platform validate;
  Usage Rating (LLM) áp giá offer.
- **GPU (7 context)**: Compute Supply (host/device/agent/metrics/offerable,
  machine spec là attribute) → Compute Listing (draft→approved→published) →
  Compute Rental (Instance Mode on-demand/interruptible, giá đa thành phần
  versioned + Price Snapshot giữ đến hết hạn); Resource Provisioning +
  Instance Lifecycle (preempt handling; depletion: balance $0 → stop + delete,
  không phát sinh nợ); Usage Measurement (GPU) = platform-side agent là căn
  cứ chốt tiền DUY NHẤT; Usage Rating (GPU) theo thành phần giá.
  Phase 1: persistent instance thôi; serverless/reserved/container-job out of
  scope. First-party supply đi qua CÙNG contexts, cùng quy tắc.
- **Usage trust asymmetry** (LLM provider-reported vs GPU agent-side) là nền
  của homonym có chủ ý Usage Measurement/Usage Rating ×2.
- **Financial (8 context)**: Pricing (fee type catalog, fee schedule, waiver
  rules) → Settlement (Earning = Revenue − fee, trừ một lần tại settlement) →
  Balance Management (Usage non-withdrawable / Earning / Payable T+30;
  conversion Earning→Usage 1:1 bất cứ lúc nào, cross-ORG role-gated, từ bỏ
  quyền rút; refund chỉ về balance; bank payout phải khớp KYC); Ledger
  (double-entry), Payment, Provider Payout (T+30), Financial Reconciliation;
  Incentive Program (candidate, có thể gộp vào Pricing).
- **Consumer Management** = 1 context Consumer Relationship (lifecycle của
  quan hệ = state model của quan hệ).
- **Moderation lifecycle**: mọi thay đổi upstream/listing/offer qua kiểm duyệt
  Ecoma, versioned pending-change không ảnh hưởng bản active.

## Intentional homonyms (names kept, definitions per context)

Usage (LLM/GPU), Evidence (Audit / Consent / Dispute case-scoped), Offer
(LLM Listing vs GPU Compute Listing), Listing (vị thế thị trường vs offer GPU
đã publish), Policy Version (Consent vs Compliance), Relationship Status
(provider vs consumer).

## Context map

46 cạnh + 3 DMFM flow (offer publication; money: usage → rating → settlement
→ earning → convert hoặc T+30 → payout; consumer spend). Pattern per cạnh:
OHS+PL cho IAM cung org/membership/role; PL cho published offer terms;
ACL tại biên Financial (dịch Rated Charge, homonym Usage không rò rỉ);
customer-supplier cho phần còn lại; separate-ways tường minh cho Provider
Performance (chưa có consumer) và cá nhân hóa Discovery.

## Knowledge registration (2026-12-11)

246 proposals qua `know propose` (author `agent`, envelope `status: proposed`,
`approval: null`): domain-vision 1, subdomain 12 (trừ Service Operations),
bounded-context 51, term 118 (mỗi context ≥1 term), context-relationship 64
(owned by downstream; toàn bộ cạnh concrete của context map trừ cạnh Service
Operations; fan-out IAM→mọi context chỉ đăng ký 2 cặp có consumption fact +
1 artifact đại diện cho audit fan-out). `know validate` sạch 0 findings.

**Promotion (user phê duyệt toàn bộ 246)**: mọi proposal được copy vào
`know/artifacts/<context>/` với `status: approved` + `provenance.approval`
(approvedBy John Martin, approvedAt 2026-12-11), proposal files xoá hết.
`validate`: 246 canonical / 0 proposals / 0 findings. `graph`: 0 unresolved,
0 duplicates, 0 findings — byKind khớp đúng phân bổ trên.

**Baseline `strategic-2026-12`**: `baseline create --by "John Martin"` +
`baseline adopt --by "John Martin"`; `baseline verify --adopted` ok true
(0 added / removed / changed, 0 stale evidence). Đây là reference chủ động cho
CI gate (`validate` + `impact --fail-on-impact` + `baseline verify --adopted`).

## Open items

- **Service Operations** (subdomain supporting-candidate): chưa có story
  expert cho fulfillment/incident — KHÔNG đăng ký artifact; đăng ký khi expert
  kể story hoặc xác nhận giữ làm assumption.
- Incentive Program gộp vào Pricing nếu tactical thấy cùng cluster ngôn ngữ.
- Tên trạng thái moderation lifecycle (draft/active/inactive) và "2 lớp duyệt"
  là assumption nhỏ, chốt ở tactical.

## Next

Tactical pilot trên **Balance Management** (chọn qua đối kháng: evidence dày
nhất từ stories tiền, 0 open question, invariants bắt buộc; exercises đủ
aggregate boundary, TOCTOU conversion cross-ORG, domain events, logical
CQRS). Chạy sau khi strategic baseline được promote + adopt và expert xác
nhận.
