# RaenBasera Run

Winter night outreach dispatch app built for **Winter Hacks (Bharat Builds Tour — WeMakeDevs & AWS Builder Center)**.

Turns a Hindi or Hinglish voice note (or manual form) into a human-confirmed, atomically tracked blanket run or shelter transfer with emergency safety triage.

## Architecture
- **Frontend:** Next.js App Router (`frontend/`) hosted on **AWS Amplify Hosting** (`/intake`, `/volunteer`, `/shelter`, `/case/[id]`).
- **API:** **Amazon API Gateway HTTP API** (throttled, CORS).
- **Compute:** Two Python 3.14 **AWS Lambda** functions (`IntakeFunction` & `DispatchFunction`) deployed via **AWS SAM** (`backend/template.yaml`).
- **Voice & AI:** Short-lived **Amazon S3** presigned upload (auto-deleted after STT) + **Groq Whisper (`whisper-large-v3-turbo`)** + **AWS Strands Agents SDK** (`OpenAIModel` backed by Groq `llama-3.3-70b-versatile`) with manual fallback. *(Note: Groq was used inside Strands due to new-account AWS Bedrock `0` inference quota during the event.)*
- **Database:** **Amazon DynamoDB** single-table design with `TransactWriteItems` atomic bed/blanket holds and `version` + `shelterId` optimistic locking.

## Demo Passcodes & Fake Data
All zone names, shelter bed counts, blanket hubs, and passcodes are **fake demo data**. Passcodes are configured via SAM deployment parameters (never committed to GitHub).

## Deploy & Seed
```powershell
cd backend
powershell -ExecutionPolicy Bypass -File .\build.ps1
sam deploy --guided
```
Then seed the 4 preset zones:
```powershell
python scripts\seed_data.py --region ap-southeast-2
```
Run the Section 7 concurrency & safety test suite:
```powershell
python scripts\test_dispatch_races.py --api https://YOUR_API_URL
```
