# 19 · Gateway and ai-service engineering design (legacy Java reference)

> **Deprecated:** This document describes the former Spring Cloud Gateway/Java implementation. The current services are .NET 10 / ASP.NET Core in `backend/dotnet/DealerOps.Gateway` and `backend/dotnet/DealerOps.AiService`; use those projects as the implementation source of truth.

- Status: **legacy reference only**
- **Routes, JWT, CORS, internal header, direct-access failure, why no standalone auth repo, why no Service Bus: follow [15](15-Data-Auth-and-Gateway.md).** This document does not set new principles; it only writes file-splittable config and adapter boundaries.
- **ai-manager integration follows [09](09-AI-Agent-Integration.md)** (in-process embed, `AiManager`, do not scan `com.gateway`, implement timeout yourself).
- **HTTP paths and JSON follow [14](14-Backend-API-Contract.md).** Public surface is only `/api/v1/**`; internal surface is only `/internal/v1/ad-check`, `/internal/v1/assistant` and `/internal/v1/community-check` (COMM-12, contract in 14 §11). This document invents no extra paths, no extra error codes, and no business tables.
- In-dealership assistant product flow follows [10](10-Web-AI-Assistant.md) (Vue → Gateway → core filter → internal assistant via Gateway). This document writes the ai-service-side adapter only.
- How fixtures produce "AI unavailable" follows [17](17-Ad-Check-Fixtures.md) **FX-12**.
- **Does not cover** `dealer-core` package structure, entities, Flyway, or rule-engine implementation (left to 18). **Does not change** BRIEF / README / `13`–`17` / SCOPE / SQL.

Coding repos: `dealer-gateway`, `ai-service` (if files are not yet split as here, create the directories below).

---

## 0. Conflict order and this document's boundary

| Question | Where |
|---|---|
| Can the browser hit 8081/8082, who configures CORS, what the internal header is called, JWT claims | **15** |
| JSON for `/api/v1/**` and `/internal/v1/**`, 502 `AI_UNAVAILABLE` | **14** |
| `AiManager` API, commit, Gateway components that must not be exposed | **09** |
| Fixed OMVIC checklist pseudocode | **15 §6** (runs in **core**; this document does not rewrite it) |
| Fixture bodies and FX-12 | **17** |
| Gateway `application.yaml` fragments, where JWT filters hang, ai-service adapter directories and timeouts | **this document** |

Forbidden: a fifth auth repo / a standalone container for the GitHub component; Service Bus / a vector store / a homegrown model SDK; treating `com.gateway` or the library `/api/ai/**` as a public API; treating `ai-manager` as a fifth microservice.

---

## 1. dealer-gateway

### 1.1 Stack and suggested directory

**Spring Cloud Gateway**, **Java 21** (matches 07 / 15 §12; the three Java repos share one version — do not mix gateway 21 and ai-service 17). No MySQL, no model SDK, no business writes.

```
backend/java/dealer-gateway/
  pom.xml
  src/main/resources/application.yaml
  src/main/java/ca/sait/dealerops/gateway/
    GatewayApplication.java
    config/
      SecurityConfig.java          # resource server: issuer/audience in 15 §8
      CorsConfig.java              # or yaml cors; web origin only
    filter/
      InternalRouteFilter.java     # /internal/** without the exact X-Dealer-Internal → 404; that header on any other path → 404
```

Package name is yours; **do not** use the upstream library `com.gateway`. Responsibility ends here (15 §7): routing, user-JWT validation, blocking internal, rejecting a client-supplied `X-Dealer-Internal` outside `/internal/**`, forwarding `/api/v1` `Authorization`.

Environment variable names follow `dealer-platform/env.example`:

| Variable | Purpose |
|---|---|
| `GATEWAY_PORT` | listen **8080** |
| `CORE_URL` | upstream core (local `http://localhost:8081`; cloud the `dealerops-core` HTTPS origin) |
| `AI_URL` | upstream ai-service (local `http://localhost:8082`; cloud the `dealerops-ai` HTTPS origin) |
| `JWT_MODE` / `DEV_JWT_SECRET` | JWT signature validation; must match dealer-core (15 §8) |

