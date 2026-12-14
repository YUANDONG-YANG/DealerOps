# DealerOps development design

Updated: 2026-12-07. Current .NET 10 / React implementation design, replacing the former skeleton plan, fixed nine-table scope and Java instructions. Business flows: [00](00-Current-Development-Design.md); requirements: [21](21-Feature-Extensions.md); HTTP: [14](14-Backend-API-Contract.md) and [OpenAPI](../dealer-platform/openapi.yaml); tenancy: [15](15-Data-Auth-and-Gateway.md); frontend: [13](13-Frontend-Engineering.md).

## 1. Runtime boundaries

| Component | Owns | Does not own |
|---|---|---|
| React SPA | Routing, form state, API clients, feedback, blobs | Authoritative authorization, persistence, internal credentials |
| DealerOps.Gateway | Only browser API entry, JWT, routing, CORS, limits, health | Business transactions or database access |
| DealerOps.Core | Identity, tenancy, validation, business transitions, EF Core, audit, AI orchestration | Provider execution in browser code |
| DealerOps.AiService | Provider integration and internal AI endpoints | Application database or business writes |
| DealerOps.Logging | Shared structured logging and correlation | Business authorization |

Use configured origins, ports, tokens and provider settings. Core's existing `IAiGatewayClient` uses the configured `AiService:BaseUrl` destination despite its historical name; do not impose the obsolete fixed Core-to-Gateway topology. Internal endpoints remain server-only. Start services using the repository workflow and readiness checks.

## 2. Module ownership and callers

Core paths are relative to `backend/dotnet/DealerOps.Core`; frontend names are under `frontend/react/src`. Extend these owners before adding abstractions.

| Module | Core owner | Frontend caller | Contract |
|---|---|---|---|
| Identity/profile | `Dealer/AuthService`, security/tenant middleware | Login/Register/Profile pages, auth clients, session store | 14 sections 1-2; 15 section 8 |
| Dealer administration | `Dealer/DealerAdminService`, `DealerAttachmentService` | `AdminPage`, `api/admin.ts`, `DealerAttachmentsField` | 14 section 3; 21 section 7.1 |
| Team/membership | `MembershipService`, `JoinRequestService`, `MemberDirectoryService`, notifications | `TeamPage`, admin/member clients | 14 sections 3.6-3.8, 5.6-5.8 |
| Own inventory/catalog | `Vehicle/VehicleService`, `Catalog/VehicleCatalogService` | `DmsPage`, vehicle/catalog clients | 14 section 4 |
| Shared inventory | `Vehicle/SharedInventoryService`, `Photo/VehiclePhotoService` | `SharedInventoryView`, `VehicleViewDialog`, `VehicleThumb` | 14 section 4.3d; 15 section 2.7 |
| Photos | `Photo/VehiclePhotoService`, `PhotoEnhancer` | DMS photo controls, `api/photos.ts` | 14 section 4.8 |
| Customers/export/links | `Customer/CustomerService` | `CrmPage`, `api/customers.ts` | 14 sections 5.1-5.4, 6 |
| Customer ID files | `Customer/CustomerAttachmentService`, `Photo/AttachmentContentType` | `CustomerAttachmentsField`, customer client | 14 section 5.4b |
| Leads | `Lead/LeadService`, customer/member services | `LeadsPage`, CRM navigation, lead client | 14 section 5.5 |
| Work orders | `WorkOrder/WorkOrderService`, `VehicleService.AddRepairCost` | DMS work-order controls | 14 section 4.7 |
| Sales/payments | `VehicleService`, `Payment/VehiclePaymentService` | DMS controls, `BillOfSalePage` | 14 sections 4.5, 4.3c |
| Ads/rules | `Listing/ListingService`, `Compliance/ComplianceCheckService`, `ComplianceRuleService` | `AdsPage`, `AdWorkspace`, `ComplianceRulesPanel` | 14 sections 3.9, 7-8 |
| Buyer site/share | `BuyerSite/BuyerSiteService`, `VehicleShareService` | `ShopPage`, DMS share controls, buyer client | 14 sections 4.9, 12a |
| Community | `Community/CommunityService`, AI client | `CommunityPage`, `api/community.ts` | 14 section 12b |
| Reports | Vehicle, lead and work-order services | `DashboardPage`, `SalesFunnelPage` | 14 sections 4.3b, 4.7, 5.5 |
| Audit/assistant | `Audit/AuditService`, `Assistant/AssistantService` | Audit components, floating assistant | 14 sections 9-10 |

