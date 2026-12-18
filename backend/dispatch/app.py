import base64
import datetime as dt
import hashlib
import hmac
import json
import os
import random
import re
import secrets
import time
import uuid
from decimal import Decimal
from typing import Any

import boto3
from boto3.dynamodb.conditions import Key
from botocore.exceptions import ClientError

TABLE_NAME = os.environ.get("TABLE_NAME", "")
VOLUNTEER_PASSCODE = os.environ.get("VOLUNTEER_PASSCODE", "vol-demo-2026")
SHELTER_PASSCODE = os.environ.get("SHELTER_PASSCODE", "shelter-demo-2026")
COORDINATOR_PASSCODE = os.environ.get("COORDINATOR_PASSCODE", "coord-demo-2026")

PRESET_ZONES = {
    "NORTH_STATION",
    "CENTRAL_MARKET",
    "RIVERFRONT_GHAT",
    "OLD_BUS_STAND",
}

ACTIVE_STATUSES = {"WAITING", "AWAITING_SHELTER", "OPEN", "CLAIMED", "IN_TRANSIT"}
OVERDUE_SECONDS = 600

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

dynamodb = boto3.resource("dynamodb")
ddb_client = boto3.client("dynamodb")
cw_client = boto3.client("cloudwatch")


class DecimalEncoder(json.JSONEncoder):
    def default(self, obj: Any) -> Any:
        if isinstance(obj, Decimal):
            return int(obj) if obj % 1 == 0 else float(obj)
        return super().default(obj)


def _now_iso() -> str:
    return dt.datetime.now(dt.timezone.utc).isoformat()


def _parse_iso(ts: str | None) -> dt.datetime | None:
    if not ts:
        return None
    try:
        return dt.datetime.fromisoformat(ts.replace("Z", "+00:00"))
    except ValueError:
        return None