The shared internal secret **`INTERNAL_TOKEN`** is ruled in **15 §7** (suggested KV name `INTERNAL-TOKEN`). The well-known default `dealer-internal` is accepted only when the Spring profile is `dev` or `local`. Any other profile must set a non-default `INTERNAL_TOKEN` shared by gateway, ai-service, and dealer-core; gateway and ai-service refuse to start on that default. Locally, set `SPRING_PROFILES_ACTIVE=dev` on gateway and ai-service only; the Azure stack sets no Spring profile. Web **does not read** it.

### 1.2 Route table (`application.yaml` level)

Browser-to-service HTTP enters this process only. `/api/v1/**` **must not** be forwarded to ai-service.

```yaml
server:
  port: ${GATEWAY_PORT:8080}

spring:
  cloud:
    gateway:
      # CORS is only CorsConfig's CorsWebFilter. Do not set globalcors or DedupeResponseHeader.
      httpclient:
        connect-timeout: 2000
        response-timeout: 18s
      routes:
        # Image Studio photos are binary: no CacheRequestBody (it decodes bodies as String, 256 KB cap).
        # Listed first so it wins over dealer-core-public (design/21-Feature-Extensions.md §6).
        - id: dealer-core-photos
          uri: ${CORE_URL}
          predicates:
            - Path=/api/v1/vehicles/*/photos,/api/v1/vehicles/*/photos/**
          metadata:
            connect-timeout: 2000
            response-timeout: 18000
        - id: dealer-core-public
          uri: ${CORE_URL}
          predicates:
            - Path=/api/v1/**
          metadata:
            connect-timeout: 2000
            response-timeout: 18000
          filters:
            # a client-supplied X-Dealer-Internal on a public path → 404 in InternalRouteFilter
            # (RemoveRequestHeader fails on read-only headers in SCG 4.1.5 + Spring 6.1.14)
            # forward user JWT as-is; do not strip Authorization
        - id: dealer-core-swagger
          uri: ${CORE_URL}
          predicates:
            - Path=/swagger-ui.html,/swagger-ui/**,/v3/api-docs,/v3/api-docs/**
          metadata:
            connect-timeout: 2000
            response-timeout: 5000
        - id: ai-service-internal
          uri: ${AI_URL}
          predicates:
            - Path=/internal/v1/**
            - Header=X-Dealer-Internal, \Q${INTERNAL_TOKEN:dealer-internal}\E   # literal match; base64 '+' is a regex quantifier
          metadata:
            connect-timeout: 2000
            response-timeout: 16000
          # core's AI WebClient sends only X-Dealer-Internal, never the user JWT (15 §7)
          filters:
            - CacheRequestBody=String
        - id: not-found
          uri: no://op
          predicates:
            - Path=/**
          filters:
            - SetStatus=404
```

Route metadata timeouts are finite: the AI route is connect 2s and response 16s; dealer-core `/api/v1/**` is connect 2s and response 18s; Swagger is connect 2s and response 5s. The httpclient backstop is connect 2s and response 18s.

**Extension API routing (verified against `backend/java/dealer-gateway/src/main/resources/application.yaml`):** every public browser API added for VIN decode, email/phone registration, pending-account administration, member options, leads, work orders, and vehicle photos is under `/api/v1/**` and is proxied to dealer-core. No per-feature route is needed for JSON APIs: `dealer-core-public` is the single catch-all for that namespace. The earlier `dealer-core-photos` route intentionally matches only `/api/v1/vehicles/*/photos` and descendants, runs before the catch-all, and omits `CacheRequestBody` so multipart uploads and image bytes are not buffered as log strings. Both routes stay behind the same Gateway JWT policy: only login/register and public VIN decode are anonymous; all new business data routes require a DealerOps JWT, with role and tenant checks enforced again by core. Never add direct browser routes to `CORE_URL` or send these APIs to ai-service.

