import json
import os
import re
import uuid
from typing import Any

import boto3
import httpx

AUDIO_BUCKET = os.environ.get("AUDIO_BUCKET", "")
GROQ_API_KEY = os.environ.get("GROQ_API_KEY", "")
GROQ_CHAT_MODEL = os.environ.get("GROQ_CHAT_MODEL", "openai/gpt-oss-120b")
GROQ_WHISPER_MODEL = os.environ.get("GROQ_WHISPER_MODEL", "whisper-large-v3-turbo")

PRESET_ZONES = [
    "NORTH_STATION",
    "CENTRAL_MARKET",
    "RIVERFRONT_GHAT",
    "OLD_BUS_STAND",
]

ALLOWED_AUDIO_EXTENSIONS = {
    "webm": "audio/webm",
    "ogg": "audio/ogg",
    "mp4": "audio/mp4",
    "m4a": "audio/mp4",
    "wav": "audio/wav",
    "mp3": "audio/mpeg",
}

MEDICAL_KEYWORDS = (
    "behosh", "behoosh", "unconscious", "fainted", "khoon", "bleeding",
    "blood", "ambulance", "108", "112", "chest pain", "saans", "breathing",
    "accident", "chot", "injured", "fracture", "seizure", "daura", "critical",
    "hospital", "medical", "chakkar", "bukhar", "high fever", "hypothermia",
)

CHILD_KEYWORDS = (
    "baccha", "bacha", "bachi", "bachchi", "child", "minor", "kid",
    "akela baccha", "alone child", "unaccompanied", "1098", "childline",
    "chota ladka", "choti ladki", "orphan", "laawaris",
)

s3_client = boto3.client("s3")


def _response(status: int, body: dict[str, Any]) -> dict[str, Any]:
    return {
        "statusCode": status,
        "headers": {"Content-Type": "application/json"},
        "body": json.dumps(body),
    }


def _parse_body(event: dict[str, Any]) -> dict[str, Any]:
    raw = event.get("body") or "{}"
    if event.get("isBase64Encoded"):
        import base64
        raw = base64.b64decode(raw).decode("utf-8")
    try:
        return json.loads(raw)
    except json.JSONDecodeError:
        return {}


def _kw_match(lowered: str, kw: str) -> bool:
    if " " in kw:
        return kw in lowered
    return bool(re.search(rf"\b{re.escape(kw)}\b", lowered))


def _detect_safety_keywords(text: str) -> tuple[bool, bool]:
    lowered = text.lower()
    child_alone = any(_kw_match(lowered, kw) for kw in CHILD_KEYWORDS)
    if not child_alone and (_kw_match(lowered, "child") or _kw_match(lowered, "baccha") or _kw_match(lowered, "bacha")):
        if any(_kw_match(lowered, w) for w in ("alone", "akela", "akeli", "no parent", "bina")):
            child_alone = True
    medical = any(_kw_match(lowered, kw) for kw in MEDICAL_KEYWORDS)
    return medical, child_alone


def _keyword_fallback_draft(transcript: str) -> dict[str, Any]:
    lowered = transcript.lower()
    medical, child_alone = _detect_safety_keywords(transcript)
    if any(w in lowered for w in ("shelter", "raen basera", "raenbasera", "bed", "bistar", "indoor", "chhat")):
        case_type = "TRANSFER"
    elif any(w in lowered for w in ("jacket", "sweater", "coat", "hoodie", "garam kapde", "warm clothes", "woolen")):
        case_type = "JACKET"
    else:
        case_type = "BLANKET"

    zone = ""
    if any(w in lowered for w in ("station", "railway", "north")):
        zone = "NORTH_STATION"
    elif any(w in lowered for w in ("market", "bazaar", "central")):
        zone = "CENTRAL_MARKET"
    elif any(w in lowered for w in ("ghat", "river", "nadi", "bridge")):
        zone = "RIVERFRONT_GHAT"
    elif any(w in lowered for w in ("bus", "adda", "stand", "old bus")):
        zone = "OLD_BUS_STAND"

    consent = any(w in lowered for w in ("haan", "yes", "ready", "agree", "consent", "chalega", "taiyar"))
    more_than_five = any(w in lowered for w in ("10 ", "15 ", "20 ", "30 ", "50 ", "das ", "bees ", "group", "many people", "zyada"))
    return {
        "type": case_type,
        "zone": zone,
        "landmark": "",
        "quantity": 1,
        "moreThanFive": more_than_five if case_type == "BLANKET" else False,
        "consent": consent if case_type == "TRANSFER" else False,
        "medicalEmergency": medical,
        "childAlone": child_alone,
        "notes": transcript[:240],
    }


