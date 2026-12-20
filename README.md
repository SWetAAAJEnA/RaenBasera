# RaenBasera

**Winter night outreach & shelter dispatch — turning cold-night voice notes into verified relief.**

![Next.js](https://img.shields.io/badge/Next.js-15-black)
![AWS](https://img.shields.io/badge/AWS-Serverless%20SAM-orange)
![DynamoDB](https://img.shields.io/badge/Amazon-DynamoDB%20Transactions-blue)
![Strands](https://img.shields.io/badge/AWS-Strands%20Agents-purple)
![Observability](https://img.shields.io/badge/Amazon-CloudWatch%20%2B%20X--Ray-green)

> Every night bed, blanket, jacket, and donated pickup bundle is reserved atomically—so two volunteers never chase the same report or donation, no last bed is double-booked, and mid-route shelter-need changes trigger instant rerouting.

**RaenBasera** is a serverless, human-in-the-loop winter relief platform built on AWS for **Winter Hacks (Bharat Builds Tour — WeMakeDevs & AWS Builder Center)**.

A passerby taps the mic and speaks in Hindi or Hinglish. An S3-backed voice pipeline transcribes speech and extracts a structured draft, enforces emergency safety gates (`112 / 108` medical, `1098` unaccompanied child), locks exactly one shelter bed or starter blanket set in DynamoDB, and tracks handover to verified closure.

**SAM template:** [`backend/template.yaml`](backend/template.yaml)

---

## The problem

Cold-night outreach fails in predictable, costly ways:
- **Unstructured reports:** Bystanders call or message in Hindi/Hinglish without knowing zone codes or which shelter has beds.
- **Duplicate chases & double-booking:** Two volunteers rush to the same corner, or two cases claim the same final bed at a shelter.
- **Emergency blind spots:** Unconscious medical crises or lone children wait in ordinary relief queues instead of routing immediately to `112 / 108 / 1098`.
- **Unverified or fake bulk claims:** A caller requesting 20 blankets can lock a hub's entire stock before anyone verifies the group size on site.

RaenBasera fixes each gap in code: AI extracts the draft, **humans confirm every field**, DynamoDB transactions guard every bed/blanket state change, and verified closures drive accountability.

---

## Who it's for

| Who | What they get |
| --- | --- |
| **Reporter & Donor (Public)** | Zero-login Hindi/Hinglish voice or manual intake, winter donations (`/donate` self-drop or volunteer pickup), one-tap WhatsApp share, Google Maps directions, and optional account for cross-device tracking & donor/relief badges |
| **Outreach Volunteer** | Live case & donation pickup queues filtered by zone, one-tap **Call Reporter / Donor** & **Open in Maps**, atomic claim locks (`409` double-claim protection), mid-route donation redirect alerts, 5+ bulk verification, and closure tools |
| **Shelter Warden** | Scoped view of their own shelter's beds, essentials, and companion blanket/jacket desk (`Free` vs `Held` vs `Available`), live **Shelter Needs** broadcaster, incoming transfer/donation confirmation (auto-adding stock on receipt), and checkout bed release |
| **City Coordinator** | Protected console to approve/decline pending onboarding requests, issue single-use expiring invite codes (`RB-VOL-...`, `RB-SHL-...`), add shelters/zones dynamically, adjust city-wide bed/blanket/jacket stock, and override shelter needs or donation receipts |

RaenBasera is **not** a replacement for emergency services. Intake, dispatch, and help screens always surface **112 / 108** (Medical), **1098** (Childline), **1800-11-2470** (Shelter & Website Guidance), and **1916** (Municipal Shelter Control).

---

## What RaenBasera does

| Capability | Detail |
| --- | --- |
| **Hindi/Hinglish Voice Intake** | Browser audio uploads directly via short-lived S3 presigned `PUT`, transcribes (`whisper-large-v3-turbo`), structures fields via AWS Strands Agents SDK, and deletes the audio object immediately after processing. |
| **Human Confirmation Gate** | AI output only pre-fills a draft. Cases are never created until a human reviews zone, landmark, quantity, consent, and safety flags. |
| **Emergency Safety Gate** | Keyword + checkbox triage routes medical (`112 / 108`) and unaccompanied minor (`1098 / 112`) cases straight to `REFERRED` and blocks normal volunteer/shelter dispatch. |
| **Atomic Bed & Stock Locks** | DynamoDB `TransactWriteItems` increments `heldCount` and decrements `availableCount` while creating the case (`version = 1` + `requestId` idempotency). |
| **Starter Bulk Protection (1–5 + Follow-up)** | Initial blanket/jacket runs hold 1–5 items (`5+` flag permitted). Once verified on site, volunteers trigger a linked bulk follow-up batch (`parentCaseId`) for the remaining count. |
| **Jacket / Sweater Runs (`JACKET`)** | First-class item category in voice/manual intake, hub inventory (`jacketsCount` / `jacketsHeld` / `jacketsAvailable`), 4-digit delivery verification, and closure settlement. |
| **Winter Donations (`/donate`)** | Citizens pledge `BEDS`, `BLANKETS`, `JACKETS`, or `ESSENTIALS` (heaters, thermals, mats) via **Self-Drop** (`AWAITING_RECEIPT`) or **Volunteer Pickup** (`OPEN`), with live shelter needs displayed per location. |
| **Double-Claim Lock & Mid-Route Rerouting** | Optimistic `version` conditions reject competing volunteer donation claims (`409 Conflict`). Shelters publish live needs (`POST /resources/{id}/needs`); if a shelter's need drops while a bundle is en route, volunteers get an alert and one-click `POST /donations/{id}/redirect`. |
| **Auto-Stock Increment on Receipt** | Confirming donation receipt (`POST /donations/{id}/confirm-receipt`) runs a single DynamoDB transaction to close the pledge, auto-add stock to the shelter or companion hub, and decrement fulfilled shelter needs. |
| **City Impact & Top Contributors (`GET /impact`)** | Landing page summary of resolved cases, verified donations, delivered items, and top recognized contributors—without exposing private contact fields. |
| **One-Tap Maps & WhatsApp Share** | Direct Google Maps directions on shelter cards, pickups, and cases plus one-tap WhatsApp sharing on private tracking links and donation pledges. |
| **Shelter Decline Auto-Rematch** | If a shelter declines (or beds fill concurrently), the held bed releases atomically and the backend tries the next shelter in `excludedShelters`-filtered zone order (or falls back to `WAITING`). |
| **4-Digit Private Delivery Code** | Blanket runs generate a private 4-digit code hidden from `/volunteer` and shown only on the reporter's private link / signed-in `/track`. Three wrong tries lock code entry until reporter confirmation or reset. |
| **Graceful Shelter-Decline Fallback** | If someone declines indoor transfer on arrival/pickup, one tap converts the transfer into a blanket run (`BLANKET`) and releases the held bed atomically. |
| **Two-Track Staff Onboarding** | Volunteers join via Coordinator invite or approval queue; registering a new Shelter creates its own live shelter + companion blanket/jacket desk (even in custom zones) scoped on `/shelter`. |
| **Closure-Only Milestones & Donor Badges** | Verified relief closures (`First Warmth`–`City Beacon`) and shelter-confirmed donations (`First Gift`–`Community Pillar`) unlock badges and printable certificates—never unverified/cancelled reports. |
| **Proactive Overdue Watchdog** | EventBridge triggers a 5-minute sweep flagging stalled `AWAITING_SHELTER` / `IN_TRANSIT` cases (`10m+`) and publishing `ActiveCases` & `OverdueCases` custom metrics to CloudWatch. |
| **Helplines & Interactive FAQ** | Tap-to-call civic helpline cards + collapsible FAQ guide built into the landing portal and intake screen. |

### Example moments

| Moment | What happens | AWS |
| --- | --- | --- |
| Bystander speaks Hinglish note | Presigned S3 upload → Whisper STT → Strands draft → S3 delete → human confirms | S3 · Lambda · Strands SDK |
| "Aadmi behosh pada hai" | Safety gate detects medical keyword → case saved `REFERRED` (`112 / 108`); dispatch blocked | Lambda · DynamoDB |
| Two volunteers tap **Claim** on a case or pickup | Conditional `version = :v AND #st = :op` lets one win (`200`) and rejects the second (`409`) | DynamoDB conditional update |
| Shelter's need drops mid-route | `/donations` flags `needsChanged` + alternates; volunteer taps **Redirect Mid-Route** | DynamoDB + Lambda |
| Shelter confirms donation receipt | `TransactWriteItems` closes donation, increments shelter/hub stock, decrements needs & credits donor badge | DynamoDB Transactions |
| Last bed contended by 2 reports | `TransactWriteItems` (`availableCount >= 1`) gives 1 report the bed and places the other in `WAITING` | DynamoDB Transactions |
| Case stalls > 10 minutes | EventBridge sweep marks `overdueEscalatedAt` and emits `OverdueCases` metric | EventBridge · CloudWatch |
| Volunteer arrives with blanket | Reporter reads 4-digit code → `CLOSED` → stock settled (`freeCount - q`) → milestones increment | DynamoDB · Lambda |

---

## Architecture (AWS-first)

```text
                        RAENBASERA ARCHITECTURE FLOWCHART
==================================================================================

[ EDGE CLIENTS LAYER ]
  ├── Reporter / Donor Web   (Voice Hindi/Hinglish intake, /donate, /track, WhatsApp share)
  ├── Volunteer Mobile Desk  (Case & donation pickup queues, Maps, tel:, mid-route redirect)
  ├── Shelter Warden Desk    (Scoped shelter + jacket/blanket desk, live needs, receipt confirm)
  ├── Coordinator Console    (Invites, approvals, new shelters/zones, city-wide overrides)
  └── Citizen Helplines      (1800-11-2470 Support · 112/108 Medical · 1098 Child)
   │
   ▼
[ PRESENTATION & IDENTITY LAYER ]
  ├── AWS Amplify Hosting    (Next.js 15 App Router responsive web application)
  └── Stateless Auth & Roles (scrypt password hash + HMAC-SHA256 x-auth-token,
   │                          x-role-passcode, x-coordinator-passcode,
   │                          and private x-reporter-token link validation)
   ▼
[ ENTRY / EDGE API & EPHEMERAL MEDIA LAYER ]
  ├── Amazon API Gateway     (HTTP API · ap-southeast-2 · explicit GET/POST + CORS,
  │                           throttling: burst 20 / rate 10)
  └── Amazon S3 Audio Bucket (Short-lived presigned PUT upload for voice notes;
   │                          deleted immediately after STT + 1-day lifecycle rule)
   ▼
[ COMPUTE & AI AGENT LAYER ]  (AWS Lambda · Python 3.14 · AWS X-Ray Active Tracing)
  ├── IntakeFunction         (Presigned S3 URLs, Whisper STT transcription,
  │                           AWS Strands Agents SDK [openai/gpt-oss-120b] JSON
  │                           draft extraction + graceful manual intake fallback)
  └── DispatchFunction       (Safety gate 112/108/1098, optimistic locks, 4-digit codes,
   │                          jackets & donations lifecycle, mid-route redirects, invites &
   │                          approvals, closure/donor milestones, /impact, 5-min watchdog)
   ▼
[ DATA & ATOMIC LOCK LAYER ]
  └── Amazon DynamoDB        (Single-table PAY_PER_REQUEST + GSI1 index;
   │                          TransactWriteItems + version checks across
   │                          CASE#, DONATION#, RES#, REQ#, USER#, and INVITE# entities)
   ▼
[ PROACTIVE AUTOMATION, SECURITY & OBSERVABILITY LAYER ]
  ├── Amazon EventBridge     (Scheduled rate(5 minutes) overdue sweep for 10m+
  │                           stalled AWAITING_SHELTER / IN_TRANSIT cases)
  ├── Amazon CloudWatch      (Ops Dashboard raenbasera-run-Ops, Error Alarms,
  │                           custom RaenBaseraRun metrics: Active & Overdue)
  └── AWS X-Ray & AWS IAM    (End-to-end Lambda tracing & least-privilege roles)
```

**Design rules**

- **Code decides transitions, not prompts:** Strands AI only returns a draft JSON object; DynamoDB conditions validate every transition.
- **No silent AI dead-ends:** If STT or LLM extraction fails, `/intake` displays a banner and lets the user confirm the manual form without losing work.
- **Audio is ephemeral:** Voice clips are deleted from S3 immediately after transcription, backed by a 1-day S3 Lifecycle safety net.
- **Privacy by default:** Public `GET /cases` (homepage live stats) strips `reporterPhone`, `deliveryCode`, and `reporterToken`; volunteer contact links appear only to authenticated staff.

---

## AWS services

| Layer | Services |
| --- | --- |
| Presentation | **AWS Amplify Hosting** (Next.js 15 App Router) |
| Edge API | **Amazon API Gateway** HTTP API (explicit `GET`/`POST`, CORS, throttling burst 20 / rate 10) |
| Compute | **AWS Lambda** (`IntakeFunction`, `DispatchFunction`, Python 3.14, X-Ray Active Tracing) |
| IaC | **AWS SAM** → **AWS CloudFormation** |
| Voice Storage | **Amazon S3** (presigned `PUT`, immediate delete + 1-day Lifecycle expiration) |
| AI Orchestration | **AWS Strands Agents SDK** (`OpenAIModel` backed by Groq `openai/gpt-oss-120b` + `whisper-large-v3-turbo` STT)* |
| Database | **Amazon DynamoDB** (`PAY_PER_REQUEST`, single-table `PK`/`SK` + `GSI1`, `TransactWriteItems`) |
| Scheduling | **Amazon EventBridge** (`rate(5 minutes)` overdue sweep) |
| Observability | **Amazon CloudWatch** (Dashboard `raenbasera-run-Ops`, Lambda Error Alarms, custom `RaenBaseraRun` metrics) · **AWS X-Ray** |
| Security | **AWS IAM** least-privilege per function · `scrypt` password hashing · HMAC-SHA256 tokens |

*\*Note on AI provider:* `IntakeFunction` uses the **AWS Strands Agents SDK** (`strands.Agent` + `OpenAIModel`), configured with Groq (`whisper-large-v3-turbo` + `openai/gpt-oss-120b`) because the new AWS account had `0` Bedrock inference quota during the hackathon build window.

---

## Product surfaces (web)

| Route | Audience | Purpose |
| --- | --- | --- |
| `/` | Everyone | Landing portal, live stats (beds, blankets, jackets, essentials), role cards, active zones, City Impact & Top Contributors wall, helplines, FAQ |
| `/intake` | Reporters | Hindi/Hinglish mic or sample clips, safety triage, Blanket / Jacket / Transfer confirmation, private link + WhatsApp share + 4-digit code |
| `/donate` | Citizens / Donors | Live shelter needs & collection points, donate beds/blankets/jackets/essentials (`SELF_DROP` or `VOLUNTEER_PICKUP`), Maps links & WhatsApp share |
| `/volunteer` | Volunteers | Active outreach & donation pickup queues, tappable **Call** & **Open in Maps**, claim locks, mid-route donation redirects, 5+ bulk & closures |
| `/shelter` | Shelter staff | Scoped view of assigned shelter & blanket/jacket desk, live **Shelter Needs** editor, transfer accept/decline, **Confirm Donation Receipt** (auto-stock) |
| `/track` | Reporters / Donors | Lookup by private case link or signed-in cross-device cases & winter donations with live status and delivery codes |
| `/case/[id]` | Reporter (token) | Live single-case timeline, Google Maps & WhatsApp share, delivery code visibility, 3-wrong-tries reset/confirm |
| `/account` | All users | Optional login/signup, phone profile, relief & donor milestones, printable Impact Certificate |
| `/coordinator` | City Coordinator | Review staff approvals, issue/revoke invite codes, add shelters/zones, manage city-wide inventory, shelter needs & pending donations |

---

## Repository layout

```
backend/
  template.yaml           AWS SAM infrastructure (API Gateway, Lambdas, DynamoDB, S3, EventBridge, CloudWatch)
  build.ps1               Windows SAM build + manylinux2014_x86_64 wheel packaging for IntakeFunction
  intake/                 IntakeFunction (S3 presigned upload, Whisper STT, AWS Strands extraction)
  dispatch/               DispatchFunction (auth, invites, coordinator desk, atomic dispatch, overdue sweep)
frontend/
  src/app/                Next.js 15 App Router pages (/, /intake, /donate, /volunteer, /shelter, /track, /case/[id], /account, /coordinator)
  src/components/         Navbar, LiveStatsStrip, ActiveZonesCard, ImpactWall, HelplineBanner, FaqAccordion, ResourceInventoryCard, RoleAuthCard, PendingApprovalCard, ShelterFields, Toast
  src/lib/                Typed API fetch + SWR client cache/dedupe wrapper & browser auth session store
scripts/
  seed_data.py            Seeds fake demo shelters & blanket hubs across 4 preset zones
  test_dispatch_races.py  Concurrency, last-bed contention, decline rematch, referral block & delivery lock tests
```

---

## Demo & Judge Test Credentials

All zones (`NORTH_STATION`, `CENTRAL_MARKET`, `RIVERFRONT_GHAT`, `OLD_BUS_STAND`), shelter counts, and passcodes are **demo data**:

| Role | Access Path | Passcode / Code |
| --- | --- | --- |
| **City Coordinator** | `/coordinator` | `coord-demo-2026` *(generate `RB-VOL-...` / `RB-SHL-...` invites or approve pending signups)* |
| **Volunteer** | `/volunteer` or **Create Account** | `vol-demo-2026` *(or leave code blank on signup to test Coordinator approval)* |
| **Shelter Staff** | `/shelter` or **Create Account** | `shelter-demo-2026` *(team passcode switches across shelters; individual shelter accounts automatically scope to their own shelter & blanket/jacket desk)* |
| **Reporter / Donor** | `/intake`, `/donate`, or `/account` | No login required to report or donate; optional signup unlocks tracking & milestone badges |

---

## Local development & AWS deployment

### Prerequisites
- Node.js 20+
- Python 3.14 (or 3.11+ local tooling)
- AWS CLI + AWS SAM CLI configured (`ap-southeast-2`)
- Groq API key (supplied securely during `sam deploy --guided`, never committed)

### 1. Deploy Backend & Seed Data (`backend/`)

```powershell
cd backend
powershell -ExecutionPolicy Bypass -File .\build.ps1
sam deploy --guided
# (On Mac/Linux, run `sam build --use-container` instead of build.ps1)
```

Seed the 4 preset zones:
```powershell
python scripts\seed_data.py --stack raenbasera-run --region ap-southeast-2
```

Run the concurrency & edge-case test suite:
```powershell
python scripts\test_dispatch_races.py --api https://<YOUR_API_ID>.execute-api.ap-southeast-2.amazonaws.com
```

### 2. Run Frontend (`frontend/` · port `3000`)

```powershell
cd frontend
copy .env.local.example .env.local
# Set NEXT_PUBLIC_API_URL to your ApiUrl from SAM outputs
npm install
npm.cmd run dev   # or `npm run dev` on Mac/Linux
```

Open `http://localhost:3000`.

### 3. Host Frontend on AWS Amplify
Connect this GitHub repository to **AWS Amplify Hosting** (app root: `frontend`), and set environment variable `NEXT_PUBLIC_API_URL` to your deployed API Gateway base URL.

---

## Limitations

- Built for civic coordination and hackathon demonstration—not a replacement for emergency responders (`112`, `108`, `1098`).
- Shelter bed counts, blanket hubs, and helpline support desk (`1800-11-2470`) represent demo pilot data.
- Account passwords use per-user `scrypt` hashing and HMAC tokens in DynamoDB rather than Amazon Cognito so optional zero-friction reporter signup, staff approval states, and single-use invites stay self-contained in one stack.
- **Single-city scope:** Currently restricted to one city under one City Coordinator desk; multi-city expansion is planned for future releases.
- **Demo passcodes & open CORS for judging:** Shared team passcodes (`*-demo-2026`) and permissive CORS are left enabled so judges can test all portals immediately (while session signing uses a separate stack-bound `AUTH_SECRET` to prevent token forgery). For production rollout, shared demo passcodes would be rotated or disabled in favor of individual Coordinator-approved accounts and single-use invites.

---

## Future Roadmap

- **Multi-city Coordinator expansion:** City-scoped workspaces and Coordinator chapter onboarding so any city or NGO can launch and manage its own independent shelter network.
- **Regional voice & WhatsApp intake:** Additional Indian language voice packs and a WhatsApp reporting bot for wider street accessibility.