**Browser calls to `/internal/v1/**` must fail (15 §7; missing one of the three will be torn apart in defense):**

1. Gateway predicate: no header `X-Dealer-Internal: <INTERNAL_TOKEN>` → **404** (do not use 401, which would acknowledge the path). Without the header the table above never enters `ai-service-internal` and falls through to 404.
2. core outbound adds that header itself; **do not** forward the user JWT to ai-service.
3. ai-service missing that header is also **404**. Direct 8082 still fails.

`Access-Control-Allow-Headers` **must not** list `X-Dealer-Internal` (15 §13). CORS is **only** on Gateway (and Vite for 5173); core / ai-service do not configure browser CORS.

**Swagger (classroom acceptance).** Anonymous Swagger and OpenAPI are available only when `dealerops.jwt.mode` is `dev` and every active Spring profile is local (`dev`, `local`, `test`, or `default`). Any other JWT mode or Spring profile denies `/swagger-ui.html`, `/swagger-ui/**`, `/v3/api-docs`, and `/v3/api-docs/**`. When that local case is open, the browser opens Swagger on the gateway, path `/swagger-ui/index.html`, with no Bearer token. `/api/v1/**` stays authenticated. Core `server.forward-headers-strategy=framework` reads the `X-Forwarded-Host` / `X-Forwarded-Proto` headers the gateway adds by default, which keeps the UI and the spec on the gateway host. The gateway does not use `PreserveHostHeader`: Azure App Service routes by `Host`, so forwarding the gateway's own host to `dealerops-core` is refused with a bare 400. The OpenAPI `servers` entry is `GATEWAY_PUBLIC_URL` (default `http://localhost:8080`, or the public gateway origin). Core's outbound AI client uses `AI_BASE_URL` directly (`http://127.0.0.1:8082` locally, the `dealerops-ai` HTTPS origin in Azure); it must never use the Gateway origin. The description is title `DealerOps Gateway API`, version `v1`, `API published <time>` (the dealer-core release time), and the gateway's anonymous `GET /actuator/release` lists the gateway, core and ai-service release times ([20-Observability.md](20-Observability.md) §5). Core port `8081` is not an acceptance URL.

The runtime OpenAPI document declares the `bearerAuth` HTTP security scheme globally, so Swagger UI provides an **Authorize** button for protected `/api/v1/**` operations. `POST /api/v1/auth/login` is explicitly anonymous; paste the token returned by that operation into Swagger's Authorize dialog before trying other business APIs. The internal `/internal/v1/**` AI routes remain core-only and are not user-token APIs.

Azure: allow only the web HTTPS origin (replace `localhost:5173`). Local preflight serves Vite only.

### 1.3 JWT (two roles)

Mapping is locked, same function as 15 §8.1; this document does not change the claim table:

- Role values: `Platform.Admin`, `Dealer.User`
- `iss` = `dealerops-core` (validated by the gateway), `aud` = `api://dealer-api` (override with `spring.security.oauth2.resourceserver.jwt.audiences`)
- `roles[]` is the sole RBAC source; `scp` is not a role; `groups` are ignored
- `Platform.Admin` and `Dealer.User` both present → **Admin wins**
- Cannot map → Gateway **401**; never reaches core business

Gateway and core **both** validate signatures. After Gateway validates, it must still forward **`Authorization: Bearer`** to core (core validates again in case 8081 is later opened by mistake).

SPA: one email/username/phone field + password form; dealer-core issues the token at `POST /api/v1/auth/login`. Gateway does not issue tokens.

The gateway and core decoders read `JWT_MODE` from the process environment, a JVM system property, or the command line. An unset `JWT_MODE` does not select local HMAC and does not accept the committed secret `dealer-dev-jwt-secret-change-me`; startup fails. Explicit `JWT_MODE=dev` still accepts that classroom secret when every active Spring profile is local (`dev`, `local`, `test`, `default`, or `classroom`), including when no profile is active. A custom `DEV_JWT_SECRET` shorter than 32 UTF-8 bytes fails startup and is not zero-padded. The exact classroom secret may still be padded to 32 bytes.

