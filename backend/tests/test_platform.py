import json
import time
import uuid

from tests.conftest import flush_ingest

DESKTOP_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"
MOBILE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"


def ev(name, vid, sid, url, t, pv="pv1", **extra):
    e = {"uuid": str(uuid.uuid4()), "event": name, "timestamp": t, "visitor_id": vid, "session_id": sid,
         "pageview_id": pv, "url": url, "viewport_w": 1280, "viewport_h": 800, "doc_w": 1280, "doc_h": 3000,
         "tz": "Asia/Kolkata"}
    e.update(extra)
    return e


def seed(client, key):
    now = int(time.time() * 1000) - 60_000
    a_sid, b_sid = uuid.uuid4().hex, uuid.uuid4().hex
    a_events = [
        ev("$pageview", "va", a_sid, "https://shop.test/?utm_source=google&utm_medium=cpc", now, "p1", referrer="https://www.google.com/", is_new_visitor=True),
        ev("$click", "va", a_sid, "https://shop.test/", now + 2000, "p1", props={"x": 640, "y": 300, "ex": 0.5, "ey": 0.5, "selector": "#cta", "text": "Buy"}),
        ev("$pageleave", "va", a_sid, "https://shop.test/", now + 5000, "p1", props={"engaged_ms": 5000, "scroll_pct": 60}),
        ev("$pageview", "va", a_sid, "https://shop.test/pricing", now + 5100, "p2"),
        ev("signup_completed", "va", a_sid, "https://shop.test/pricing", now + 9000, "p2", props={"plan": "pro"}),
        ev("$pageleave", "va", a_sid, "https://shop.test/pricing", now + 20000, "p2", props={"engaged_ms": 14000, "scroll_pct": 90}),
        ev("$web_vitals", "va", a_sid, "https://shop.test/pricing", now + 6000, "p2", props={"name": "LCP", "value": 1800}),
        ev("$mousemove", "va", a_sid, "https://shop.test/", now + 3000, "p1", props={"points": [[100, 100, 0], [110, 120, 50]]}),
    ]
    b_events = [
        ev("$pageview", "vb", b_sid, "https://shop.test/", now, "p3", is_new_visitor=True),
        ev("$rageclick", "vb", b_sid, "https://shop.test/", now + 1000, "p3", props={"x": 10, "y": 10, "selector": "#broken", "text": "Go", "clicks": 4}),
        ev("$exception", "vb", b_sid, "https://shop.test/", now + 1500, "p3", props={"message": "TypeError: x is undefined", "source": "app.js"}),
        ev("$pageleave", "vb", b_sid, "https://shop.test/", now + 3000, "p3", props={"engaged_ms": 3000, "scroll_pct": 20}),
    ]
    r = client.post("/ingest/batch", json={"api_key": key, "events": a_events}, headers={"user-agent": DESKTOP_UA})
    assert r.status_code == 200, r.text
    # text/plain body (sendBeacon path)
    r = client.post("/ingest/batch", content=json.dumps({"api_key": key, "events": b_events}), headers={"user-agent": MOBILE_UA, "content-type": "text/plain"})
    assert r.status_code == 200, r.text
    # duplicate retry must be deduplicated
    r = client.post("/ingest/batch", json={"api_key": key, "events": a_events[:1]}, headers={"user-agent": DESKTOP_UA})
    assert r.json()["accepted"] == 0
    flush_ingest()
    return a_sid, b_sid


def q(project):
    return {"project_id": project["project"]["id"]}


def test_auth_refresh_rotation(client, auth):
    a = auth()
    old = a["tokens"]["refresh_token"]
    r = client.post("/auth/refresh", json={"refresh_token": old})
    assert r.status_code == 200
    # reuse of rotated token is rejected
    assert client.post("/auth/refresh", json={"refresh_token": old}).status_code == 401
    assert client.get("/auth/me").status_code == 401


def test_unknown_key_rejected(client):
    r = client.post("/ingest/batch", json={"api_key": "nope", "events": []})
    assert r.status_code == 401


