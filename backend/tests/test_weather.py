from unittest.mock import MagicMock, patch
from urllib.error import HTTPError, URLError
import pytest

from app.extensions import db
from app.models.food import Food
from app.models.weather import WeatherCache
from app.services.weather_service import (
    calculate_weather_hydration_guidance,
    fetch_open_meteo,
    get_weather_food_suggestions,
)


def test_weather_hydration_guidance():
    # Mild day -> no adjustment
    mild = calculate_weather_hydration_guidance(temperature=22.0, humidity=45.0, baseline_water_ml=2500)
    assert mild["weather_adjustment_ml"] == 0
    assert mild["suggested_total_ml"] == 2500

    # Hot day (36°C) -> +500 ml
    hot = calculate_weather_hydration_guidance(temperature=36.0, humidity=50.0, baseline_water_ml=2400)
    assert hot["weather_adjustment_ml"] == 500
    assert hot["suggested_total_ml"] == 2900

    # Hot & humid day (31°C, 75%) -> +250 + +250 = +500 ml
    hot_humid = calculate_weather_hydration_guidance(temperature=31.0, humidity=75.0, baseline_water_ml=2000)
    assert hot_humid["weather_adjustment_ml"] == 500
    assert hot_humid["suggested_total_ml"] == 2500


def test_weather_food_suggestions(app):
    foods = [
        Food(name_en="Steamed Snack", tags=["steamed"], diet="vegan"),
        Food(name_en="Cold Yogurt", tags=["cooling"], diet="veg", allergens=["milk"]),
        Food(name_en="Cucumber Salad", tags=["cooling", "hydrating"], diet="vegan"),
        Food(name_en="Warm Soup", tags=["warming", "soup"], diet="vegan"),
    ]
    for food in foods:
        food.kcal_per_100g = 30
        food.protein_per_100g = 2
        food.carbs_per_100g = 6
        food.fat_per_100g = 0
    db.session.add_all(foods)
    db.session.flush()

    hot = get_weather_food_suggestions(
        temperature=34.0, humidity=75.0, user_diet="veg", user_allergens=["Milk"],
    )
    assert [food["name_en"] for food in hot] == ["Cucumber Salad", "Steamed Snack"]
    assert hot[0]["kcal_per_100g"] == 30
    assert hot[0]["tags"] == ["cooling", "hydrating"]

    cold = get_weather_food_suggestions(temperature=15.0, humidity=45.0, user_diet="vegan")
    assert [food["name_en"] for food in cold] == ["Warm Soup"]


def test_weather_api_endpoints(client):
    mock_open_meteo = {
        "current": {
            "temperature_2m": 33.5,
            "relative_humidity_2m": 60.0,
            "apparent_temperature": 36.2,
            "weather_code": 1,
        }
    }

    with patch("app.services.weather_service.fetch_open_meteo", return_value=mock_open_meteo) as mock_fetch:
        # First call fetches and caches
        res = client.get("/api/v1/weather/current?lat=18.5204&lon=73.8567")
        assert res.status_code == 200
        data = res.get_json()
        assert data["temperature"] == 33.5
        assert data["condition_text"] == "Mainly clear"
        assert data["city"] == "Pune"
        assert data["city_is_approximate"] is True
        assert mock_fetch.call_count == 1

        # Second call hits cache (mock_fetch not called again)
        res2 = client.get("/api/v1/weather/current?lat=18.5204&lon=73.8567")
        assert res2.status_code == 200
        assert mock_fetch.call_count == 1

        # Recommendations endpoint
        rec_res = client.get("/api/v1/weather/recommendations?lat=18.5204&lon=73.8567&city=Current+Location")
        assert rec_res.status_code == 200
        rec_data = rec_res.get_json()
        assert "weather" in rec_data
        assert rec_data["weather"]["city"] == "Pune"
        assert rec_data["weather"]["city_is_approximate"] is True
        assert "hydration" in rec_data
        assert "food_suggestions" in rec_data