### 1.4 CORS only on Gateway

CORS is defined only in the gateway `CorsConfig` `CorsWebFilter`. `spring.cloud.gateway.globalcors` and `DedupeResponseHeader` are not used. The allowed origin is `CORS_ALLOWED_ORIGIN`, default `http://localhost:5173` (paired with `VITE_GATEWAY_URL=http://localhost:8080`).
Allowed headers: `Authorization`, `Content-Type`. Cookies are not this course's approach.

core:8081 / ai:8082: **do not** configure ACAO for 5173. This is part of "direct access fails", not optional.

### 1.4.1 Request tracing and local logs

Every gateway request receives an `X-Request-ID` when the client does not provide one. The gateway returns that ID to the client and forwards it to the downstream service. Gateway, core, and ai-service log the same ID so a developer can follow one request across the boundary:

```text
log-sum/dealer-gateway-YYYY-MM-DD.log
log-sum/dealer-core-YYYY-MM-DD.log
log-sum/ai-service-YYYY-MM-DD.log
```

The gateway log records the route ID, HTTP status, duration, and completion signal. Core and ai-service record the method, path, status, and duration; core also records the authenticated username when available. Authorization tokens and passwords must never be logged; request bodies are logged only in the redacted form defined in [20-Observability.md](20-Observability.md).

The .NET gateway also writes one `Warning` per rejection: a rejected JWT (exception type name and path only, never the token), a token without an API role (401), a platform admin on a business route (403), a rate-limit rejection (client IP, user, path), and a failed downstream health check. The full event list is [20-Observability.md](20-Observability.md) §7.1.

For `/api/v1/assistant/ask`, core permits only a bound `Dealer.User`, and retrieval is tenant-scoped. A `Platform.Admin`, unbound, or invalid-role request is rejected with **403** before the AI call, so it never reaches ai-service. A permitted request produces the same request ID in gateway, core, and ai-service logs.

### 1.5 How to prove direct core:8081 / ai:8082 access fails

Same port set as 15 §10 (`env.example`): web `5173`, gateway **`8080`**, core **`8081`**, ai **`8082`**.

| Demo | Expect |
|---|---|
| Page `fetch('http://localhost:8081/api/v1/vehicles')` (with or without Bearer) | browser blocks (no CORS). A non-browser client without `X-Dealer-Internal` gets **404** `{code, message}` |
| Same request via `http://localhost:8080/api/v1/vehicles` + Bearer | 200 or a business error (401/403/404…) |
| `curl` to core `8081` or ai-service `8082` without `X-Dealer-Internal` | **404** `{code, message}` on every path except `GET /actuator/health`, which stays open for the App Service health probe and returns only a status (core `Healthy`, ai-service `{"status":"UP"}`) |
| Page `fetch('http://localhost:8080/internal/v1/ad-check')` (no internal header) | Gateway **404** `{code, message}` |
| Azure | core / ai **internal** Ingress; public FQDNs are web + gateway only |

The gateway stamps `X-Dealer-Internal` on the outbound proxy and on its own health and OpenAPI fetches. Direct access fails because that credential is absent, not because a firewall was turned off.

### 1.5.1 Rate limits (NFR-07)

The gateway is the only browser entry point, so it applies one per-client limiter to every `/api/**` request (`Middleware/RateLimitSetup.cs`). Health, release, and Swagger paths are not limited. Each client has a one-minute fixed window with no queue:

| Bucket | Key | Default per minute | Setting |
|---|---|---|---|
| Anonymous (sign-in, registration, catalog, VIN decode, buyer-site reads) | client IP | 60 | `dealerops:rateLimits:anonymousPerMinute` |
| Buyer-site inquiries: `POST /api/v1/public/**/inquiries` | client IP | 5 | `dealerops:rateLimits:inquiryPerMinute` |
| Signed-in API | username from the JWT | 600 | `dealerops:rateLimits:userPerMinute` |
| AI calls: `POST /api/v1/listings/{id}/checks`, `POST /api/v1/assistant/ask` | username, or IP | 30 | `dealerops:rateLimits:aiPerMinute` |