def test_full_analytics_flow(client, project):
    h, pid, key = project["headers"], project["project"]["id"], project["project"]["public_key"]
    r = client.patch(f"/projects/{pid}", json={"settings": {"conversion_events": ["signup_completed"]}}, headers=h)
    assert r.status_code == 200
    a_sid, b_sid = seed(client, key)

    o = client.get("/analytics/overview", params=q(project), headers=h).json()
    m = o["metrics"]
    assert m["visitors"]["value"] == 2
    assert m["sessions"]["value"] == 2
    assert m["pageviews"]["value"] == 3
    assert m["bounce_rate"]["value"] == 50.0  # B: 1 pageview, 3s engaged, no conversion
    assert m["conversion_rate"]["value"] == 50.0
    assert m["avg_engagement_s"]["value"] == 11.0  # (19s + 3s) / 2 â€” only active time counted
    assert sum(p["visitors"] for p in o["timeseries"]) >= 2

    t = client.get("/analytics/traffic", params=q(project), headers=h).json()
    channels = {c["channel"]: c["sessions"] for c in t["channels"]}
    assert channels == {"paid": 1, "direct": 1}
    assert {d["device_type"] for d in t["devices"]} == {"desktop", "mobile"}
    assert t["countries"][0]["country"] == "IN"  # tz fallback

    e = client.get("/analytics/engagement", params=q(project), headers=h).json()
    assert e["frustration"]["rage_clicks"] == 1 and e["frustration"]["errors"] == 1
    assert e["top_rage_elements"][0]["selector"] == "#broken"

    pages = client.get("/analytics/pages", params=q(project), headers=h).json()["pages"]
    assert {p["path"] for p in pages} == {"/", "/pricing"}

    evs = client.get("/analytics/events", params=q(project), headers=h).json()["events"]
    assert any(x["event"] == "signup_completed" and x["is_custom"] for x in evs)
    det = client.get("/analytics/events", params={**q(project), "event": "signup_completed"}, headers=h).json()
    assert det["total"] == 1 and det["properties"][0]["key"] == "plan"

    s = client.get("/analytics/sessions", params=q(project), headers=h).json()
    assert s["total"] == 2
    rage = client.get("/analytics/sessions", params={**q(project), "has_rage": True}, headers=h).json()
    assert [x["session_id"] for x in rage["items"]] == [b_sid]
    filt = client.get("/analytics/sessions", params={**q(project), "filters": json.dumps([{"key": "device_type", "op": "eq", "value": "desktop"}])}, headers=h).json()
    assert filt["total"] == 1 and filt["items"][0]["duration_s"] == 20.0
    d = client.get(f"/analytics/sessions/{a_sid}", params=q(project), headers=h).json()
    assert d["session"]["pageviews"] == 2 and d["events"][0]["event"] == "$pageview"

    f = client.post("/analytics/funnels", json={**q(project), "steps": [
        {"event": "$pageview", "path": "/"}, {"event": "$pageview", "path": "/pricing"}, {"event": "signup_completed"}],
        "breakdown": "device_type"}, headers=h).json()
    assert [st["count"] for st in f["steps"]] == [2, 1, 1]
    assert f["steps"][1]["median_time_from_prev_s"] == 5.1
    assert {b["value"]: b["counts"] for b in f["breakdown"]} == {"desktop": [1, 1, 1], "mobile": [1, 0, 0]}

    ret = client.get("/analytics/retention", params=q(project), headers=h).json()
    assert ret["cohorts"][-1]["size"] == 2

    j = client.get("/analytics/journeys", params={**q(project), "page": "/"}, headers=h).json()
    assert j["top_paths"][0]["sessions"] == 1
    assert {x["path"] for x in j["page"]["next"]} == {"/pricing", "(exit)"}
    assert j["sankey"]["links"][0]["value"] == 1

    p = client.get("/analytics/performance", params=q(project), headers=h).json()
    assert p["vitals"]["lcp"]["p75"] == 1800 and p["vitals"]["lcp"]["good_pct"] == 100.0
    assert p["errors"][0]["message"].startswith("TypeError")

    hc = client.get("/heatmaps/clicks", params={**q(project), "path": "/"}, headers=h).json()
    assert hc["total_clicks"] == 1 and hc["points"][0]["selector"] == "#cta" and hc["points"][0]["ex"] == 0.5
    hs = client.get("/heatmaps/scrolls", params={**q(project), "path": "/"}, headers=h).json()
    assert hs["pageviews"] == 1 and hs["buckets"][12]["reached_pct"] == 100.0  # 60%
    hm = client.get("/heatmaps/movement", params={**q(project), "path": "/"}, headers=h).json()
    assert hm["total_points"] == 2

    ai = client.post("/ai/ask", json={**q(project), "question": "Show sessions with rage clicks on mobile"}, headers=h).json()
    assert ai["evidence"] and ai["sessions"][0]["session_id"] == b_sid
    ins = client.get("/ai/insights", params=q(project), headers=h).json()
    assert "insights" in ins