## 3. Persistence and authorization

Resolve tenant identity from active membership, never client `dealerId`. Application role and dealership role are distinct. Guard each operation and check parent/child ownership; EF query filters are a safety layer, not the entire authorization design. Foreign-tenant/deleted records on ordinary business routes return 404.

Shared inventory explicitly bypasses tenant filtering only within its owning read service: verify caller role/active dealership, exclude own/deleted/inactive targets, project the restricted DTO, verify photo parent ownership and omit uploader identity. Public inventory has a separate projection. Community has no tenant filter but exposes no dealership business records. Admin access never becomes a private business-data bypass.

`Data/AppDbContext.cs`, entities and existing idempotent startup updates in `Program.cs` own the schema. Keep fresh-database and upgrade definitions aligned. Do not edit retired Java Flyway history, add another database or introduce an unrelated migration framework.

## 4. Commands, transactions and concurrency

Controllers bind requests and return the existing envelope/status. Services own guards, validation, transitions and audit. Reuse DTO validation, money, paging/sort and exception helpers. Page responses use `items`, `page`, `size`, `totalElements`, with zero-based pages; the historical `total` spelling is obsolete.

| Operation | Required invariant | Recovery |
|---|---|---|
| Versioned edit/sale | Compare submitted version; persist related changes and audit together | `VERSION_CONFLICT`: reload, never blind overwrite |
| Customer-vehicle link | One active link per vehicle, enforced by database uniqueness | `VEHICLE_ALREADY_LINKED`; precheck alone is insufficient |
| Lead with new customer | Customer, lead, initial note and audit commit together | Roll back the combined operation |
| Work order Done | Final state, repair-cost increment, versions and audits commit together | Duplicate completion cannot increment cost again |
| Sell | Vehicle service owns related business effects | Open work or existing sale rejects; no client-orchestrated multi-write substitute |
| Customer ID upload | At most three active files across concurrent requests; file/audit commit together | Lock customer row inside transaction before authoritative count; excess is `400 VALIDATION` on `file` |
| Parent create plus files | JSON parent save is separate from multipart uploads | Parent remains saved; retry failed files against its existing id |
| Buyer inquiry | Customer selection/create, opportunity reuse/create, note and applicable notification are coordinated | Repeated inquiry must not blindly create another open opportunity |

For customer IDs, validate bytes/type before acquiring the parent lock. Under MySQL repeatable-read, acquire the lock before the transaction's count snapshot; an earlier count may remain stale after waiting. Revalidate active parent/tenant eligibility before insertion. Every upload path uses the same database serialization discipline across service instances. A process-local mutex is insufficient. Actual concurrent-request regression coverage is required before declaring this verified.

Audit shares the write's unit of work; never commit a business write and then attempt audit separately. Preserve caller-owned transactions for composed operations. Do not automatically retry non-idempotent customer/payment/upload commands.

## 5. Module-specific decisions

### Admin and custom rules

Keep `AdminDealerResponse` separate from owner/public DTOs. Normalize registration data in the dealer service; database uniqueness backs the dealer-number precheck. Preserve legacy null fields until populated. Notes audit only a flag, stripped from dealer activity; dealer attachment audit remains platform-only.

AD-18 uses `compliance_custom_rule` and `ComplianceRuleService.CustomFindings` after the built-in engine. Match literal case-insensitive phrases, never executable expressions. Preserve BLOCK/REVIEW semantics and existing rule-version invalidation. Ready/export protection is server-side, not only a disabled button.

