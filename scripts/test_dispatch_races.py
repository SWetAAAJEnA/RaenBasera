import argparse
import concurrent.futures
import json
import urllib.error
import urllib.request
import uuid


def call_api(base_url: str, method: str, path: str, body=None, passcode: str = "", token: str = ""):
    url = base_url.rstrip("/") + path
    headers = {"Content-Type": "application/json"}
    if passcode:
        headers["x-role-passcode"] = passcode
    if token:
        headers["x-reporter-token"] = token
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as err:
        raw = err.read().decode("utf-8")
        try:
            payload = json.loads(raw)
        except Exception:
            payload = {"raw": raw}
        return err.code, payload


def main():
    parser = argparse.ArgumentParser(description="Verify RaenBasera Run Section 7 locking & workflow tests")
    parser.add_argument("--api", required=True, help="API Gateway base URL")
    parser.add_argument("--vol-pass", default="vol-demo-2026")
    parser.add_argument("--shelter-pass", default="shelter-demo-2026")
    args = parser.parse_args()

    api = args.api
    vp = args.vol_pass
    sp = args.shelter_pass

    print("1) Testing two volunteers claiming the same OPEN case...")
    _, created = call_api(api, "POST", "/cases", {
        "requestId": uuid.uuid4().hex,
        "type": "BLANKET",
        "zone": "CENTRAL_MARKET",
        "landmark": "Test Claim Race Gate",
        "quantity": 1,
    })
    c1 = created["case"]
    assert c1["status"] == "OPEN", c1
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        f1 = pool.submit(call_api, api, "POST", f"/cases/{c1['caseId']}/claim", {"volunteer": "Asha", "version": c1["version"]}, vp)
        f2 = pool.submit(call_api, api, "POST", f"/cases/{c1['caseId']}/claim", {"volunteer": "Ravi", "version": c1["version"]}, vp)
        results = [f1.result()[0], f2.result()[0]]
    assert sorted(results) == [200, 409], f"Expected [200, 409], got {results}"
    print("   PASS: One volunteer succeeded (200), one blocked (409).")
    # Cleanup cancel
    _, cur = call_api(api, "GET", f"/cases/{c1['caseId']}", passcode=vp)
    call_api(api, "POST", f"/cases/{c1['caseId']}/cancel", {"reason": "test cleanup", "version": cur["case"]["version"]}, vp)

    print("2) Testing two cases competing for the last bed in RIVERFRONT_GHAT (1 bed)...")
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        g1 = pool.submit(call_api, api, "POST", "/cases", {
            "requestId": uuid.uuid4().hex, "type": "TRANSFER", "zone": "RIVERFRONT_GHAT",
            "landmark": "Last Bed Race A", "quantity": 1, "consent": True,
        })
        g2 = pool.submit(call_api, api, "POST", "/cases", {
            "requestId": uuid.uuid4().hex, "type": "TRANSFER", "zone": "RIVERFRONT_GHAT",
            "landmark": "Last Bed Race B", "quantity": 1, "consent": True,
        })
        r1 = g1.result()[1]["case"]
        r2 = g2.result()[1]["case"]
    statuses = sorted([r1["status"], r2["status"]])
    assert statuses == ["AWAITING_SHELTER", "WAITING"], f"Expected AWAITING_SHELTER + WAITING, got {statuses}"
    print("   PASS: Only one got the last bed; the other went to WAITING.")
    for rc in (r1, r2):
        call_api(api, "POST", f"/cases/{rc['caseId']}/cancel", {"reason": "test cleanup", "version": rc["version"]}, vp)

    print("3 & 4) Testing declined/re-matched transfer releases bed and late Accept is rejected...")
    _, tr = call_api(api, "POST", "/cases", {
        "requestId": uuid.uuid4().hex, "type": "TRANSFER", "zone": "NORTH_STATION",
        "landmark": "Decline Rematch Spot", "quantity": 1, "consent": True,
    })
    tc = tr["case"]
    first_shelter = tc["resourceId"]
    first_version = tc["version"]
    st, rematched = call_api(api, "POST", f"/cases/{tc['caseId']}/shelter-decline", {
        "shelterId": first_shelter, "version": first_version,
    }, sp)
    assert st == 200, rematched
    assert rematched["case"]["resourceId"] != first_shelter
    late_st, _ = call_api(api, "POST", f"/cases/{tc['caseId']}/shelter-accept", {
        "shelterId": first_shelter, "version": first_version,
    }, sp)
    assert late_st == 409, f"Expected 409 for late accept, got {late_st}"
    print("   PASS: Declined bed released, re-matched to next shelter, and late Accept rejected (409).")
    call_api(api, "POST", f"/cases/{tc['caseId']}/cancel", {"reason": "test cleanup", "version": rematched["case"]["version"]}, vp)

    print("5) Testing REFERRED case cannot be dispatched...")
    _, ref = call_api(api, "POST", "/cases", {
        "requestId": uuid.uuid4().hex, "type": "BLANKET", "zone": "OLD_BUS_STAND",
        "landmark": "Emergency Test", "quantity": 1, "medicalEmergency": True,
    })
    rc = ref["case"]
    assert rc["status"] == "REFERRED"
    cl_st, _ = call_api(api, "POST", f"/cases/{rc['caseId']}/claim", {"volunteer": "Asha", "version": rc["version"]}, vp)
    assert cl_st == 409, f"Expected 409 on REFERRED claim, got {cl_st}"
    print("   PASS: REFERRED case blocked from dispatch.")

    print("6) Testing AI failure fallback & manual intake...")
    st_ai, ai_res = call_api(api, "POST", "/intake/analyze", {"audioKey": "voice/missing-file.webm"})
    assert st_ai == 200 and ai_res.get("aiFailed") is True, ai_res
    print("   PASS: Intake returns graceful aiFailed=True fallback.")

    print("7) Testing 3 wrong delivery codes lock entry and reporter can reset/confirm...")
    _, bl = call_api(api, "POST", "/cases", {
        "requestId": uuid.uuid4().hex, "type": "BLANKET", "zone": "OLD_BUS_STAND",
        "landmark": "Code Lock Test", "quantity": 1,
    })
    bc = bl["case"]
    token = bc["reporterToken"]
    secret_code = bc["deliveryCode"]
    _, bc = call_api(api, "POST", f"/cases/{bc['caseId']}/claim", {"volunteer": "Asha", "version": bc["version"]}, vp)
    bc = bc["case"]
    _, bc = call_api(api, "POST", f"/cases/{bc['caseId']}/pickup", {"version": bc["version"]}, vp)
    bc = bc["case"]
    assert "deliveryCode" not in bc, "Volunteer responses must never include deliveryCode!"
    wrong_code = "0000" if secret_code != "0000" else "9999"
    for _ in range(3):
        _, wrong_res = call_api(api, "POST", f"/cases/{bc['caseId']}/close-blanket", {
            "mode": "code", "code": wrong_code, "version": bc["version"],
        }, vp)
        bc = wrong_res["case"]
    assert bc["codeLocked"] is True, bc
    lock_st, _ = call_api(api, "POST", f"/cases/{bc['caseId']}/close-blanket", {
        "mode": "code", "code": secret_code, "version": bc["version"],
    }, vp)
    assert lock_st == 403, f"Expected 403 when locked, got {lock_st}"
    conf_st, conf_res = call_api(api, "POST", f"/cases/{bc['caseId']}/close-blanket", {
        "mode": "reporter_confirmed", "version": bc["version"],
    }, token=token)
    assert conf_st == 200 and conf_res["case"]["status"] == "CLOSED", conf_res
    print("   PASS: 3 wrong codes locked entry; reporter confirmed closure.")

    print("8) Verifying all resource held counts returned to 0...")
    _, res_list = call_api(api, "GET", "/resources")
    for r in res_list["resources"]:
        assert int(r["heldCount"]) == 0, f"Held count leak on {r['resourceId']}: {r}"
    print("   PASS: Zero leaked holds across all shelters & hubs!")
    print("\nALL 8 SECTION-7 TESTS PASSED!")


if __name__ == "__main__":
    main()