Over the limit the gateway answers **429** `{ "code": "RATE_LIMITED", "message": … }` with `Retry-After: 60`. The client IP is the socket address. Outside `Development` the gateway runs the ASP.NET Core forwarded-headers middleware with `ForwardLimit = 1`, so the socket address becomes the one hop the Azure App Service front end appends; a caller-supplied `X-Forwarded-For` is never read, so the limit cannot be dodged by rotating that header. The same value is forwarded to Core as the audit client IP. The gateway proxies no AI Swagger route: `/internal/v1/**` is the only AI route and is rejected from the browser. `dealerops:rateLimits:enabled` defaults to `true` outside `Development`; local and E2E stacks run `Development` and opt in by setting it. The values are starting defaults for the capstone and can be changed per environment without a code change. The Azure stack sets `dealerops__rateLimits__anonymousPerMinute=600` on the gateway (`deploy/terraform/main.tf`), because each dealer logo and buyer photo counts as a request and a classroom demo shares one IP; the other limits keep their defaults.

### 1.6 Half-page defense pointer (Auth domain)

Authentication uses an email, username, or phone plus password. The Auth unit is one login endpoint on `dealer-core` plus **JWT + RBAC** validated by gateway and core, **not** a fifth Java repo and not a GitHub-component container ([SCOPE-BASELINE.md](SCOPE-BASELINE.md) errata 1).

Classroom wrap (full "why no Service Bus" section is in **15 §8.2 / §9**; do not repeat it here):

- Identity lives in `app_user` (BCrypt password hash); core issues the JWT, Gateway + core validate it, and core binds dealerships (`membership`)
- Gateway does not issue tokens; admin "issuing an account" = bind `username` → `dealer_id`
- A separate `dealer-auth` service would add a fifth pipeline and a fifth deployed app for one endpoint

---

## 2. ai-service

### 2.1 Position

Java 21 Spring Boot, **no database**, no Flyway, no business tables. In-process use of the **ai-manager** library, vendored as source under `com.manager` (09 "Vendored source"); **do not** give the component its own container (07 / 09).

Locked (09; do not edit the vendored classes):

- Upstream repo: `https://github.com/YUANDONG-YANG/ai-manager` (private)
- Vendored commit **`827196a`**; no Maven dependency (see §2.8)
- Use only `com.manager.AiManager`: `request(String)`, `startConversation(id, systemMessage)`, `closeConversation`
- **Do not** scan `com.gateway`, **do not** start `AIApplication`, **do not** expose library `/api/ai/request`, `/chat`, `/credentials`, `/runtime`

The key goes to ai-service **only**: `AIMANAGER_API_KEY` (env / Key Vault). web / gateway / core do not read it.

### 2.2 Suggested directory (adapter level, not a rule engine)

```
backend/java/ai-service/
  pom.xml
  src/main/resources/application.yaml
  src/main/java/ca/sait/dealerops/aiservice/
    AiServiceApplication.java
    config/
      InternalGuardFilter.java     # missing X-Dealer-Internal → 404
      AiTimeoutConfig.java         # connect/response total ≤15s (09: library has no ready timeout)
    adapter/adcheck/
      AdCheckController.java       # POST /internal/v1/ad-check
      AdCheckAdapter.java          # startConversation + finally closeConversation
    adapter/assistant/
      AssistantController.java     # POST /internal/v1/assistant
      AssistantAdapter.java        # short conversation; consumes only core-filtered resources
    support/
      AiManagerFactory.java        # read AIMANAGER_* ; rate-limit queue off by default
      ModelFailureException.java   # timeout / missing Key / vendor failure → core maps 502
```

Listen **`AI_PORT=8082`**. Do not configure browser CORS.