def _transcribe_with_groq(audio_bytes: bytes, filename: str, content_type: str) -> str:
    if not GROQ_API_KEY:
        raise RuntimeError("GROQ_API_KEY is not configured")

    with httpx.Client(timeout=20.0) as client:
        resp = client.post(
            "https://api.groq.com/openai/v1/audio/transcriptions",
            headers={"Authorization": f"Bearer {GROQ_API_KEY}"},
            data={
                "model": GROQ_WHISPER_MODEL,
                "prompt": "Hindi and Hinglish winter shelter, raen basera, blanket, emergency intake note.",
                "response_format": "json",
            },
            files={"file": (filename, audio_bytes, content_type)},
        )
        resp.raise_for_status()
        payload = resp.json()
        return (payload.get("text") or "").strip()


def _extract_with_strands(transcript: str) -> dict[str, Any]:
    if not GROQ_API_KEY:
        raise RuntimeError("GROQ_API_KEY is not configured")

    from strands import Agent
    from strands.models.openai import OpenAIModel

    model = OpenAIModel(
        client_args={
            "api_key": GROQ_API_KEY,
            "base_url": "https://api.groq.com/openai/v1",
        },
        model_id=GROQ_CHAT_MODEL,
        params={
            "temperature": 0.1,
            "max_tokens": 1500,
            "reasoning_effort": "low",
            "response_format": {"type": "json_object"},
        },
    )

    system_prompt = (
        "You extract structured winter street-outreach intake fields from Hindi, Hinglish, or English voice transcripts. "
        "Return ONLY valid JSON with these exact keys: "
        '{"type":"BLANKET"|"JACKET"|"TRANSFER","zone":"NORTH_STATION"|"CENTRAL_MARKET"|"RIVERFRONT_GHAT"|"OLD_BUS_STAND"|"",'
        '"landmark":string,"quantity":integer,"moreThanFive":boolean,"consent":boolean,"medicalEmergency":boolean,"childAlone":boolean,"notes":string}. '
        "Rules: "
        "1) type is TRANSFER if indoor shelter/bed/raen basera is requested; JACKET if jacket/sweater/warm coat/woolen clothes are requested; otherwise BLANKET. "
        "2) Map location hints to one of the 4 preset zones if clear, otherwise empty string. "
        "3) quantity must be between 1 and 5 (for TRANSFER always 1). If more than 5 blankets are requested, set quantity=5 and moreThanFive=true. "
        "4) consent is true only if the person explicitly agreed to go to a shelter. "
        "5) medicalEmergency is true for unconsciousness, bleeding, chest pain, breathing trouble, injury, severe illness, or ambulance need. "
        "6) childAlone is true if an unaccompanied child/minor is mentioned."
    )

    agent = Agent(model=model, system_prompt=system_prompt, callback_handler=None)
    result = agent(f"Transcript:\n{transcript}")
    raw_text = str(result).strip()

    match = re.search(r"\{.*\}", raw_text, re.DOTALL)
    if not match:
        print(f"Non-JSON model output: {raw_text[:400]}")
        raise ValueError("Model did not return JSON")

    parsed = json.loads(match.group(0))
    kw_medical, kw_child = _detect_safety_keywords(transcript)

    raw_type = str(parsed.get("type") or "").upper()
    case_type = raw_type if raw_type in ("TRANSFER", "JACKET", "BLANKET") else "BLANKET"
    zone = parsed.get("zone") if parsed.get("zone") in PRESET_ZONES else ""
    try:
        raw_qty = int(parsed.get("quantity") or 1)
    except (TypeError, ValueError):
        raw_qty = 1
    more_than_five = (bool(parsed.get("moreThanFive")) or raw_qty > 5) if case_type in ("BLANKET", "JACKET") else False
    qty = 1 if case_type == "TRANSFER" else max(1, min(5, raw_qty))

    return {
        "type": case_type,
        "zone": zone,
        "landmark": str(parsed.get("landmark") or "")[:140],
        "quantity": qty,
        "moreThanFive": more_than_five,
        "consent": bool(parsed.get("consent")) if case_type == "TRANSFER" else False,
        "medicalEmergency": bool(parsed.get("medicalEmergency")) or kw_medical,
        "childAlone": bool(parsed.get("childAlone")) or kw_child,
        "notes": str(parsed.get("notes") or transcript[:200])[:240],
    }