def _resp(status: int, body: dict[str, Any]) -> dict[str, Any]:
    return {
        "statusCode": status,
        "headers": {"Content-Type": "application/json"},
        "body": json.dumps(body, cls=DecimalEncoder),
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


def _headers(event: dict[str, Any]) -> dict[str, str]:
    return {k.lower(): v for k, v in (event.get("headers") or {}).items()}


def _auth_secret() -> bytes:
    raw = os.environ.get("AUTH_SECRET") or f"{TABLE_NAME}:{VOLUNTEER_PASSCODE}:{SHELTER_PASSCODE}"
    return hashlib.sha256(raw.encode("utf-8")).digest()


def _b64u_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64u_decode(text: str) -> bytes:
    pad = "=" * ((4 - len(text) % 4) % 4)
    return base64.urlsafe_b64decode((text + pad).encode("ascii"))


def _hash_password(password: str, salt_hex: str) -> str:
    dk = hashlib.scrypt(password.encode("utf-8"), salt=bytes.fromhex(salt_hex), n=16384, r=8, p=1)
    return dk.hex()


def _sign_token(username: str, display_name: str, role: str) -> str:
    payload = {
        "u": username,
        "name": display_name,
        "role": role,
        "exp": int(time.time()) + 7 * 86400,
    }
    encoded = _b64u_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    sig = hmac.new(_auth_secret(), encoded.encode("ascii"), hashlib.sha256).hexdigest()
    return f"{encoded}.{sig}"


def _verify_token(token: str) -> dict[str, Any] | None:
    if not token or "." not in token:
        return None
    try:
        encoded, sig = token.split(".", 1)
        expected = hmac.new(_auth_secret(), encoded.encode("ascii"), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(sig, expected):
            return None
        payload = json.loads(_b64u_decode(encoded).decode("utf-8"))
        if int(payload.get("exp", 0)) < int(time.time()):
            return None
        return payload
    except Exception:
        return None


def _get_auth_user(event: dict[str, Any]) -> dict[str, Any] | None:
    token = _headers(event).get("x-auth-token", "")
    return _verify_token(token)


def _compute_milestones(closed_count: int) -> list[dict[str, Any]]:
    tiers = [
        {"id": "first_warmth", "title": "First Warmth", "threshold": 1, "tier": "Bronze"},
        {"id": "night_guardian", "title": "Night Guardian", "threshold": 5, "tier": "Silver"},
        {"id": "winter_champion", "title": "Winter Champion", "threshold": 10, "tier": "Gold"},
        {"id": "city_beacon", "title": "City Beacon", "threshold": 25, "tier": "Platinum"},
    ]
    return [{**t, "unlocked": closed_count >= int(t["threshold"])} for t in tiers]


def _clean_phone(raw: Any) -> tuple[str, str | None]:
    text = str(raw or "").strip()
    if not text:
        return "", None
    digits = re.sub(r"[^0-9]", "", text)
    if len(digits) < 7 or len(digits) > 15 or not re.match(r"^\+?[0-9\s()-]{7,20}$", text):
        return "", "Enter a valid phone number (7-15 digits, e.g. +91 98765 43210)."
    normalized = re.sub(r"[\s()-]+", "", text)
    return normalized, None


def _public_user(item: dict[str, Any]) -> dict[str, Any]:
    closed_count = int(item.get("closedCount") or 0)
    return {
        "username": item["username"],
        "displayName": item["displayName"],
        "role": item["role"],
        "phone": item.get("phone") or "",
        "accountStatus": item.get("accountStatus") or "APPROVED",
        "affiliation": item.get("affiliation") or "",
        "inviteCodeUsed": item.get("inviteCodeUsed"),
        "decisionNote": item.get("decisionNote"),
        "closedCount": closed_count,
        "milestones": _compute_milestones(closed_count),
        "createdAt": item.get("createdAt"),
    }


def _increment_closed_count(username: str | None) -> None:
    if not username:
        return
    try:
        _table().update_item(
            Key={"PK": f"USER#{username.lower()}", "SK": "META"},
            ConditionExpression="attribute_exists(PK)",
            UpdateExpression="ADD closedCount :one",
            ExpressionAttributeValues={":one": 1},
        )
    except ClientError:
        pass


def _check_role_detail(event: dict[str, Any], allowed_roles: tuple[str, ...]) -> tuple[str | None, int, str]:
    auth_user = _get_auth_user(event)
    if auth_user and auth_user.get("role") in allowed_roles:
        user_item = _table().get_item(Key={"PK": f"USER#{auth_user['u']}", "SK": "META"}).get("Item")
        if user_item and user_item.get("role") in allowed_roles:
            acc_status = user_item.get("accountStatus") or "APPROVED"
            if acc_status == "APPROVED":
                return str(user_item["role"]), 200, ""
            if acc_status == "PENDING":
                return None, 403, "Your account is pending City Coordinator approval."
            return None, 403, "Your onboarding application was declined by the City Coordinator."
    passcode = _headers(event).get("x-role-passcode", "")
    if not passcode:
        return None, 401, "Sign in or passcode required."
    if "volunteer" in allowed_roles and secrets.compare_digest(passcode, VOLUNTEER_PASSCODE):
        return "volunteer", 200, ""
    if "shelter" in allowed_roles and secrets.compare_digest(passcode, SHELTER_PASSCODE):
        return "shelter", 200, ""
    return None, 401, "Invalid role passcode."


def _check_role(event: dict[str, Any], allowed_roles: tuple[str, ...]) -> str | None:
    role, _, _ = _check_role_detail(event, allowed_roles)
    return role


def _blocked_staff_token(event: dict[str, Any]) -> dict[str, Any] | None:
    auth_user = _get_auth_user(event)
    if not auth_user or auth_user.get("role") not in ("volunteer", "shelter"):
        return None
    user_item = _table().get_item(Key={"PK": f"USER#{auth_user['u']}", "SK": "META"}).get("Item")
    if not user_item:
        return None
    acc_status = user_item.get("accountStatus") or "APPROVED"
    if acc_status == "PENDING":
        return _resp(403, {"error": "Your account is pending City Coordinator approval."})
    if acc_status != "APPROVED":
        return _resp(403, {"error": "Your onboarding application was declined by the City Coordinator."})
    return None


def _check_coordinator(event: dict[str, Any]) -> bool:
    code = _headers(event).get("x-coordinator-passcode", "")
    return bool(code) and secrets.compare_digest(code, COORDINATOR_PASSCODE)


def _table():
    return dynamodb.Table(TABLE_NAME)


def _gen_case_id() -> str:
    return f"RB-{uuid.uuid4().hex[:6].upper()}"


def _gen_delivery_code() -> str:
    return f"{random.randint(1000, 9999)}"


def _to_ddb_attr(value: Any) -> dict[str, Any]:
    if value is None:
        return {"NULL": True}
    if isinstance(value, bool):
        return {"BOOL": value}
    if isinstance(value, (int, float, Decimal)):
        return {"N": str(value)}
    if isinstance(value, list):
        return {"L": [_to_ddb_attr(v) for v in value]}
    if isinstance(value, dict):
        return {"M": {k: _to_ddb_attr(v) for k, v in value.items()}}
    return {"S": str(value)}


def _to_ddb_item(item: dict[str, Any]) -> dict[str, dict[str, Any]]:
    return {k: _to_ddb_attr(v) for k, v in item.items()}


def _enrich_case(
    item: dict[str, Any],
    include_secret: bool = False,
    include_contact: bool = False,
) -> dict[str, Any]:
    now = dt.datetime.now(dt.timezone.utc)
    awaiting_since = _parse_iso(item.get("awaitingShelterSince"))
    transit_since = _parse_iso(item.get("inTransitSince"))

    overdue_shelter = bool(
        item.get("status") == "AWAITING_SHELTER"
        and awaiting_since
        and (now - awaiting_since).total_seconds() >= OVERDUE_SECONDS
    )
    overdue_transit = bool(
        item.get("status") == "IN_TRANSIT"
        and transit_since
        and (now - transit_since).total_seconds() >= OVERDUE_SECONDS
    )

    out = {
        "caseId": item["caseId"],
        "requestId": item.get("requestId"),
        "type": item["type"],
        "status": item["status"],
        "version": int(item["version"]),
        "zone": item["zone"],
        "landmark": item["landmark"],
        "quantity": int(item["quantity"]),
        "consent": bool(item.get("consent")),
        "resourceId": item.get("resourceId"),
        "resourceName": item.get("resourceName"),
        "excludedShelters": item.get("excludedShelters") or [],
        "volunteer": item.get("volunteer"),
        "followUpFlag": bool(item.get("followUpFlag")),
        "moreThanFive": bool(item.get("moreThanFive")),
        "estimatedTotal": int(item["estimatedTotal"]) if item.get("estimatedTotal") is not None else None,
        "parentCaseId": item.get("parentCaseId"),
        "verifiedBulk": bool(item.get("verifiedBulk")),
        "bulkFollowupCreated": bool(item.get("bulkFollowupCreated")),
        "codeAttempts": int(item.get("codeAttempts") or 0),
        "codeLocked": bool(item.get("codeLocked")),
        "referralTarget": item.get("referralTarget"),
        "referralReason": item.get("referralReason"),
        "cancelReason": item.get("cancelReason"),
        "closureNote": item.get("closureNote"),
        "notes": item.get("notes") or "",
        "createdAt": item.get("createdAt"),
        "updatedAt": item.get("updatedAt"),
        "awaitingShelterSince": item.get("awaitingShelterSince"),
        "inTransitSince": item.get("inTransitSince"),
        "overdueEscalatedAt": item.get("overdueEscalatedAt"),
        "overdueShelter": overdue_shelter,
        "overdueTransit": overdue_transit,
    }
    if include_contact or include_secret:
        out["reporterPhone"] = item.get("reporterPhone")
        out["reporterDisplayName"] = item.get("reporterDisplayName")
    if include_secret:
        out["deliveryCode"] = item.get("deliveryCode")
        out["reporterToken"] = item.get("reporterToken")
    return out


def _get_case(case_id: str) -> dict[str, Any] | None:
    res = _table().get_item(Key={"PK": f"CASE#{case_id}", "SK": "META"})
    return res.get("Item")


def _list_all_cases() -> list[dict[str, Any]]:
    resp = _table().query(
        IndexName="GSI1",
        KeyConditionExpression=Key("GSI1PK").eq("CASES"),
        ScanIndexForward=False,
    )
    return resp.get("Items", [])


def _list_resources(resource_type: str | None = None, zone: str | None = None) -> list[dict[str, Any]]:
    if resource_type:
        resp = _table().query(
            IndexName="GSI1",
            KeyConditionExpression=Key("GSI1PK").eq(f"TYPE#{resource_type}"),
        )
        items = resp.get("Items", [])
    else:
        s_items = _table().query(
            IndexName="GSI1",
            KeyConditionExpression=Key("GSI1PK").eq("TYPE#SHELTER"),
        ).get("Items", [])
        b_items = _table().query(
            IndexName="GSI1",
            KeyConditionExpression=Key("GSI1PK").eq("TYPE#BLANKET_HUB"),
        ).get("Items", [])
        items = s_items + b_items

    if zone:
        items = [x for x in items if x.get("zone") == zone]

    items.sort(key=lambda x: x.get("lastUpdated", ""), reverse=True)
    return items


def _find_duplicate_cases(zone: str, landmark: str) -> list[str]:
    norm = " ".join(landmark.strip().lower().split())
    if not norm:
        return []
    matches = []
    for c in _list_all_cases():
        if c.get("status") in ACTIVE_STATUSES and c.get("zone") == zone:
            c_norm = " ".join(str(c.get("landmark", "")).strip().lower().split())
            if c_norm == norm:
                matches.append(c["caseId"])
    return matches


def _detect_safety(text: str, medical_flag: bool, child_flag: bool) -> tuple[str | None, str | None]:
    lowered = text.lower()
    if medical_flag or any(kw in lowered for kw in MEDICAL_KEYWORDS):
        return "MEDICAL", "112 / 108"
    if child_flag or any(kw in lowered for kw in CHILD_KEYWORDS):
        return "CHILD_ALONE", "1098 / 112"
    return None, None


def _try_reserve_for_existing_case(
    case_id: str,
    expected_version: int,
    expected_status: str,
    zone: str,
    case_type: str,
    quantity: int,
    excluded: list[str],
) -> dict[str, Any]:
    resource_type = "SHELTER" if case_type == "TRANSFER" else "BLANKET_HUB"
    next_status = "AWAITING_SHELTER" if case_type == "TRANSFER" else "OPEN"
    candidates = [
        r for r in _list_resources(resource_type=resource_type, zone=zone)
        if r["resourceId"] not in excluded and int(r.get("availableCount", 0)) >= quantity
    ]

    for cand in candidates:
        now = _now_iso()
        rid = cand["resourceId"]
        rname = cand["name"]
        try:
            update_expr = (
                "SET #st = :nextSt, resourceId = :rid, resourceName = :rname, "
                "version = version + :one, updatedAt = :now"
            )
            expr_vals: dict[str, Any] = {
                ":nextSt": {"S": next_status},
                ":rid": {"S": rid},
                ":rname": {"S": rname},
                ":one": {"N": "1"},
                ":now": {"S": now},
                ":v": {"N": str(expected_version)},
                ":expSt": {"S": expected_status},
            }
            if next_status == "AWAITING_SHELTER":
                update_expr += ", awaitingShelterSince = :now"

            ddb_client.transact_write_items(
                TransactItems=[
                    {
                        "Update": {
                            "TableName": TABLE_NAME,
                            "Key": {"PK": {"S": f"CASE#{case_id}"}, "SK": {"S": "META"}},
                            "ConditionExpression": "version = :v AND #st = :expSt",
                            "UpdateExpression": update_expr,
                            "ExpressionAttributeNames": {"#st": "status"},
                            "ExpressionAttributeValues": expr_vals,
                        }
                    },
                    {
                        "Update": {
                            "TableName": TABLE_NAME,
                            "Key": {"PK": {"S": f"RES#{rid}"}, "SK": {"S": "META"}},
                            "ConditionExpression": "availableCount >= :q",
                            "UpdateExpression": "SET availableCount = availableCount - :q, heldCount = heldCount + :q",
                            "ExpressionAttributeValues": {":q": {"N": str(quantity)}},
                        }
                    },
                ]
            )
            return _get_case(case_id)  # type: ignore[return-value]
        except ClientError as exc:
            if exc.response["Error"]["Code"] == "TransactionCanceledException":
                continue
            raise

    return _get_case(case_id)  # type: ignore[return-value]


def _handle_create_case(body: dict[str, Any], event: dict[str, Any]) -> dict[str, Any]:
    auth_user = _get_auth_user(event)
    reporter_username = str(auth_user["u"]) if auth_user else None
    reporter_display_name = str(auth_user.get("name") or "") if auth_user else ""
    reporter_phone, phone_err = _clean_phone(body.get("reporterPhone"))
    if phone_err:
        return _resp(400, {"error": phone_err})
    if reporter_username and not reporter_phone:
        rep_rec = _table().get_item(Key={"PK": f"USER#{reporter_username}", "SK": "META"}).get("Item")
        if rep_rec:
            reporter_phone = str(rep_rec.get("phone") or "")
            reporter_display_name = str(rep_rec.get("displayName") or reporter_display_name)
    request_id = str(body.get("requestId") or "").strip() or uuid.uuid4().hex
    case_type = "TRANSFER" if body.get("type") == "TRANSFER" else "BLANKET"
    zone = str(body.get("zone") or "").strip()
    landmark = str(body.get("landmark") or "").strip()
    consent = bool(body.get("consent"))
    notes = str(body.get("notes") or "").strip()

    if zone not in PRESET_ZONES:
        return _resp(400, {"error": "Select one of the four preset zones."})
    if not landmark:
        return _resp(400, {"error": "Landmark is required."})

    try:
        raw_qty = int(body.get("quantity") if body.get("quantity") is not None else 1)
    except (TypeError, ValueError):
        return _resp(400, {"error": "Invalid quantity."})
    if case_type == "TRANSFER":
        quantity = 1
        more_than_five = False
    else:
        if raw_qty < 1 or raw_qty > 5:
            return _resp(400, {
                "error": "Blanket quantity per dispatch is limited to 1-5. Use 'More than 5 blankets needed' to flag a larger group."
            })
        quantity = raw_qty
        more_than_five = bool(body.get("moreThanFive"))
    estimated_total = None
    if more_than_five and body.get("estimatedTotal") is not None:
        try:
            est = int(body.get("estimatedTotal"))
            if 6 <= est <= 50:
                estimated_total = est
        except (TypeError, ValueError):
            pass

    # Check idempotency record first
    existing_req = _table().get_item(Key={"PK": f"REQ#{request_id}", "SK": "META"}).get("Item")
    if existing_req:
        existing_case = _get_case(existing_req["caseId"])
        if existing_case:
            return _resp(200, {
                "case": _enrich_case(existing_case, include_secret=True),
                "duplicateWarning": False,
                "duplicateCaseIds": [],
                "idempotentHit": True,
            })

    referral_reason, referral_target = _detect_safety(
        f"{landmark} {notes}",
        bool(body.get("medicalEmergency")),
        bool(body.get("childAlone")),
    )

    if case_type == "TRANSFER" and not referral_reason and not consent:
        return _resp(400, {"error": "Person consent is required for shelter transfer."})

    dup_ids = _find_duplicate_cases(zone, landmark)
    case_id = _gen_case_id()
    reporter_token = secrets.token_urlsafe(16)
    now = _now_iso()

    if referral_reason:
        case_item = {
            "PK": f"CASE#{case_id}",
            "SK": "META",
            "GSI1PK": "CASES",
            "GSI1SK": f"{now}#{case_id}",
            "entityType": "CASE",
            "caseId": case_id,
            "requestId": request_id,
            "type": case_type,
            "status": "REFERRED",
            "version": 1,
            "zone": zone,
            "landmark": landmark,
            "quantity": quantity,
            "consent": consent,
            "resourceId": None,
            "resourceName": None,
            "excludedShelters": [],
            "volunteer": None,
            "volunteerUsername": None,
            "reporterUsername": reporter_username,
            "reporterDisplayName": reporter_display_name or None,
            "reporterPhone": reporter_phone or None,
            "followUpFlag": more_than_five,
            "moreThanFive": more_than_five,
            "estimatedTotal": estimated_total,
            "parentCaseId": None,
            "verifiedBulk": False,
            "bulkFollowupCreated": False,
            "deliveryCode": None,
            "codeAttempts": 0,
            "codeLocked": False,
            "reporterToken": reporter_token,
            "referralReason": referral_reason,
            "referralTarget": referral_target,
            "cancelReason": None,
            "closureNote": None,
            "notes": notes,
            "createdAt": now,
            "updatedAt": now,
            "awaitingShelterSince": None,
            "inTransitSince": None,
        }
        req_item = {
            "PK": f"REQ#{request_id}",
            "SK": "META",
            "caseId": case_id,
            "createdAt": now,
        }
        ddb_client.transact_write_items(
            TransactItems=[
                {"Put": {"TableName": TABLE_NAME, "Item": _to_ddb_item(req_item), "ConditionExpression": "attribute_not_exists(PK)"}},
                {"Put": {"TableName": TABLE_NAME, "Item": _to_ddb_item(case_item), "ConditionExpression": "attribute_not_exists(PK)"}},
            ]
        )
        return _resp(201, {
            "case": _enrich_case(case_item, include_secret=True),
            "duplicateWarning": len(dup_ids) > 0,
            "duplicateCaseIds": dup_ids,
        })

    # Non-emergency: try reserving a shelter or blanket hub atomically
    resource_type = "SHELTER" if case_type == "TRANSFER" else "BLANKET_HUB"
    target_status = "AWAITING_SHELTER" if case_type == "TRANSFER" else "OPEN"
    delivery_code = _gen_delivery_code() if case_type == "BLANKET" else None

    candidates = [
        r for r in _list_resources(resource_type=resource_type, zone=zone)
        if int(r.get("availableCount", 0)) >= quantity
    ]

    for cand in candidates:
        rid = cand["resourceId"]
        rname = cand["name"]
        case_item = {
            "PK": f"CASE#{case_id}",
            "SK": "META",
            "GSI1PK": "CASES",
            "GSI1SK": f"{now}#{case_id}",
            "entityType": "CASE",
            "caseId": case_id,
            "requestId": request_id,
            "type": case_type,
            "status": target_status,
            "version": 1,
            "zone": zone,
            "landmark": landmark,
            "quantity": quantity,
            "consent": consent,
            "resourceId": rid,
            "resourceName": rname,
            "excludedShelters": [],
            "volunteer": None,
            "volunteerUsername": None,
            "reporterUsername": reporter_username,
            "reporterDisplayName": reporter_display_name or None,
            "reporterPhone": reporter_phone or None,
            "followUpFlag": more_than_five,
            "moreThanFive": more_than_five,
            "estimatedTotal": estimated_total,
            "parentCaseId": None,
            "verifiedBulk": False,
            "bulkFollowupCreated": False,
            "deliveryCode": delivery_code,
            "codeAttempts": 0,
            "codeLocked": False,
            "reporterToken": reporter_token,
            "referralReason": None,
            "referralTarget": None,
            "cancelReason": None,
            "closureNote": None,
            "notes": notes,
            "createdAt": now,
            "updatedAt": now,
            "awaitingShelterSince": now if target_status == "AWAITING_SHELTER" else None,
            "inTransitSince": None,
        }
        req_item = {
            "PK": f"REQ#{request_id}",
            "SK": "META",
            "caseId": case_id,
            "createdAt": now,
        }
        try:
            ddb_client.transact_write_items(
                TransactItems=[
                    {"Put": {"TableName": TABLE_NAME, "Item": _to_ddb_item(req_item), "ConditionExpression": "attribute_not_exists(PK)"}},
                    {"Put": {"TableName": TABLE_NAME, "Item": _to_ddb_item(case_item), "ConditionExpression": "attribute_not_exists(PK)"}},
                    {
                        "Update": {
                            "TableName": TABLE_NAME,
                            "Key": {"PK": {"S": f"RES#{rid}"}, "SK": {"S": "META"}},
                            "ConditionExpression": "availableCount >= :q",
                            "UpdateExpression": "SET availableCount = availableCount - :q, heldCount = heldCount + :q",
                            "ExpressionAttributeValues": {":q": {"N": str(quantity)}},
                        }
                    },
                ]
            )
            return _resp(201, {
                "case": _enrich_case(case_item, include_secret=True),
                "duplicateWarning": len(dup_ids) > 0,
                "duplicateCaseIds": dup_ids,
            })
        except ClientError as exc:
            if exc.response["Error"]["Code"] == "TransactionCanceledException":
                # Check if idempotency already succeeded concurrently
                existing_req = _table().get_item(Key={"PK": f"REQ#{request_id}", "SK": "META"}).get("Item")
                if existing_req:
                    existing_case = _get_case(existing_req["caseId"])
                    if existing_case:
                        return _resp(200, {
                            "case": _enrich_case(existing_case, include_secret=True),
                            "duplicateWarning": False,
                            "duplicateCaseIds": [],
                            "idempotentHit": True,
                        })
                continue
            raise

    # None free -> create in WAITING
    waiting_item = {
        "PK": f"CASE#{case_id}",
        "SK": "META",
        "GSI1PK": "CASES",
        "GSI1SK": f"{now}#{case_id}",
        "entityType": "CASE",
        "caseId": case_id,
        "requestId": request_id,
        "type": case_type,
        "status": "WAITING",
        "version": 1,
        "zone": zone,
        "landmark": landmark,
        "quantity": quantity,
        "consent": consent,
        "resourceId": None,
        "resourceName": None,
        "excludedShelters": [],
        "volunteer": None,
        "volunteerUsername": None,
        "reporterUsername": reporter_username,
        "reporterDisplayName": reporter_display_name or None,
        "reporterPhone": reporter_phone or None,
        "followUpFlag": more_than_five,
        "moreThanFive": more_than_five,
        "estimatedTotal": estimated_total,
        "parentCaseId": None,
        "verifiedBulk": False,
        "bulkFollowupCreated": False,
        "deliveryCode": delivery_code,
        "codeAttempts": 0,
        "codeLocked": False,
        "reporterToken": reporter_token,
        "referralReason": None,
        "referralTarget": None,
        "cancelReason": None,
        "closureNote": None,
        "notes": notes,
        "createdAt": now,
        "updatedAt": now,
        "awaitingShelterSince": None,
        "inTransitSince": None,
    }
    req_item = {
        "PK": f"REQ#{request_id}",
        "SK": "META",
        "caseId": case_id,
        "createdAt": now,
    }
    ddb_client.transact_write_items(
        TransactItems=[
            {"Put": {"TableName": TABLE_NAME, "Item": _to_ddb_item(req_item), "ConditionExpression": "attribute_not_exists(PK)"}},
            {"Put": {"TableName": TABLE_NAME, "Item": _to_ddb_item(waiting_item), "ConditionExpression": "attribute_not_exists(PK)"}},
        ]
    )
    return _resp(201, {
        "case": _enrich_case(waiting_item, include_secret=True),
        "duplicateWarning": len(dup_ids) > 0,
        "duplicateCaseIds": dup_ids,
    })


def _handle_update_stock(resource_id: str, body: dict[str, Any], event: dict[str, Any]) -> dict[str, Any]:
    blocked = _blocked_staff_token(event)
    if blocked:
        return blocked
    if not _check_role(event, ("shelter", "volunteer")):
        return _resp(401, {"error": "Invalid role passcode."})

    try:
        new_free = int(body.get("freeCount"))
    except (TypeError, ValueError):
        return _resp(400, {"error": "freeCount must be an integer >= 0."})
    if new_free < 0:
        return _resp(400, {"error": "freeCount cannot be negative."})

    res = _table().get_item(Key={"PK": f"RES#{resource_id}", "SK": "META"}).get("Item")
    if not res:
        return _resp(404, {"error": "Resource not found."})

    held = int(res.get("heldCount", 0))
    if new_free < held:
        return _resp(409, {"error": f"Cannot set freeCount ({new_free}) below currently held beds/sets ({held})."})

    new_available = new_free - held
    now = _now_iso()
    try:
        _table().update_item(
            Key={"PK": f"RES#{resource_id}", "SK": "META"},
            ConditionExpression="heldCount = :h",
            UpdateExpression="SET freeCount = :f, availableCount = :a, lastUpdated = :now, GSI1SK = :gsk",
            ExpressionAttributeValues={
                ":h": held,
                ":f": new_free,
                ":a": new_available,
                ":now": now,
                ":gsk": f"{res['zone']}#{now}#{resource_id}",
            },
        )
    except ClientError as exc:
        if exc.response["Error"]["Code"] == "ConditionalCheckFailedException":
            return _resp(409, {"error": "Held count changed concurrently; please refresh and retry."})
        raise

    updated = _table().get_item(Key={"PK": f"RES#{resource_id}", "SK": "META"}).get("Item")
    return _resp(200, {"resource": updated})


def _require_version(body: dict[str, Any], case_item: dict[str, Any]) -> int | None:
    if "version" not in body:
        return int(case_item["version"])
    try:
        return int(body["version"])
    except (TypeError, ValueError):
        return None


def _handle_case_action(case_id: str, action: str, body: dict[str, Any], event: dict[str, Any]) -> dict[str, Any]:
    case_item = _get_case(case_id)
    if not case_item:
        return _resp(404, {"error": "Case not found."})

    status = case_item["status"]
    case_type = case_item["type"]
    quantity = int(case_item["quantity"])
    expected_version = _require_version(body, case_item)
    if expected_version is None:
        return _resp(400, {"error": "Invalid version."})

    now = _now_iso()

    if action not in ("reset-code", "close-blanket") or (
        action == "close-blanket" and str(body.get("mode") or "code") != "reporter_confirmed"
    ):
        blocked = _blocked_staff_token(event)
        if blocked:
            return blocked

    if action == "retry":
        if not _check_role(event, ("volunteer", "shelter")):
            return _resp(401, {"error": "Passcode required."})
        if status != "WAITING":
            return _resp(409, {"error": f"Cannot retry from {status}."})
        updated = _try_reserve_for_existing_case(
            case_id, expected_version, "WAITING",
            case_item["zone"], case_type, quantity,
            list(case_item.get("excludedShelters") or []),
        )
        return _resp(200, {"case": _enrich_case(updated)})

    if action == "switch-to-blanket":
        if not _check_role(event, ("volunteer", "shelter")):
            return _resp(401, {"error": "Passcode required."})
        if status != "WAITING" or case_type != "TRANSFER":
            return _resp(409, {"error": "Switch to blanket is only valid for WAITING transfer cases."})
        code = _gen_delivery_code()
        try:
            _table().update_item(
                Key={"PK": f"CASE#{case_id}", "SK": "META"},
                ConditionExpression="version = :v AND #st = :w AND #tp = :tr",
                UpdateExpression=(
                    "SET #tp = :bl, deliveryCode = :dc, codeAttempts = :z, codeLocked = :f, "
                    "consent = :f, version = version + :one, updatedAt = :now"
                ),
                ExpressionAttributeNames={"#st": "status", "#tp": "type"},
                ExpressionAttributeValues={
                    ":v": expected_version, ":w": "WAITING", ":tr": "TRANSFER",
                    ":bl": "BLANKET", ":dc": code, ":z": 0, ":f": False, ":one": 1, ":now": now,
                },
            )
        except ClientError as exc:
            if exc.response["Error"]["Code"] == "ConditionalCheckFailedException":
                return _resp(409, {"error": "Case changed concurrently; refresh and retry."})
            raise
        updated = _try_reserve_for_existing_case(
            case_id, expected_version + 1, "WAITING",
            case_item["zone"], "BLANKET", quantity, [],
        )
        return _resp(200, {"case": _enrich_case(updated)})

    if action == "shelter-accept":
        if not _check_role(event, ("shelter",)):
            return _resp(401, {"error": "Shelter passcode required."})
        shelter_id = str(body.get("shelterId") or "").strip()
        if not shelter_id:
            return _resp(400, {"error": "shelterId is required."})
        if status != "AWAITING_SHELTER" or case_item.get("resourceId") != shelter_id:
            return _resp(409, {"error": "Case is no longer assigned to this shelter."})
        try:
            _table().update_item(
                Key={"PK": f"CASE#{case_id}", "SK": "META"},
                ConditionExpression="version = :v AND #st = :aw AND resourceId = :sid",
                UpdateExpression="SET #st = :op, version = version + :one, updatedAt = :now",
                ExpressionAttributeNames={"#st": "status"},
                ExpressionAttributeValues={
                    ":v": expected_version, ":aw": "AWAITING_SHELTER", ":sid": shelter_id,
                    ":op": "OPEN", ":one": 1, ":now": now,
                },
            )
        except ClientError as exc:
            if exc.response["Error"]["Code"] == "ConditionalCheckFailedException":
                return _resp(409, {"error": "Late accept rejected: case already moved or re-matched."})
            raise
        return _resp(200, {"case": _enrich_case(_get_case(case_id))})  # type: ignore[arg-type]

    if action in ("shelter-decline", "rematch"):
        role = _check_role(event, ("shelter",) if action == "shelter-decline" else ("shelter", "volunteer"))
        if not role:
            return _resp(401, {"error": "Valid passcode required."})
        shelter_id = str(body.get("shelterId") or case_item.get("resourceId") or "").strip()
        if status != "AWAITING_SHELTER" or not case_item.get("resourceId"):
            return _resp(409, {"error": f"Cannot {action} when status is {status}."})
        if action == "shelter-decline" and case_item.get("resourceId") != shelter_id:
            return _resp(409, {"error": "Case is no longer assigned to this shelter."})

        held_rid = case_item["resourceId"]
        excluded = list(case_item.get("excludedShelters") or [])
        if held_rid not in excluded:
            excluded.append(held_rid)

        try:
            ddb_client.transact_write_items(
                TransactItems=[
                    {
                        "Update": {
                            "TableName": TABLE_NAME,
                            "Key": {"PK": {"S": f"CASE#{case_id}"}, "SK": {"S": "META"}},
                            "ConditionExpression": "version = :v AND #st = :aw AND resourceId = :rid",
                            "UpdateExpression": (
                                "SET #st = :w, resourceId = :null, resourceName = :null, "
                                "excludedShelters = :excl, awaitingShelterSince = :null, "
                                "version = version + :one, updatedAt = :now"
                            ),
                            "ExpressionAttributeNames": {"#st": "status"},
                            "ExpressionAttributeValues": {
                                ":v": {"N": str(expected_version)},
                                ":aw": {"S": "AWAITING_SHELTER"},
                                ":rid": {"S": held_rid},
                                ":w": {"S": "WAITING"},
                                ":null": {"NULL": True},
                                ":excl": _to_ddb_attr(excluded),
                                ":one": {"N": "1"},
                                ":now": {"S": now},
                            },
                        }
                    },
                    {
                        "Update": {
                            "TableName": TABLE_NAME,
                            "Key": {"PK": {"S": f"RES#{held_rid}"}, "SK": {"S": "META"}},
                            "ConditionExpression": "heldCount >= :q",
                            "UpdateExpression": "SET heldCount = heldCount - :q, availableCount = availableCount + :q",
                            "ExpressionAttributeValues": {":q": {"N": str(quantity)}},
                        }
                    },
                ]
            )
        except ClientError as exc:
            if exc.response["Error"]["Code"] == "TransactionCanceledException":
                return _resp(409, {"error": "Case changed concurrently; please refresh."})
            raise

        updated = _try_reserve_for_existing_case(
            case_id, expected_version + 1, "WAITING",
            case_item["zone"], "TRANSFER", quantity, excluded,
        )
        return _resp(200, {"case": _enrich_case(updated)})

    if action == "claim":
        if not _check_role(event, ("volunteer",)):
            return _resp(401, {"error": "Volunteer login or passcode required."})
        auth_user = _get_auth_user(event)
        vol_username = str(auth_user["u"]) if auth_user and auth_user.get("role") == "volunteer" else None
        volunteer_name = str(body.get("volunteer") or (auth_user.get("name") if auth_user else "") or "").strip()
        if not volunteer_name:
            return _resp(400, {"error": "Volunteer name is required."})
        if status != "OPEN":
            return _resp(409, {"error": f"Case is {status}, not OPEN."})
        try:
            _table().update_item(
                Key={"PK": f"CASE#{case_id}", "SK": "META"},
                ConditionExpression="version = :v AND #st = :op AND (attribute_not_exists(volunteer) OR volunteer = :null)",
                UpdateExpression="SET #st = :cl, volunteer = :vol, volunteerUsername = :vu, version = version + :one, updatedAt = :now",
                ExpressionAttributeNames={"#st": "status"},
                ExpressionAttributeValues={
                    ":v": expected_version, ":op": "OPEN", ":null": None,
                    ":cl": "CLAIMED", ":vol": volunteer_name, ":vu": vol_username, ":one": 1, ":now": now,
                },
            )
        except ClientError as exc:
            if exc.response["Error"]["Code"] == "ConditionalCheckFailedException":
                return _resp(409, {"error": "Another volunteer already claimed this case."})
            raise
        return _resp(200, {"case": _enrich_case(_get_case(case_id))})  # type: ignore[arg-type]

    if action == "release":
        if not _check_role(event, ("volunteer",)):
            return _resp(401, {"error": "Volunteer passcode required."})
        if status != "CLAIMED":
            return _resp(409, {"error": "Only CLAIMED cases can be released."})
        try:
            _table().update_item(
                Key={"PK": f"CASE#{case_id}", "SK": "META"},
                ConditionExpression="version = :v AND #st = :cl",
                UpdateExpression="SET #st = :op, volunteer = :null, volunteerUsername = :null, version = version + :one, updatedAt = :now",
                ExpressionAttributeNames={"#st": "status"},
                ExpressionAttributeValues={
                    ":v": expected_version, ":cl": "CLAIMED",
                    ":op": "OPEN", ":null": None, ":one": 1, ":now": now,
                },
            )
        except ClientError as exc:
            if exc.response["Error"]["Code"] == "ConditionalCheckFailedException":
                return _resp(409, {"error": "Case changed concurrently; please refresh."})
            raise
        return _resp(200, {"case": _enrich_case(_get_case(case_id))})  # type: ignore[arg-type]

    if action == "pickup":
        if not _check_role(event, ("volunteer",)):
            return _resp(401, {"error": "Volunteer passcode required."})
        if status != "CLAIMED":
            return _resp(409, {"error": "Only CLAIMED cases can be picked up."})
        try:
            _table().update_item(
                Key={"PK": f"CASE#{case_id}", "SK": "META"},
                ConditionExpression="version = :v AND #st = :cl",
                UpdateExpression="SET #st = :it, inTransitSince = :now, version = version + :one, updatedAt = :now",
                ExpressionAttributeNames={"#st": "status"},
                ExpressionAttributeValues={
                    ":v": expected_version, ":cl": "CLAIMED",
                    ":it": "IN_TRANSIT", ":one": 1, ":now": now,
                },
            )
        except ClientError as exc:
            if exc.response["Error"]["Code"] == "ConditionalCheckFailedException":
                return _resp(409, {"error": "Case changed concurrently; please refresh."})
            raise
        return _resp(200, {"case": _enrich_case(_get_case(case_id))})  # type: ignore[arg-type]

    if action == "close-blanket":
        mode = str(body.get("mode") or "code")
        if case_type != "BLANKET" or status != "IN_TRANSIT":
            return _resp(409, {"error": "Blanket closure requires an IN_TRANSIT blanket case."})

        if mode == "reporter_confirmed":
            token = _headers(event).get("x-reporter-token") or str(body.get("reporterToken") or "")
            if not token or not secrets.compare_digest(token, str(case_item.get("reporterToken") or "")):
                return _resp(401, {"error": "Invalid reporter link token."})
            closure_note = "reporter_confirmed"
        else:
            if not _check_role(event, ("volunteer",)):
                return _resp(401, {"error": "Volunteer passcode required."})
            if mode == "volunteer_confirmed":
                closure_note = "volunteer_confirmed"
            elif mode == "code":
                if case_item.get("codeLocked"):
                    return _resp(403, {"error": "Code entry locked after 3 wrong tries. Reporter must confirm or reset code."})
                submitted_code = str(body.get("code") or "").strip()
                if submitted_code != str(case_item.get("deliveryCode") or ""):
                    new_attempts = int(case_item.get("codeAttempts") or 0) + 1
                    locked = new_attempts >= 3
                    try:
                        _table().update_item(
                            Key={"PK": f"CASE#{case_id}", "SK": "META"},
                            ConditionExpression="version = :v AND #st = :it",
                            UpdateExpression="SET codeAttempts = :ca, codeLocked = :lk, version = version + :one, updatedAt = :now",
                            ExpressionAttributeNames={"#st": "status"},
                            ExpressionAttributeValues={
                                ":v": expected_version, ":it": "IN_TRANSIT",
                                ":ca": new_attempts, ":lk": locked, ":one": 1, ":now": now,
                            },
                        )
                    except ClientError:
                        return _resp(409, {"error": "Case changed concurrently; refresh and retry."})
                    updated = _get_case(case_id)
                    return _resp(400, {
                        "error": "Code locked after 3 wrong tries." if locked else f"Wrong code. {3 - new_attempts} tries left.",
                        "case": _enrich_case(updated),  # type: ignore[arg-type]
                    })
                closure_note = "delivery_code"
            else:
                return _resp(400, {"error": "Invalid blanket close mode."})

        rid = case_item.get("resourceId")
        if not rid:
            return _resp(409, {"error": "Case has no reserved blanket hub."})
        try:
            ddb_client.transact_write_items(
                TransactItems=[
                    {
                        "Update": {
                            "TableName": TABLE_NAME,
                            "Key": {"PK": {"S": f"CASE#{case_id}"}, "SK": {"S": "META"}},
                            "ConditionExpression": "version = :v AND #st = :it AND resourceId = :rid",
                            "UpdateExpression": (
                                "SET #st = :closed, closureNote = :cn, resourceId = :null, "
                                "version = version + :one, updatedAt = :now"
                            ),
                            "ExpressionAttributeNames": {"#st": "status"},
                            "ExpressionAttributeValues": {
                                ":v": {"N": str(expected_version)},
                                ":it": {"S": "IN_TRANSIT"},
                                ":rid": {"S": rid},
                                ":closed": {"S": "CLOSED"},
                                ":cn": {"S": closure_note},
                                ":null": {"NULL": True},
                                ":one": {"N": "1"},
                                ":now": {"S": now},
                            },
                        }
                    },
                    {
                        "Update": {
                            "TableName": TABLE_NAME,
                            "Key": {"PK": {"S": f"RES#{rid}"}, "SK": {"S": "META"}},
                            "ConditionExpression": "heldCount >= :q AND freeCount >= :q",
                            "UpdateExpression": "SET heldCount = heldCount - :q, freeCount = freeCount - :q",
                            "ExpressionAttributeValues": {":q": {"N": str(quantity)}},
                        }
                    },
                ]
            )
        except ClientError as exc:
            if exc.response["Error"]["Code"] == "TransactionCanceledException":
                return _resp(409, {"error": "Case changed concurrently; please refresh."})
            raise
        updated = _get_case(case_id)
        auth_user = _get_auth_user(event)
        vol_u = case_item.get("volunteerUsername") or (
            auth_user["u"] if auth_user and auth_user.get("role") == "volunteer" else None
        )
        _increment_closed_count(vol_u)
        _increment_closed_count(case_item.get("reporterUsername"))
        return _resp(200, {"case": _enrich_case(updated, include_secret=(mode == "reporter_confirmed"))})  # type: ignore[arg-type]

    if action == "reset-code":
        token = _headers(event).get("x-reporter-token") or str(body.get("reporterToken") or "")
        if not token or not secrets.compare_digest(token, str(case_item.get("reporterToken") or "")):
            return _resp(401, {"error": "Invalid reporter link token."})
        if case_type != "BLANKET" or status not in ACTIVE_STATUSES:
            return _resp(409, {"error": "Code reset is only available for active blanket cases."})
        new_code = _gen_delivery_code()
        _table().update_item(
            Key={"PK": f"CASE#{case_id}", "SK": "META"},
            ConditionExpression="version = :v",
            UpdateExpression="SET deliveryCode = :dc, codeAttempts = :z, codeLocked = :f, version = version + :one, updatedAt = :now",
            ExpressionAttributeValues={
                ":v": expected_version, ":dc": new_code, ":z": 0, ":f": False, ":one": 1, ":now": now,
            },
        )
        return _resp(200, {"case": _enrich_case(_get_case(case_id), include_secret=True)})  # type: ignore[arg-type]

    if action == "shelter-confirm-arrival":
        if not _check_role(event, ("shelter",)):
            return _resp(401, {"error": "Shelter passcode required."})
        shelter_id = str(body.get("shelterId") or "").strip()
        if case_type != "TRANSFER" or status != "IN_TRANSIT" or case_item.get("resourceId") != shelter_id:
            return _resp(409, {"error": "Case is not IN_TRANSIT to this shelter."})
        try:
            ddb_client.transact_write_items(
                TransactItems=[
                    {
                        "Update": {
                            "TableName": TABLE_NAME,
                            "Key": {"PK": {"S": f"CASE#{case_id}"}, "SK": {"S": "META"}},
                            "ConditionExpression": "version = :v AND #st = :it AND resourceId = :sid",
                            "UpdateExpression": (
                                "SET #st = :closed, closureNote = :cn, resourceId = :null, "
                                "version = version + :one, updatedAt = :now"
                            ),
                            "ExpressionAttributeNames": {"#st": "status"},
                            "ExpressionAttributeValues": {
                                ":v": {"N": str(expected_version)},
                                ":it": {"S": "IN_TRANSIT"},
                                ":sid": {"S": shelter_id},
                                ":closed": {"S": "CLOSED"},
                                ":cn": {"S": "shelter_arrival"},
                                ":null": {"NULL": True},
                                ":one": {"N": "1"},
                                ":now": {"S": now},
                            },
                        }
                    },
                    {
                        "Update": {
                            "TableName": TABLE_NAME,
                            "Key": {"PK": {"S": f"RES#{shelter_id}"}, "SK": {"S": "META"}},
                            "ConditionExpression": "heldCount >= :q AND freeCount >= :q",
                            "UpdateExpression": "SET heldCount = heldCount - :q, freeCount = freeCount - :q",
                            "ExpressionAttributeValues": {":q": {"N": str(quantity)}},
                        }
                    },
                ]
            )
        except ClientError as exc:
            if exc.response["Error"]["Code"] == "TransactionCanceledException":
                return _resp(409, {"error": "Case changed concurrently; please refresh."})
            raise
        auth_user = _get_auth_user(event)
        if auth_user and auth_user.get("role") == "shelter":
            _increment_closed_count(str(auth_user["u"]))
        _increment_closed_count(case_item.get("volunteerUsername"))
        _increment_closed_count(case_item.get("reporterUsername"))
        return _resp(200, {"case": _enrich_case(_get_case(case_id))})  # type: ignore[arg-type]

    if action == "person-declines-shelter":
        if not _check_role(event, ("volunteer", "shelter")):
            return _resp(401, {"error": "Passcode required."})
        if case_type != "TRANSFER" or status not in ACTIVE_STATUSES or status == "WAITING":
            return _resp(409, {"error": "Person declines shelter applies to active transfer cases with a shelter step."})

        held_rid = case_item.get("resourceId")
        new_code = _gen_delivery_code()
        tx_items: list[dict[str, Any]] = [
            {
                "Update": {
                    "TableName": TABLE_NAME,
                    "Key": {"PK": {"S": f"CASE#{case_id}"}, "SK": {"S": "META"}},
                    "ConditionExpression": (
                        "version = :v AND #st = :expSt AND "
                        + ("resourceId = :rid" if held_rid else "attribute_not_exists(resourceId) OR resourceId = :null")
                    ),
                    "UpdateExpression": (
                        "SET #tp = :bl, #st = :w, resourceId = :null, resourceName = :null, "
                        "volunteer = :null, followUpFlag = :tr, consent = :fl, deliveryCode = :dc, "
                        "codeAttempts = :z, codeLocked = :fl, awaitingShelterSince = :null, "
                        "inTransitSince = :null, version = version + :one, updatedAt = :now"
                    ),
                    "ExpressionAttributeNames": {"#st": "status", "#tp": "type"},
                    "ExpressionAttributeValues": {
                        ":v": {"N": str(expected_version)},
                        ":expSt": {"S": status},
                        ":bl": {"S": "BLANKET"},
                        ":w": {"S": "WAITING"},
                        ":null": {"NULL": True},
                        ":tr": {"BOOL": True},
                        ":fl": {"BOOL": False},
                        ":dc": {"S": new_code},
                        ":z": {"N": "0"},
                        ":one": {"N": "1"},
                        ":now": {"S": now},
                        **({":rid": {"S": held_rid}} if held_rid else {}),
                    },
                }
            }
        ]
        if held_rid:
            tx_items.append(
                {
                    "Update": {
                        "TableName": TABLE_NAME,
                        "Key": {"PK": {"S": f"RES#{held_rid}"}, "SK": {"S": "META"}},
                        "ConditionExpression": "heldCount >= :q",
                        "UpdateExpression": "SET heldCount = heldCount - :q, availableCount = availableCount + :q",
                        "ExpressionAttributeValues": {":q": {"N": str(quantity)}},
                    }
                }
            )
        try:
            ddb_client.transact_write_items(TransactItems=tx_items)
        except ClientError as exc:
            if exc.response["Error"]["Code"] == "TransactionCanceledException":
                return _resp(409, {"error": "Case changed concurrently; please refresh."})
            raise

        updated = _try_reserve_for_existing_case(
            case_id, expected_version + 1, "WAITING",
            case_item["zone"], "BLANKET", quantity, [],
        )
        return _resp(200, {"case": _enrich_case(updated)})

    if action == "cancel":
        if not _check_role(event, ("volunteer",)):
            return _resp(401, {"error": "Volunteer passcode required."})
        reason = str(body.get("reason") or "").strip()
        person_left = bool(body.get("personLeft"))
        if not reason:
            return _resp(400, {"error": "Cancellation reason is required."})
        if status not in ACTIVE_STATUSES:
            return _resp(409, {"error": f"Cannot cancel case in {status}."})

        held_rid = case_item.get("resourceId")
        new_follow_up = bool(case_item.get("followUpFlag")) or person_left
        tx_items = [
            {
                "Update": {
                    "TableName": TABLE_NAME,
                    "Key": {"PK": {"S": f"CASE#{case_id}"}, "SK": {"S": "META"}},
                    "ConditionExpression": (
                        "version = :v AND #st = :expSt AND "
                        + ("resourceId = :rid" if held_rid else "(attribute_not_exists(resourceId) OR resourceId = :null)")
                    ),
                    "UpdateExpression": (
                        "SET #st = :can, cancelReason = :cr, followUpFlag = :fu, "
                        "resourceId = :null, version = version + :one, updatedAt = :now"
                    ),
                    "ExpressionAttributeNames": {"#st": "status"},
                    "ExpressionAttributeValues": {
                        ":v": {"N": str(expected_version)},
                        ":expSt": {"S": status},
                        ":can": {"S": "CANCELLED"},
                        ":cr": {"S": reason},
                        ":fu": {"BOOL": new_follow_up},
                        ":null": {"NULL": True},
                        ":one": {"N": "1"},
                        ":now": {"S": now},
                        **({":rid": {"S": held_rid}} if held_rid else {}),
                    },
                }
            }
        ]
        if held_rid:
            tx_items.append(
                {
                    "Update": {
                        "TableName": TABLE_NAME,
                        "Key": {"PK": {"S": f"RES#{held_rid}"}, "SK": {"S": "META"}},
                        "ConditionExpression": "heldCount >= :q",
                        "UpdateExpression": "SET heldCount = heldCount - :q, availableCount = availableCount + :q",
                        "ExpressionAttributeValues": {":q": {"N": str(quantity)}},
                    }
                }
            )
        try:
            ddb_client.transact_write_items(TransactItems=tx_items)
        except ClientError as exc:
            if exc.response["Error"]["Code"] == "TransactionCanceledException":
                return _resp(409, {"error": "Case changed concurrently; please refresh."})
            raise
        return _resp(200, {"case": _enrich_case(_get_case(case_id))})  # type: ignore[arg-type]

    if action == "refer-emergency":
        if not _check_role(event, ("volunteer", "shelter")):
            return _resp(401, {"error": "Passcode required."})
        emergency_type = str(body.get("emergencyType") or "").strip().upper()
        if emergency_type not in ("MEDICAL", "CHILD_ALONE"):
            return _resp(400, {"error": "emergencyType must be MEDICAL or CHILD_ALONE."})
        if status not in ACTIVE_STATUSES:
            return _resp(409, {"error": f"Cannot refer case in {status}."})

        target = "112 / 108" if emergency_type == "MEDICAL" else "1098 / 112"
        held_rid = case_item.get("resourceId")
        tx_items = [
            {
                "Update": {
                    "TableName": TABLE_NAME,
                    "Key": {"PK": {"S": f"CASE#{case_id}"}, "SK": {"S": "META"}},
                    "ConditionExpression": (
                        "version = :v AND #st = :expSt AND "
                        + ("resourceId = :rid" if held_rid else "(attribute_not_exists(resourceId) OR resourceId = :null)")
                    ),
                    "UpdateExpression": (
                        "SET #st = :ref, referralReason = :rr, referralTarget = :rt, "
                        "resourceId = :null, version = version + :one, updatedAt = :now"
                    ),
                    "ExpressionAttributeNames": {"#st": "status"},
                    "ExpressionAttributeValues": {
                        ":v": {"N": str(expected_version)},
                        ":expSt": {"S": status},
                        ":ref": {"S": "REFERRED"},
                        ":rr": {"S": emergency_type},
                        ":rt": {"S": target},
                        ":null": {"NULL": True},
                        ":one": {"N": "1"},
                        ":now": {"S": now},
                        **({":rid": {"S": held_rid}} if held_rid else {}),
                    },
                }
            }
        ]
        if held_rid:
            tx_items.append(
                {
                    "Update": {
                        "TableName": TABLE_NAME,
                        "Key": {"PK": {"S": f"RES#{held_rid}"}, "SK": {"S": "META"}},
                        "ConditionExpression": "heldCount >= :q",
                        "UpdateExpression": "SET heldCount = heldCount - :q, availableCount = availableCount + :q",
                        "ExpressionAttributeValues": {":q": {"N": str(quantity)}},
                    }
                }
            )
        try:
            ddb_client.transact_write_items(TransactItems=tx_items)
        except ClientError as exc:
            if exc.response["Error"]["Code"] == "TransactionCanceledException":
                return _resp(409, {"error": "Case changed concurrently; please refresh."})
            raise
        return _resp(200, {"case": _enrich_case(_get_case(case_id))})  # type: ignore[arg-type]

    if action == "bulk-followup":
        if not _check_role(event, ("volunteer",)):
            return _resp(401, {"error": "Volunteer passcode required."})
        if case_type != "BLANKET" or not case_item.get("moreThanFive"):
            return _resp(409, {"error": "Bulk follow-up applies only to 5+ blanket cases."})
        if status not in ("CLAIMED", "IN_TRANSIT", "CLOSED"):
            return _resp(409, {"error": "Claim or deliver the starter batch on-site before dispatching remaining blankets."})
        if case_item.get("bulkFollowupCreated"):
            return _resp(409, {"error": "Remaining bulk follow-up batch was already created for this case."})

        default_rem = max(1, (int(case_item["estimatedTotal"]) - quantity) if case_item.get("estimatedTotal") else 15)
        try:
            rem_qty = int(body.get("remainingQty") if body.get("remainingQty") is not None else default_rem)
        except (TypeError, ValueError):
            return _resp(400, {"error": "remainingQty must be an integer."})
        if rem_qty < 1 or rem_qty > 50:
            return _resp(400, {"error": "remainingQty must be between 1 and 50."})

        followup_id = _gen_case_id()
        followup_token = secrets.token_urlsafe(16)
        followup_code = _gen_delivery_code()
        followup_item = {
            "PK": f"CASE#{followup_id}",
            "SK": "META",
            "GSI1PK": "CASES",
            "GSI1SK": f"{now}#{followup_id}",
            "entityType": "CASE",
            "caseId": followup_id,
            "requestId": f"bulk-{case_id}-{followup_id}",
            "type": "BLANKET",
            "status": "WAITING",
            "version": 1,
            "zone": case_item["zone"],
            "landmark": case_item["landmark"],
            "quantity": rem_qty,
            "consent": False,
            "resourceId": None,
            "resourceName": None,
            "excludedShelters": [],
            "volunteer": None,
            "reporterUsername": case_item.get("reporterUsername"),
            "reporterDisplayName": case_item.get("reporterDisplayName"),
            "reporterPhone": case_item.get("reporterPhone"),
            "followUpFlag": False,
            "moreThanFive": False,
            "estimatedTotal": None,
            "parentCaseId": case_id,
            "verifiedBulk": True,
            "bulkFollowupCreated": False,
            "deliveryCode": followup_code,
            "codeAttempts": 0,
            "codeLocked": False,
            "reporterToken": followup_token,
            "referralReason": None,
            "referralTarget": None,
            "cancelReason": None,
            "closureNote": None,
            "notes": f"On-site verified bulk follow-up for {case_id} ({rem_qty} remaining blankets)",
            "createdAt": now,
            "updatedAt": now,
            "awaitingShelterSince": None,
            "inTransitSince": None,
        }
        try:
            ddb_client.transact_write_items(
                TransactItems=[
                    {
                        "Update": {
                            "TableName": TABLE_NAME,
                            "Key": {"PK": {"S": f"CASE#{case_id}"}, "SK": {"S": "META"}},
                            "ConditionExpression": "version = :v AND (attribute_not_exists(bulkFollowupCreated) OR bulkFollowupCreated = :fl)",
                            "UpdateExpression": "SET bulkFollowupCreated = :tr, version = version + :one, updatedAt = :now",
                            "ExpressionAttributeValues": {
                                ":v": {"N": str(expected_version)},
                                ":fl": {"BOOL": False},
                                ":tr": {"BOOL": True},
                                ":one": {"N": "1"},
                                ":now": {"S": now},
                            },
                        }
                    },
                    {
                        "Put": {
                            "TableName": TABLE_NAME,
                            "Item": _to_ddb_item(followup_item),
                            "ConditionExpression": "attribute_not_exists(PK)",
                        }
                    },
                ]
            )
        except ClientError as exc:
            if exc.response["Error"]["Code"] == "TransactionCanceledException":
                return _resp(409, {"error": "Case changed concurrently; please refresh."})
            raise

        reserved_followup = _try_reserve_for_existing_case(
            followup_id, 1, "WAITING",
            case_item["zone"], "BLANKET", rem_qty, [],
        )
        return _resp(201, {
            "case": _enrich_case(_get_case(case_id)),  # type: ignore[arg-type]
            "followupCase": _enrich_case(reserved_followup),
        })

    return _resp(404, {"error": f"Unknown action: {action}"})


def _run_overdue_sweep() -> dict[str, Any]:
    now_dt = dt.datetime.now(dt.timezone.utc)
    now_iso = now_dt.isoformat()
    cases = _list_all_cases()

    active_count = 0
    overdue_ids: list[str] = []

    for item in cases:
        st = item.get("status")
        if st in ACTIVE_STATUSES:
            active_count += 1
        since_str = (
            item.get("awaitingShelterSince") if st == "AWAITING_SHELTER"
            else item.get("inTransitSince") if st == "IN_TRANSIT"
            else None
        )
        since_dt = _parse_iso(since_str)
        if since_dt and (now_dt - since_dt).total_seconds() >= OVERDUE_SECONDS:
            cid = item["caseId"]
            overdue_ids.append(cid)
            if not item.get("overdueEscalatedAt"):
                try:
                    _table().update_item(
                        Key={"PK": f"CASE#{cid}", "SK": "META"},
                        ConditionExpression="#st IN (:aw, :it) AND attribute_not_exists(overdueEscalatedAt)",
                        UpdateExpression="SET overdueEscalatedAt = :now",
                        ExpressionAttributeNames={"#st": "status"},
                        ExpressionAttributeValues={
                            ":aw": "AWAITING_SHELTER",
                            ":it": "IN_TRANSIT",
                            ":now": now_iso,
                        },
                    )
                except ClientError:
                    pass

    cw_client.put_metric_data(
        Namespace="RaenBaseraRun",
        MetricData=[
            {"MetricName": "ActiveCases", "Value": float(active_count), "Unit": "Count"},
            {"MetricName": "OverdueCases", "Value": float(len(overdue_ids)), "Unit": "Count"},
        ],
    )
    print(f"Overdue sweep complete: active={active_count}, overdue={len(overdue_ids)}, ids={overdue_ids}")
    return {"activeCases": active_count, "overdueCases": len(overdue_ids), "overdueCaseIds": overdue_ids}


def _enrich_invite(item: dict[str, Any]) -> dict[str, Any]:
    now_dt = dt.datetime.now(dt.timezone.utc)
    exp_dt = _parse_iso(item.get("expiresAt"))
    expired = bool(exp_dt and now_dt >= exp_dt)
    used = bool(item.get("usedAt"))
    revoked = bool(item.get("revoked"))
    status = "USED" if used else "REVOKED" if revoked else "EXPIRED" if expired else "ACTIVE"
    return {
        "code": item["code"],
        "role": item["role"],
        "note": item.get("note") or "",
        "status": status,
        "createdAt": item.get("createdAt"),
        "expiresAt": item.get("expiresAt"),
        "usedAt": item.get("usedAt"),
        "usedBy": item.get("usedBy"),
        "revoked": revoked,
    }


def _handle_signup(body: dict[str, Any]) -> dict[str, Any]:
    username = str(body.get("username") or "").strip().lower()
    display_name = str(body.get("displayName") or "").strip()
    password = str(body.get("password") or "")
    role = str(body.get("role") or "reporter").strip().lower()
    invite_code = str(body.get("inviteCode") or "").strip()
    affiliation = str(body.get("affiliation") or "").strip()[:120]
    phone, phone_err = _clean_phone(body.get("phone"))

    if not re.match(r"^[a-z0-9_-]{3,24}$", username):
        return _resp(400, {"error": "Username must be 3-24 characters (letters, numbers, _ or -)."})
    if len(display_name) < 2:
        return _resp(400, {"error": "Display name must be at least 2 characters."})
    if len(password) < 6:
        return _resp(400, {"error": "Password must be at least 6 characters."})
    if phone_err:
        return _resp(400, {"error": phone_err})
    if role not in ("reporter", "volunteer", "shelter"):
        return _resp(400, {"error": "Role must be reporter, volunteer, or shelter."})

    now_dt = dt.datetime.now(dt.timezone.utc)
    now = now_dt.isoformat()
    account_status = "APPROVED"
    invite_used_ref: str | None = None
    consume_invite_key: str | None = None

    if role in ("volunteer", "shelter"):
        if not invite_code:
            account_status = "PENDING"
        elif (role == "volunteer" and secrets.compare_digest(invite_code, VOLUNTEER_PASSCODE)) or (
            role == "shelter" and secrets.compare_digest(invite_code, SHELTER_PASSCODE)
        ):
            invite_used_ref = "TEAM_PASSCODE"
        else:
            norm_code = invite_code.upper()
            inv = _table().get_item(Key={"PK": f"INVITE#{norm_code}", "SK": "META"}).get("Item")
            if not inv:
                return _resp(
                    403,
                    {
                        "error": (
                            f"Invalid {role} onboarding code. Leave it blank to submit an "
                            "approval request to the City Coordinator."
                        )
                    },
                )
            if inv.get("role") != role:
                return _resp(403, {"error": f"This invite code is for {inv.get('role')} accounts, not {role}."})
            if inv.get("revoked") or inv.get("usedAt"):
                return _resp(403, {"error": "This invite code has already been used or revoked."})
            exp_dt = _parse_iso(inv.get("expiresAt"))
            if exp_dt and now_dt >= exp_dt:
                return _resp(403, {"error": "This invite code has expired. Request a new code from the Coordinator."})
            invite_used_ref = norm_code
            consume_invite_key = norm_code

    salt_hex = secrets.token_hex(16)
    pw_hash = _hash_password(password, salt_hex)
    user_item = {
        "PK": f"USER#{username}",
        "SK": "META",
        "GSI1PK": "USERS",
        "GSI1SK": f"{now}#{username}",
        "entityType": "USER",
        "username": username,
        "displayName": display_name[:60],
        "role": role,
        "phone": phone,
        "accountStatus": account_status,
        "affiliation": affiliation,
        "inviteCodeUsed": invite_used_ref,
        "passwordSalt": salt_hex,
        "passwordHash": pw_hash,
        "closedCount": 0,
        "createdAt": now,
    }

    if consume_invite_key:
        try:
            ddb_client.transact_write_items(
                TransactItems=[
                    {
                        "Put": {
                            "TableName": TABLE_NAME,
                            "Item": _to_ddb_item(user_item),
                            "ConditionExpression": "attribute_not_exists(PK)",
                        }
                    },
                    {
                        "Update": {
                            "TableName": TABLE_NAME,
                            "Key": {"PK": {"S": f"INVITE#{consume_invite_key}"}, "SK": {"S": "META"}},
                            "ConditionExpression": "attribute_exists(PK) AND attribute_not_exists(usedAt) AND (attribute_not_exists(revoked) OR revoked = :f)",
                            "UpdateExpression": "SET usedAt = :now, usedBy = :u",
                            "ExpressionAttributeValues": {
                                ":f": {"BOOL": False},
                                ":now": {"S": now},
                                ":u": {"S": username},
                            },
                        }
                    },
                ]
            )
        except ClientError as exc:
            if exc.response["Error"]["Code"] == "TransactionCanceledException":
                if _table().get_item(Key={"PK": f"USER#{username}", "SK": "META"}).get("Item"):
                    return _resp(409, {"error": "That username is already taken."})
                return _resp(403, {"error": "This invite code was just used or revoked."})
            raise
    else:
        try:
            _table().put_item(Item=user_item, ConditionExpression="attribute_not_exists(PK)")
        except ClientError as exc:
            if exc.response["Error"]["Code"] == "ConditionalCheckFailedException":
                return _resp(409, {"error": "That username is already taken."})
            raise

    token = _sign_token(username, display_name[:60], role)
    return _resp(201, {"token": token, "user": _public_user(user_item)})


def _handle_login(body: dict[str, Any]) -> dict[str, Any]:
    username = str(body.get("username") or "").strip().lower()
    password = str(body.get("password") or "")
    if not username or not password:
        return _resp(400, {"error": "Username and password are required."})

    user_item = _table().get_item(Key={"PK": f"USER#{username}", "SK": "META"}).get("Item")
    if not user_item:
        return _resp(401, {"error": "Invalid username or password."})

    expected = _hash_password(password, str(user_item["passwordSalt"]))
    if not secrets.compare_digest(expected, str(user_item["passwordHash"])):
        return _resp(401, {"error": "Invalid username or password."})

    token = _sign_token(username, str(user_item["displayName"]), str(user_item["role"]))
    return _resp(200, {"token": token, "user": _public_user(user_item)})


def _handle_profile_update(body: dict[str, Any], event: dict[str, Any]) -> dict[str, Any]:
    auth_user = _get_auth_user(event)
    if not auth_user:
        return _resp(401, {"error": "Sign in required."})
    phone, phone_err = _clean_phone(body.get("phone"))
    if phone_err:
        return _resp(400, {"error": phone_err})
    res = _table().update_item(
        Key={"PK": f"USER#{auth_user['u']}", "SK": "META"},
        ConditionExpression="attribute_exists(PK)",
        UpdateExpression="SET phone = :ph",
        ExpressionAttributeValues={":ph": phone},
        ReturnValues="ALL_NEW",
    )
    return _resp(200, {"user": _public_user(res["Attributes"])})


def _handle_coordinator(method: str, parts: list[str], body: dict[str, Any], event: dict[str, Any]) -> dict[str, Any]:
    if method == "POST" and parts == ["coordinator", "verify"]:
        passcode = str(body.get("passcode") or "")
        valid = bool(passcode) and secrets.compare_digest(passcode, COORDINATOR_PASSCODE)
        return _resp(200 if valid else 401, {"valid": valid})

    if not _check_coordinator(event):
        return _resp(401, {"error": "Valid City Coordinator passcode required."})

    if method == "GET" and parts == ["coordinator", "invites"]:
        resp = _table().query(
            IndexName="GSI1",
            KeyConditionExpression=Key("GSI1PK").eq("INVITES"),
            ScanIndexForward=False,
            Limit=60,
        )
        return _resp(200, {"invites": [_enrich_invite(i) for i in resp.get("Items", [])]})

    if method == "POST" and parts == ["coordinator", "invites"]:
        role = str(body.get("role") or "volunteer").strip().lower()
        note = str(body.get("note") or "").strip()[:120]
        if role not in ("volunteer", "shelter"):
            return _resp(400, {"error": "Invite role must be volunteer or shelter."})
        try:
            hours = int(body.get("expiresHours") or 24)
        except (TypeError, ValueError):
            return _resp(400, {"error": "expiresHours must be an integer."})
        hours = max(1, min(168, hours))

        prefix = "RB-VOL" if role == "volunteer" else "RB-SHL"
        code = f"{prefix}-{secrets.token_hex(3).upper()}"
        now_dt = dt.datetime.now(dt.timezone.utc)
        now = now_dt.isoformat()
        expires_at = (now_dt + dt.timedelta(hours=hours)).isoformat()
        inv_item = {
            "PK": f"INVITE#{code}",
            "SK": "META",
            "GSI1PK": "INVITES",
            "GSI1SK": f"{now}#{code}",
            "entityType": "INVITE",
            "code": code,
            "role": role,
            "note": note,
            "createdAt": now,
            "expiresAt": expires_at,
            "revoked": False,
        }
        _table().put_item(Item=inv_item, ConditionExpression="attribute_not_exists(PK)")
        return _resp(201, {"invite": _enrich_invite(inv_item)})

    if method == "POST" and len(parts) == 4 and parts[1] == "invites" and parts[3] == "revoke":
        code = parts[2].strip().upper()
        now = _now_iso()
        try:
            res = _table().update_item(
                Key={"PK": f"INVITE#{code}", "SK": "META"},
                ConditionExpression="attribute_exists(PK) AND attribute_not_exists(usedAt)",
                UpdateExpression="SET revoked = :t, revokedAt = :now",
                ExpressionAttributeValues={":t": True, ":now": now},
                ReturnValues="ALL_NEW",
            )
            return _resp(200, {"invite": _enrich_invite(res["Attributes"])})
        except ClientError as exc:
            if exc.response["Error"]["Code"] == "ConditionalCheckFailedException":
                return _resp(409, {"error": "Invite does not exist or has already been used."})
            raise

    if method == "GET" and parts == ["coordinator", "applications"]:
        resp = _table().query(
            IndexName="GSI1",
            KeyConditionExpression=Key("GSI1PK").eq("USERS"),
            ScanIndexForward=False,
            Limit=100,
        )
        apps = [
            _public_user(u)
            for u in resp.get("Items", [])
            if u.get("role") in ("volunteer", "shelter")
        ]
        apps.sort(key=lambda u: (0 if u["accountStatus"] == "PENDING" else 1, u.get("createdAt") or ""), reverse=False)
        return _resp(200, {"applications": apps})

    if method == "POST" and len(parts) == 4 and parts[1] == "applications" and parts[3] == "decide":
        uname = parts[2].strip().lower()
        decision = str(body.get("decision") or "").strip().lower()
        note = str(body.get("note") or "").strip()[:160]
        if decision not in ("approve", "reject"):
            return _resp(400, {"error": "decision must be approve or reject."})
        new_status = "APPROVED" if decision == "approve" else "REJECTED"
        now = _now_iso()
        try:
            res = _table().update_item(
                Key={"PK": f"USER#{uname}", "SK": "META"},
                ConditionExpression="attribute_exists(PK)",
                UpdateExpression="SET accountStatus = :st, decidedAt = :now, decisionNote = :dn",
                ExpressionAttributeValues={":st": new_status, ":now": now, ":dn": note},
                ReturnValues="ALL_NEW",
            )
            return _resp(200, {"user": _public_user(res["Attributes"])})
        except ClientError as exc:
            if exc.response["Error"]["Code"] == "ConditionalCheckFailedException":
                return _resp(404, {"error": "Applicant account not found."})
            raise

    return _resp(404, {"error": f"Coordinator route not found: {method} /{'/'.join(parts)}"})


def lambda_handler(event: dict[str, Any], context: Any) -> dict[str, Any]:
    if event.get("source") == "aws.events" or event.get("detail-type") == "Scheduled Event":
        return _run_overdue_sweep()

    method = event.get("requestContext", {}).get("http", {}).get("method", "GET")
    path = event.get("rawPath", "/")
    parts = [p for p in path.strip("/").split("/") if p]
    body = _parse_body(event) if method != "GET" else {}

    if parts and parts[0] == "coordinator":
        return _handle_coordinator(method, parts, body, event)

    if method == "POST" and parts == ["auth", "signup"]:
        return _handle_signup(body)

    if method == "POST" and parts == ["auth", "login"]:
        return _handle_login(body)

    if method == "GET" and parts == ["auth", "me"]:
        auth_user = _get_auth_user(event)
        if not auth_user:
            return _resp(401, {"error": "Sign in required."})
        user_item = _table().get_item(Key={"PK": f"USER#{auth_user['u']}", "SK": "META"}).get("Item")
        if not user_item:
            return _resp(404, {"error": "Account not found."})
        return _resp(200, {"user": _public_user(user_item)})

    if method == "POST" and parts == ["auth", "profile"]:
        return _handle_profile_update(body, event)

    if method == "POST" and parts == ["auth", "verify"]:
        role = str(body.get("role") or "").lower()
        passcode = str(body.get("passcode") or "")
        valid = (
            (role == "volunteer" and secrets.compare_digest(passcode, VOLUNTEER_PASSCODE))
            or (role == "shelter" and secrets.compare_digest(passcode, SHELTER_PASSCODE))
        )
        return _resp(200 if valid else 401, {"valid": valid, "role": role})

    if method == "GET" and parts == ["resources"]:
        qs = event.get("queryStringParameters") or {}
        items = _list_resources(resource_type=qs.get("type"), zone=qs.get("zone"))
        return _resp(200, {"resources": items})

    if method == "POST" and len(parts) == 3 and parts[0] == "resources" and parts[2] == "stock":
        return _handle_update_stock(parts[1], body, event)

    if method == "GET" and parts == ["cases", "mine"]:
        auth_user = _get_auth_user(event)
        if not auth_user:
            return _resp(401, {"error": "Sign in required to view your reported cases."})
        uname = str(auth_user["u"])
        mine = [
            _enrich_case(c, include_secret=True)
            for c in _list_all_cases()
            if c.get("reporterUsername") == uname
        ]
        return _resp(200, {"cases": mine})

    if method == "GET" and parts == ["cases", "duplicates"]:
        qs = event.get("queryStringParameters") or {}
        dup_ids = _find_duplicate_cases(str(qs.get("zone") or ""), str(qs.get("landmark") or ""))
        return _resp(200, {"duplicateWarning": len(dup_ids) > 0, "duplicateCaseIds": dup_ids})

    if method == "GET" and parts == ["cases"]:
        is_staff = bool(_check_role(event, ("volunteer", "shelter")))
        cases = [_enrich_case(c, include_secret=False, include_contact=is_staff) for c in _list_all_cases()]
        return _resp(200, {"cases": cases})

    if method == "POST" and parts == ["cases"]:
        return _handle_create_case(body, event)

    if method == "GET" and len(parts) == 2 and parts[0] == "cases":
        case_item = _get_case(parts[1])
        if not case_item:
            return _resp(404, {"error": "Case not found."})
        qs = event.get("queryStringParameters") or {}
        token = _headers(event).get("x-reporter-token") or qs.get("token") or ""
        if token and secrets.compare_digest(token, str(case_item.get("reporterToken") or "")):
            return _resp(200, {"case": _enrich_case(case_item, include_secret=True)})
        if _check_role(event, ("volunteer", "shelter")):
            return _resp(200, {"case": _enrich_case(case_item, include_secret=False, include_contact=True)})
        return _resp(401, {"error": "Valid private case token or role passcode required."})

    if method == "POST" and len(parts) == 3 and parts[0] == "cases":
        return _handle_case_action(parts[1], parts[2], body, event)

    return _resp(404, {"error": f"Route not found: {method} {path}"})