### 2.3 Timeout must be implemented here (09)

The library OpenAI path is `WebClient...blockOptional()` and **has no ready 15-second guarantee**. The adapter must set **connect + response** itself so the whole model call is **≤15s** (matches 07 / 14 "wait at most 15 seconds").

- Timeout, connection failure, non-success → adapter failure; **do not** pretend Pass
- Rate-limit queue **off by default**, so it does not stack with the course 15s (09)
- CI uses a stub and **does not hit paid endpoints**; Sprint 2 must send one real request to this library (09)

`application.yaml`-level sketch (pin 15s; wrap WebClient/HttpClient in the implementation; do not change ai-manager source):

```yaml
server:
  port: ${AI_PORT:8082}
dealerops:
  ai:
    timeout-ms: 15000
```

### 2.4 Internal APIs (paths cite 14 §11 only)

Gateway → ai-service. core calls; **browser 404**.

#### `POST /internal/v1/ad-check`

Request-body shape **cites 14 §11 as-is**: `listing` (title/body/adKind/medium), `vehiclePublic` (year/make/model/vin/conditionCode/source, **no** purchase/repair/sold price), `dealerPublic` (dealership public four fields).

Adapter:

1. `startConversation`: system = review instructions (not the 15 hard rule engine; hard rules already ran in core)
2. user = the JSON above
3. check `AIResponse.isSuccess()` first, then parse content
4. `finally` `closeConversation`
5. Fold model output into **notes for core to write as `aiNotes`** (14: elements `{ "code", "severity", "explanation", "message" }`, `severity` `REVIEW` or `INFO`). **Do not** persist `compliance_check` in this service

Transport / timeout / missing Key: return **5xx or an agreed failure body** (pick one and lock it); **core** records `UNAVAILABLE` and returns **502 `AI_UNAVAILABLE`** to the outside (14 §8.2). ai-service **must not write business tables or return five states to the browser itself**.

#### `POST /internal/v1/assistant`

Request-body shape **cites 14 §11 as-is**: `question` + `resources` (already filtered by core; no phone/email/address).

The adapter likewise starts a short conversation and returns **short text** (14: "return short text; core re-checks ids"). core owns: at most 5 cards, drop invented ids, model down still **200** outside with `summaryAvailable=false` (14 §10 / document 10). When ai-service fails, give core a recognizable failure; **do not** write vehicles/customers/listings here.

Do not invent `/internal/v1/chat`, `/api/ai/**`, or the library's own Gateway paths.

### 2.5 Boundary with core (do not steal the 18 rule engine)

| Step | Who | Implemented in this document? |
|---|---|---|
| JWT, tenant, `listing.version`, this-dealership validation | **core** | No |
| **Fixed OMVIC checklist** (15 §6 pseudocode: `hard[]` / `soft[]`) | **core, before any model call** | **No. Do not move the rule engine into ai-service** |
| `hard[]` not empty → `BLOCKED` + `aiStatus=SKIPPED`, **no HTTP AI call** | **core** | No |
| `hard[]` empty → ai-service `POST /internal/v1/ad-check` (≤15s) | core outbound + **this service's adapter** | model call only |
| Write `compliance_check` / write back `last_check_id` / outside 200 or 502 | **core** | No |
| Assistant: retrieve at most 5, filter privacy, check ids, do not write business tables | **core** (10 / 14) | No |
| Model conversation + 15s timeout + Key | **ai-service** | Yes |

ai-service **assumes** an incoming ad-check already passed fixed rules. It does not re-judge `PRICE_MISSING` and similar hard misses, and it does not decide page five states. If an FX-01-class hard-miss ad is sent to 8082 by mistake, that is only "the model ran again" and **cannot** replace core's Blocked=200.

### 2.6 Model and environment variables (follow `env.example`)

PPT: real AI, **Azure OpenAI preferred**. No homegrown SDK; vendors use capabilities already in the library (09: groq / openai / claude / deepseek; **no** `provider=mock`).