def _handle_upload_url(body: dict[str, Any]) -> dict[str, Any]:
    if not AUDIO_BUCKET:
        return _response(500, {"error": "AUDIO_BUCKET is not configured"})

    ext = str(body.get("extension") or "webm").lower().lstrip(".")
    if ext not in ALLOWED_AUDIO_EXTENSIONS:
        ext = "webm"
    content_type = ALLOWED_AUDIO_EXTENSIONS[ext]
    audio_key = f"voice/{uuid.uuid4().hex}.{ext}"

    upload_url = s3_client.generate_presigned_url(
        "put_object",
        Params={
            "Bucket": AUDIO_BUCKET,
            "Key": audio_key,
            "ContentType": content_type,
        },
        ExpiresIn=120,
    )
    return _response(200, {
        "uploadUrl": upload_url,
        "audioKey": audio_key,
        "contentType": content_type,
        "expiresIn": 120,
    })


def _handle_analyze(body: dict[str, Any]) -> dict[str, Any]:
    audio_key = str(body.get("audioKey") or "").strip()
    transcript = str(body.get("text") or "").strip()

    if not audio_key and not transcript:
        return _response(400, {"error": "Provide audioKey or text"})

    if audio_key:
        if not audio_key.startswith("voice/") or ".." in audio_key:
            return _response(400, {"error": "Invalid audioKey"})
        ext = audio_key.rsplit(".", 1)[-1].lower()
        content_type = ALLOWED_AUDIO_EXTENSIONS.get(ext, "audio/webm")
        try:
            obj = s3_client.get_object(Bucket=AUDIO_BUCKET, Key=audio_key)
            audio_bytes = obj["Body"].read()
            transcript = _transcribe_with_groq(audio_bytes, f"clip.{ext}", content_type)
        except Exception as exc:
            print(f"STT error for {audio_key}: {exc}")
            return _response(200, {
                "aiFailed": True,
                "error": f"Voice transcription unavailable ({exc}). Please fill the manual form.",
                "transcript": "",
                "draft": _keyword_fallback_draft(""),
            })
        finally:
            try:
                s3_client.delete_object(Bucket=AUDIO_BUCKET, Key=audio_key)
            except Exception as del_exc:
                print(f"Failed deleting {audio_key}: {del_exc}")

    if not transcript:
        return _response(200, {
            "aiFailed": True,
            "error": "No speech detected. Please fill the manual form.",
            "transcript": "",
            "draft": _keyword_fallback_draft(""),
        })

    try:
        draft = _extract_with_strands(transcript)
        return _response(200, {
            "aiFailed": False,
            "transcript": transcript,
            "draft": draft,
        })
    except Exception as exc:
        print(f"Strands extraction fallback triggered: {exc}")
        return _response(200, {
            "aiFailed": True,
            "error": "AI extraction failed; switched to manual/keyword draft.",
            "transcript": transcript,
            "draft": _keyword_fallback_draft(transcript),
        })


def lambda_handler(event: dict[str, Any], context: Any) -> dict[str, Any]:
    method = event.get("requestContext", {}).get("http", {}).get("method", "GET")
    path = event.get("rawPath", "/")

    if method == "GET" and path == "/health":
        return _response(200, {
            "ok": True,
            "service": "intake",
            "hasGroqKey": bool(GROQ_API_KEY),
        })

    if method == "POST" and path == "/intake/upload-url":
        return _handle_upload_url(_parse_body(event))

    if method == "POST" and path == "/intake/analyze":
        return _handle_analyze(_parse_body(event))

    return _response(404, {"error": f"Route not found: {method} {path}"})
