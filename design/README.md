# DealerOps design guide

Updated: 2026-12-07. Active implementation: .NET 10 / ASP.NET Core, React 19 / TypeScript, and one MySQL database.

## Reading order and ownership

| Question | Canonical document |
|---|---|
| Approved scope and amendments | [Scope baseline](SCOPE-BASELINE.md) and [feature extensions](21-Feature-Extensions.md) |
| Business processes for each module | [Business flows](00-Current-Development-Design.md) |
| Service ownership and transactions | [Development design](DEVELOPMENT-DESIGN.md) |
| Pages, requests and UI states | [Frontend engineering](13-Frontend-Engineering.md) and [UI conventions](12-Frontend-UI-Conventions.md) |
| HTTP routes, DTOs and errors | [API contract](14-Backend-API-Contract.md) and [OpenAPI](../dealer-platform/openapi.yaml) |
| Identity, tenancy and gateway access | [Data and authentication](15-Data-Auth-and-Gateway.md) |
| Correctness and acceptance | [Acceptance](16-Acceptance-and-Test.md), [ad fixtures](17-Ad-Check-Fixtures.md), [Playwright guide](../playwright/README.md) |
| Requirement traceability | [Traceability matrix](../requirements/analysis/Traceability-Matrix.md), [December requests](../requirements/iteration-3/README.md), [December design coverage](21-Feature-Extensions.md#12-december-2026-design-coverage) |
| Runtime and deployment | [Technology stack](TECHNOLOGY-STACK.md), [repository README](../README.md), [backend README](../backend/dotnet/README.md), `deploy/` |
| Team responsibilities | [Team](TEAM.md) |

Approved amendments supersede the original baseline where explicitly recorded. HTTP details belong in 14 and OpenAPI; domain requirements belong in 21; process and implementation documents explain those decisions rather than invent alternatives. A code/design mismatch is a review finding, not permission to silently change the requirement.

## Current product boundary

The product includes inventory, CRM, leads, vehicle reconditioning, sale and payment records, ad compliance, photos, reports, a public buyer site and inquiries, identity and team administration, audit, and a read-only assistant. December additions include social sharing, community, admin registration details and files, phone search, custom ad rules, shared inventory, vehicle viewing and thumbnails, customer export and ID documents.

Ordinary dealership routes remain tenant-isolated. Shared inventory is an explicit Owner/Manager read-only exception using restricted DTOs. Public buyer routes and community have separate disclosure and authorization rules. Platform administration does not grant access to private vehicle/customer/ad APIs.

Still excluded: OEM portal, garage billing, sales-order processing, payment-provider integration, CSV import, automatic social posting, realtime community transport, Service Bus and a second application database. Recording a vehicle payment does not charge a card. Community editing, reporting, suspension and recorded terms acceptance remain deferred in 21 section 10.

## Delivery and verification

Follow [AGENTS.md](../AGENTS.md): feature changes include API/UI Playwright coverage, affected builds and focused checks against the private e2e stack. Do not add separate .NET or React test projects unless requested. Documentation-only edits require consistency/link checks; they do not establish runtime acceptance. Distinguish implemented, locally verified, deployed and client-accepted status.

Preserve user configuration. Never put credentials or machine-specific paths in design documents. Browser requests go only through Gateway; service origins and provider settings use existing configuration.

## Historical material

`archive/01` through `archive/06` are withdrawn. `IMPLEMENTATION-BRIEF.md`, the `AI-CODING-*` task lists, `AI-PROTOCOL-AND-RULES.md`, and engineering documents 18-20 contain historical planning or legacy implementation material. They do not override current documents or repository instructions. Do not implement former Java/Vue packaging, the fixed nine-table limit, obsolete feature exclusions or test-authoring restrictions.

Architecture and project history remain in [07](07-Azure-Microservices-Architecture.md), [08](08-DevOps-and-Implementation.md), [09](09-AI-Agent-Integration.md), [10](10-Web-AI-Assistant.md), [11](11-Requirements-Governance-and-Agile.md) and [diagrams](diagrams/README.md). Use current service boundaries and business flows when older diagrams omit extensions.