def test_shared_weather_does_not_share_user_location(client, two_users):
    first = {"Authorization": f"Bearer {two_users['token_a']}"}
    second = {"Authorization": f"Bearer {two_users['token_b']}"}
    url = "/api/v1/weather/recommendations"
    sample = {"current": {"temperature_2m": 30, "relative_humidity_2m": 60}}
    with patch("app.services.weather_service.fetch_open_meteo", return_value=sample) as fetch:
        initial = client.get(f"{url}?lat=18.5204&lon=73.8567&city=Home", headers=first)
        assert initial.get_json()["weather"]["city"] == "Home"
        assert initial.get_json()["weather"]["city_is_approximate"] is False
        assert WeatherCache.query.one().city is None
        nearby = client.get(f"{url}?lat=18.53&lon=73.87", headers=second).get_json()["weather"]
        assert fetch.call_count == 1
        assert nearby["city"] != "Home"
        assert nearby["city_is_approximate"] is True
        assert (nearby["latitude"], nearby["longitude"]) == (18.53, 73.87)

    with patch("app.services.weather_service.fetch_open_meteo", side_effect=TimeoutError):
        stale = client.get(f"{url}?lat=18.60&lon=73.87", headers=second).get_json()["weather"]
        assert stale["is_stale"] is True
        assert stale["city"] != "Home"
        assert stale["city_is_approximate"] is True
        assert (stale["latitude"], stale["longitude"]) == (18.60, 73.87)


def test_weather_recommendations_without_current_conditions(client):
    with patch("app.services.weather_service.fetch_open_meteo", return_value={}):
        response = client.get("/api/v1/weather/recommendations?lat=10&lon=76")

    assert response.status_code == 200
    data = response.get_json()
    assert data["weather"]["is_fallback"] is True
    assert data["food_suggestions"] == []


def test_fallback_resolves_gps_but_does_not_guess_remote_city(client):
    with patch("app.services.weather_service.fetch_open_meteo", side_effect=TimeoutError) as fetch:
        first = client.get("/api/v1/weather/current?lat=51.5072&lon=-0.1276&city=Current+location")
        assert first.get_json()["is_fallback"] is True
        assert first.get_json()["city"] == "London"
        assert first.get_json()["city_is_approximate"] is True
        remote = client.get("/api/v1/weather/current?lat=0&lon=0").get_json()
        assert remote["city"] == "Current location"
        assert remote["city_is_approximate"] is False
        assert fetch.call_count == 2


def test_bad_weather_coordinates_are_rejected_before_fetch(client):
    with patch("app.services.weather_service.fetch_open_meteo") as fetch:
        for path in ("current", "recommendations"):
            for query in ("lat=2", "lat=91&lon=0", "lat=0&lon=-181", "lat=-inf&lon=0",
                          "lat=nan&lon=0", "lat=0&lon=bad"):
                response = client.get(f"/api/v1/weather/{path}?{query}")
                assert response.status_code == 400
                assert response.get_json()["error"]["code"] == "invalid_coordinates"
        fetch.assert_not_called()


def test_failed_cache_write_keeps_live_reading_and_clears_transaction(client, auth_headers):
    sample = {"current": {"temperature_2m": 34, "relative_humidity_2m": 68}}
    with patch("app.services.weather_service.fetch_open_meteo", return_value=sample):
        with patch.object(db.session, "commit", side_effect=RuntimeError("write failed")):
            result = client.get("/api/v1/weather/recommendations?lat=18.52&lon=73.85", headers=auth_headers)
    assert result.status_code == 200
    weather = result.get_json()["weather"]
    assert weather["temperature"] == 34
    assert not weather.get("is_fallback")
    assert WeatherCache.query.count() == 0


@pytest.mark.parametrize("transient", [
    TimeoutError(), URLError(TimeoutError()), HTTPError("url", 503, "Unavailable", None, None),
])
def test_open_meteo_retries_transient_errors_once(transient):
    response = MagicMock()
    response.__enter__.return_value.status = 200
    response.__enter__.return_value.read.return_value = b'{"current":{}}'
    with patch("urllib.request.urlopen", side_effect=[transient, response]) as fetch:
        assert fetch_open_meteo(18.52, 73.85) == {"current": {}}
        assert fetch.call_count == 2


@pytest.mark.parametrize(("error", "expected_attempts"), [
    (HTTPError("url", 429, "Rate limited", None, None), 1),
    (URLError("Invalid address"), 1),
    (TimeoutError(), 2),
])
def test_open_meteo_retry_limit(error, expected_attempts):
    with patch("urllib.request.urlopen", side_effect=error) as fetch:
        with pytest.raises(type(error)):
            fetch_open_meteo(18.52, 73.85)
        assert fetch.call_count == expected_attempts
