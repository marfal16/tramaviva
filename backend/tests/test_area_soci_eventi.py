"""I miei eventi: i fondatori vedono sia gli eventi in programma sia quelli passati."""
from datetime import datetime, timedelta, timezone


def test_fondatore_vede_eventi_futuri_e_passati(client, make_member, make_event):
    make_member("fondatore@example.com", is_fondatore=True)
    r = client.post("/api/auth/register", json={
        "email": "fondatore@example.com", "password": "password123", "name": "Fondatore",
        "privacy_accepted": True,
    })
    assert r.status_code == 200, r.text
    headers = {"Authorization": f"Bearer {r.json()['token']}"}

    oggi = datetime.now(timezone.utc).date()
    make_event(id="ev-fut", date=(oggi + timedelta(days=10)).isoformat())
    make_event(id="ev-pas", date=(oggi - timedelta(days=10)).isoformat())
    make_event(id="ev-bozza", date=oggi.isoformat(), is_draft=True)

    r = client.get("/api/auth/me/events", headers=headers)
    assert r.status_code == 200
    data = r.json()
    assert data["is_fondatore"] is True
    assert {e["id"] for e in data["events"]} == {"ev-fut", "ev-pas"}