| `env.example` name | ai-service use |
|---|---|
| `AI_PORT` | 8082 |
| `AIMANAGER_API_KEY` | sole model key; empty must fail on first call after start (see below) |
| `AIMANAGER_GATEWAY_PROVIDER` | default `groq`; must match the vendor of `AIMANAGER_API_KEY` (`openai` for the Azure OpenAI-compatible path, 07) |
| `AIMANAGER_GATEWAY_MODEL` | model or deployment name; default `qwen/qwen3.8-27b` (Groq) |

Do not introduce `OPENAI_API_KEY`, a vector connection string, or a second model client. Rotating a key = change KV / `.env` only, not the image (15 §13).

### 2.7 How failure lets core map `AI_UNAVAILABLE` 502

ai-service **does not** invent an `AI_UNAVAILABLE` business table. It only makes failure observable:

| Cause | Adapter | core (14; not implemented here) |
|---|---|---|
| Over 15s | abort, 5xx / timeout error | check row already written `UNAVAILABLE`, outside **502** `AI_UNAVAILABLE` |
| `AIMANAGER_API_KEY` missing or invalid | fail immediately; do not hang the full 15s | same as above |
| `isSuccess()==false` / parse failure | fail | same as above |
| Assistant model down | fail | outside still **200** + `summaryAvailable=false` (**different** from check 502) |

Forbidden: ai-service returning a "fake Passed"; treating timeout as 200 empty notes.

The .NET `AiProviderClient` logs one `Information` line per model call (`operation` `ad-check`/`assistant`, `model`, `durationMs`, `outcome` `ok`/`provider_status`/`timeout`/`unreachable`/`error`) and a `Warning` when the provider returns a non-success status or is unreachable. Prompts, listing text, questions, and model replies are never logged ([20-Observability.md](20-Observability.md) §7.2).

### 2.8 Library version

The private-package plan is retired. ai-service compiles the vendored `com.manager` sources at upstream commit `827196a` with Java 21 (09 "Vendored source"). CI compiles only and does not hit paid endpoints.

Library README tests are unmaintained (09): **cannot** treat that library itself as quality proof. Fixture labels are team-authored (17).

---

## 3. FX-12: how pairing produces "AI unavailable"

Fixture authority is **17**: FX-12 title/body are **the same as FX-10** (clean CASH / ONLINE, `hard[]` empty). **Do not** impersonate this fixture with a missing-price or other hard-miss ad (hard miss never calls AI).

Pick one pairing method (adapter ≤15s):

1. **Break the Key:** empty or wrong `AIMANAGER_API_KEY`, then restart ai-service
2. **Timeout:** set timeout extremely short, or make the vendor unreachable, so the adapter fails inside 15s
3. **CI stub:** stub always fails (does not hit paid endpoints)

Expected chain (14 + 17; core persists, ai-service only fails):

- Fixed rules **Needs AI** → Gateway internal ad-check
- Call fails → outside **502** `AI_UNAVAILABLE`
- `compliance_check` **already written** `recommendation=UNAVAILABLE`; listing already points at that row
- GET: `checkStatus=AI_UNAVAILABLE`; UI **must not** treat as Pass; Ready/Export → **409** `NOT_PASSED`

Classroom order (17): FX-01 → FX-03 → FX-10 (real AI) → export → FX-11 Stale → optional FX-12 cut AI.

---

## 4. Start file-split checklist (still no business code)

**gateway:** `pom` (Java 21 + Spring Cloud Gateway + resource server) → `application.yaml` (§1.2) → JWT config (issuer/audience) → internal-header 404 → CORS for 5173 only.

**ai-service:** `pom` (Java 21 + immutable/local ai-manager JAR) → internal-header 404 → `AdCheckAdapter` / `AssistantAdapter` + 15s timeout → Controllers for the two 14 paths → missing Key/timeout fail upstream.

**Do not do in these repos:** core packages, rule engine, SQL, a fifth container, Service Bus, exposing `com.gateway`.