### Inventory and photos

`VehicleService` owns stock/sale transitions and repair-cost changes. `SharedInventoryService` owns cross-dealer reads. Resolve cover ids for a page in one query and project metadata without loading image blobs. Own/shared endpoints use separate DTOs and authorization; a valid photo id alone never grants access.

### CRM and files

CSV exports all active customers and links, not a page; centralize quoting/formula protection and audit only counts. Customer IDs reuse content detection but keep separate size/count limits, owner-only read/delete rules and filename-free audit policy. Dealer attachments must not confer admin privileges or their audit policy on customer IDs.

### Ads, public site and share

An absent listing is a virtual draft until saved. Persist check context/versions, retain history and derive stale status. Hard blocks skip AI; failed AI cannot pass. Public inventory/share reuse eligibility and restricted projections. Encode HTML and JavaScript contexts separately in preview pages. Browser share completion is not evidence of external publication.

### Community and assistant

Keep fallback policies at their owning services: ad AI failure prevents pass, community AI failure permits moderation fallback, assistant failure preserves retrieval cards. Validate topic/channel/parent before storing; snapshot display identity, flatten threads and hide deleted parents. Never log message bodies or send ID documents to AI.

### Reports and audit

Reuse aggregate services rather than a reporting database. Separate sales periods, current funnel, stage history and work-order settlement. Audit projections redact admin-private fields and enforce role scope. Log ids/field names at Information for successful writes, Warning for rejections/external failures and Debug for reads/fallbacks; never log secrets or personal values.

## 6. Frontend state and recovery

Router/session store own access and navigation; existing API clients own HTTP. Pages own local drafts and errors, reusing tables, drawers, dialogs and page states.

Associate every async result with its selected record/request generation. Ignore responses after unmount/selection change. Upload/delete must invalidate earlier list loads or serialize/reload so old snapshots cannot remove a new item or restore a deleted item. Clear private metadata after permission changes. Parent-save and file-upload outcomes are separate; retry using the saved parent id.

Reset pagination on filter/sort changes, with stable server ordering. Loading/empty/error/forbidden are distinct. Preserve unsaved drafts after recoverable failure. Release blob URLs and polling timers on owner-view cleanup. Concrete module flows are in 13.

## 7. December coverage

[21 section 12](21-Feature-Extensions.md#12-december-2026-design-coverage) maps every December addition: SHOP-06 through SHOP-10, COMM-01 through COMM-12 (including deferred subfeatures), DLR-01 through DLR-07, AD-18, DMS-21 through DMS-23, CRM-17 through CRM-18, the 2026-12-09 owner feedback CRM-19, CRM-20 and DMS-24 through DMS-26 ([21 section 13](21-Feature-Extensions.md#13-customer-status-sale-tax-returns-and-shared-inventory-access-owner-feedback-2026-12-09)), and the 2026-12-14 dealer feedback SHOP-11 and DMS-27 through DMS-30 ([21 section 14](21-Feature-Extensions.md#14-buyer-site-search-sales-report-range-and-printing-vehicle-sheet-and-invoice-dealer-feedback-2026-12-14)). Keep exact payloads/limits in canonical contract sections rather than inventing parallel DTO definitions.

## 8. Verification and handoff

Follow [AGENTS.md](../AGENTS.md): API/UI Playwright coverage in the same feature change, private e2e stack, affected .NET 10/React builds and manual user-flow checks. Do not add separate unit/integration projects unless requested.

Verify both ends of cross-module effects: work completion/sale, link/unlink, rule mutation/stale export, inquiry/lead/notification, upload/owner read. Cover wrong role/tenant, deleted parent, version conflict, concurrent limit and delayed responses where applicable. Global rule specs run in the platform project after ordinary tests.

Report commands/results and missing verification honestly. Design updates do not establish client acceptance. Preserve user configuration and unrelated changes. Commit with the configured repository identity without agent attribution.