def test_replay_roundtrip_and_snapshot(client, project):
    h, key = project["headers"], project["project"]["public_key"]
    a_sid, _ = seed(client, key)
    t = int(time.time() * 1000) - 50_000
    rr = [
        {"type": 1, "data": {"v": 1, "href": "https://shop.test/", "width": 1280, "height": 800}, "timestamp": t},
        {"type": 2, "data": {"node": {"id": 1, "t": 9, "c": []}, "scroll": [0, 0]}, "timestamp": t + 1},
        {"type": 4, "data": {"p": [[1, 2, 0]]}, "timestamp": t + 500},
    ]
    r = client.post("/ingest/replay", json={"api_key": key, "session_id": a_sid, "visitor_id": "va", "chunk_index": 0, "events": rr})
    assert r.json()["stored"] is True
    rep = client.get(f"/analytics/replay/{a_sid}", params=q(project), headers=h).json()
    assert [e["type"] for e in rep["events"]] == [1, 2, 4]
    snap = client.get("/heatmaps/snapshot", params={**q(project), "path": "/"}, headers=h).json()
    assert snap["events"][0]["type"] == 1 and snap["doc_w"] == 1280
    s = client.get("/analytics/sessions", params={**q(project), "has_replay": True}, headers=h).json()
    assert s["items"][0]["session_id"] == a_sid


def test_tenant_isolation(client, project, auth):
    other = auth("Mallory")
    pid = project["project"]["id"]
    assert client.get("/analytics/overview", params={"project_id": pid}, headers=other["headers"]).status_code == 404
    assert client.get(f"/projects/{pid}", headers=other["headers"]).status_code == 404
    assert client.get(f"/organizations/{project['org_id']}", headers=other["headers"]).status_code == 404


def test_roles_and_invites(client, project, auth):
    h, org = project["headers"], project["org_id"]
    viewer = auth("Viewer")
    assert client.post(f"/organizations/{org}/members", json={"email": viewer["email"], "role": "viewer"}, headers=h).json()["status"] == "added"
    pid = project["project"]["id"]
    assert client.get("/analytics/overview", params={"project_id": pid}, headers=viewer["headers"]).status_code == 200
    assert client.patch(f"/projects/{pid}", json={"name": "x"}, headers=viewer["headers"]).status_code == 403
    assert client.post(f"/organizations/{org}/members", json={"email": "new@example.com", "role": "member"}, headers=h).json()["status"] == "invited"


def test_visitor_deletion(client, project):
    h, pid, key = project["headers"], project["project"]["id"], project["project"]["public_key"]
    seed(client, key)
    r = client.post(f"/projects/{pid}/data/delete", json={"visitor_id": "vb"}, headers=h)
    assert r.json()["status"] == "completed"
    o = client.get("/analytics/overview", params=q(project), headers=h).json()
    assert o["metrics"]["visitors"]["value"] == 1
