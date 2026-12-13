from datetime import date, timedelta

import pytest


ME = "/api/v1/auth/me"


def test_registered_name_and_diet_survive_sign_in(client):
    credentials = {"email": "profile@example.org", "password": "password123"}
    response = client.post("/api/v1/auth/register", json={
        **credentials, "display_name": "  Sam  ", "diet_type": "vegan",
    })
    assert response.status_code == 201
    login = client.post("/api/v1/auth/login", json=credentials).get_json()
    headers = {"Authorization": f"Bearer {login['access_token']}"}
    profile = client.get(ME, headers=headers).get_json()["profile"]
    assert profile["display_name"] == "Sam"
    assert profile["diet_type"] == "vegan"
    assert profile["dob"] is None
    assert profile["preferences"] == {
        "mealReminders": True,
        "hydrationAlerts": True,
        "weatherUpdates": True,
        "weeklyReport": False,
        "newRecipes": True,
    }


def test_preferences_and_birth_date_belong_to_signed_in_account(client, two_users):
    a = {"Authorization": f"Bearer {two_users['token_a']}"}
    b = {"Authorization": f"Bearer {two_users['token_b']}"}
    other = client.get(ME, headers=b).get_json()
    updated = client.patch(ME, headers=a, json={
        "user_id": other["id"], "display_name": "Alex", "dob": "2000-07-21",
        "age": 55, "preferences": {"weeklyReport": True},
    })
    assert updated.status_code == 200
    today = date.today()
    assert updated.get_json()["profile"]["age"] == today.year - 2000 - (
        (today.month, today.day) < (7, 21)
    )
    assert client.patch(ME, headers=a, json={
        "preferences": {"mealReminders": False},
    }).status_code == 200

    login = client.post("/api/v1/auth/login", json={
        "email": "a@test.com", "password": "password123",
    }).get_json()
    again = {"Authorization": f"Bearer {login['access_token']}"}
    profile = client.get(ME, headers=again).get_json()["profile"]
    assert profile["display_name"] == "Alex"
    assert profile["dob"] == "2000-07-21"
    assert profile["preferences"]["weeklyReport"] is True
    assert profile["preferences"]["mealReminders"] is False
    assert client.get(ME, headers=b).get_json() == other


def test_legacy_age_only_account_keeps_age(client, auth_headers):
    client.patch(ME, headers=auth_headers, json={"age": 32})
    profile = client.patch(ME, headers=auth_headers, json={
        "preferences": {"hydrationAlerts": False},
    }).get_json()["profile"]
    assert profile["age"] == 32
    assert profile["dob"] is None


@pytest.mark.parametrize("invalid", [
    {"display_name": "x" * 101},
    {"preferences": {"unknown": True}},
    {"preferences": {"weeklyReport": 1}},
    {"preferences": {"hydrationAlerts": "false"}},
    {"preferences": None},
    {"dob": "2020-02-31"},
    {"dob": (date.today() + timedelta(days=1)).isoformat()},
])
def test_invalid_settings_do_not_change_profile(client, auth_headers, invalid):
    response = client.patch(ME, headers=auth_headers, json={
        "goal": "lose", **invalid,
    })
    assert response.status_code == 422
    assert client.get(ME, headers=auth_headers).get_json()["profile"]["goal"] is None
