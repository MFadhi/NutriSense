import json
import logging
import math
import urllib.parse
import urllib.request
from bisect import bisect_left, bisect_right
from datetime import datetime, timezone, timedelta
from functools import cache
from typing import Dict, Any, Optional, List
from urllib.error import HTTPError, URLError

from geonamescache import GeonamesCache

from ..extensions import db
from ..models import WeatherCache, Food

logger = logging.getLogger(__name__)
MAX_CITY_DISTANCE_KM = 25
EARTH_RADIUS_KM = 6371

WMO_WEATHER_CODES = {
    0: "Clear sky",
    1: "Mainly clear",
    2: "Partly cloudy",
    3: "Overcast",
    45: "Foggy",
    48: "Depositing rime fog",
    51: "Light drizzle",
    53: "Moderate drizzle",
    55: "Dense drizzle",
    61: "Slight rain",
    63: "Moderate rain",
    65: "Heavy rain",
    71: "Slight snow",
    73: "Moderate snow",
    75: "Heavy snow",
    80: "Slight rain showers",
    81: "Moderate rain showers",
    82: "Violent rain showers",
    95: "Thunderstorm",
    96: "Thunderstorm with slight hail",
    99: "Thunderstorm with heavy hail",
}


def weather_code_to_text(code: Optional[int]) -> str:
    if code is None:
        return "Unknown"
    return WMO_WEATHER_CODES.get(code, "Variable")


def fetch_open_meteo(lat: float, lon: float, timeout_s: float = 4.0) -> dict:
    """
    Calls Open-Meteo API. Returns parsed current weather JSON or raises Exception.
    """
    params = {
        "latitude": round(lat, 4),
        "longitude": round(lon, 4),
        "current": "temperature_2m,relative_humidity_2m,apparent_temperature,weather_code",
    }
    url = f"https://api.open-meteo.com/v1/forecast?{urllib.parse.urlencode(params)}"
    req = urllib.request.Request(url, headers={"User-Agent": "NutriSense/1.0"})
    for attempt in range(2):
        try:
            with urllib.request.urlopen(req, timeout=timeout_s) as resp:
                if resp.status != 200:
                    raise HTTPError(url, resp.status, "Open-Meteo error", None, None)
                return json.loads(resp.read().decode("utf-8"))
        except HTTPError as exc:
            exc.close()
            if attempt or not 500 <= exc.code < 600:
                raise
        except (TimeoutError, URLError) as exc:
            if attempt or (isinstance(exc, URLError) and not isinstance(exc.reason, TimeoutError)):
                raise


@cache
def _city_index():
    """Load only GeoNames coordinates and display names, once per worker."""
    return sorted(
        (city["latitude"], city["longitude"], city["name"])
        for city in GeonamesCache().get_cities().values()
    )


def _nearest_city(lat: float, lon: float) -> Optional[str]:
    """Find a nearby city offline. Do not retain user coordinates in the index."""
    cities = _city_index()
    radius = MAX_CITY_DISTANCE_KM / EARTH_RADIUS_KM
    lat_range = math.degrees(radius)
    start = bisect_left(cities, (lat - lat_range,))
    end = bisect_right(cities, (lat + lat_range, math.inf))
    # Compare haversine values directly. This also handles the date line.
    best = math.sin(radius / 2) ** 2
    nearest = None
    cos_lat = math.cos(math.radians(lat))
    for city_lat, city_lon, name in cities[start:end]:
        distance = (
            math.sin(math.radians(city_lat - lat) / 2) ** 2
            + cos_lat * math.cos(math.radians(city_lat))
            * math.sin(math.radians(city_lon - lon) / 2) ** 2
        )
        if distance <= best:
            nearest, best = name, distance
    return nearest


def get_or_fetch_weather(lat: float, lon: float, city: Optional[str] = None) -> dict:
    """
    Fetches weather with a 30-minute DB cache. Returns weather dict.
    """
    # Nearby requests share conditions, never another caller's coordinates or label.
    label = (city or "").strip()
    automatic = not label or label.casefold() == "current location"
    if automatic:
        label = _nearest_city(lat, lon)
    location = {
        "latitude": lat,
        "longitude": lon,
        "city": label or "Current location",
        "city_is_approximate": automatic and bool(label),
    }
    now = datetime.now(timezone.utc)
    # Check cache within ~0.05 degrees (approx 5km) and not expired
    cached = (
        WeatherCache.query.filter(
            WeatherCache.latitude.between(lat - 0.05, lat + 0.05),
            WeatherCache.longitude.between(lon - 0.05, lon + 0.05),
            WeatherCache.expires_at > now,
        )
        .order_by(WeatherCache.fetched_at.desc())
        .first()
    )

    if cached:
        return {**cached.to_dict(), **location}

    # Try live fetch
    try:
        data = fetch_open_meteo(lat, lon)
        current = data["current"]
        temp = float(current["temperature_2m"])
        humidity = float(current["relative_humidity_2m"])
        apparent_temp = current.get("apparent_temperature")
        if apparent_temp is not None:
            apparent_temp = float(apparent_temp)
        wcode = current.get("weather_code")
        cond_text = weather_code_to_text(wcode)

    except Exception:
        # Fallback to expired cache if available
        stale = (
            WeatherCache.query.filter(
                WeatherCache.latitude.between(lat - 0.1, lat + 0.1),
                WeatherCache.longitude.between(lon - 0.1, lon + 0.1),
            )
            .order_by(WeatherCache.fetched_at.desc())
            .first()
        )
        if stale:
            return {**stale.to_dict(), **location, "is_stale": True}

        # Graceful default weather
        return {
            **location,
            "temperature": 27.0,
            "humidity": 55.0,
            "apparent_temperature": 28.0,
            "weather_code": 1,
            "condition_text": "Partly cloudy",
            "fetched_at": now.isoformat(),
            "expires_at": (now + timedelta(minutes=15)).isoformat(),
            "is_fallback": True,
        }

    entry = WeatherCache(
        latitude=round(lat, 2),
        longitude=round(lon, 2),
        temperature=temp,
        humidity=humidity,
        apparent_temperature=apparent_temp,
        weather_code=wcode,
        condition_text=cond_text,
        fetched_at=now,
        expires_at=now + timedelta(minutes=30),
    )
    # Serialize before commit so cache failure cannot discard a live reading.
    weather = {**entry.to_dict(), **location}
    try:
        db.session.add(entry)
        db.session.commit()
    except Exception:
        db.session.rollback()
        logger.warning("Weather cache write failed. Serving the live reading.")
    return weather


def calculate_weather_hydration_guidance(
    temperature: float,
    humidity: float,
    baseline_water_ml: int = 2500,
) -> dict:
    """
    Computes an explainable weather-aware hydration recommendation
    WITHOUT overwriting the baseline target.
    """
    adjustment_ml = 0
    reasons = []

    if temperature >= 35.0:
        adjustment_ml += 500
        reasons.append(f"High ambient temperature ({temperature:.1f}°C) significantly increases fluid loss through perspiration.")
    elif temperature >= 30.0:
        adjustment_ml += 250
        reasons.append(f"Warm weather ({temperature:.1f}°C) elevates daily hydration requirements.")

    if humidity >= 70.0 and temperature >= 28.0:
        adjustment_ml += 250
        reasons.append(f"High humidity ({humidity:.0f}%) impairs evaporative cooling, requiring regular fluid intake.")
    elif humidity <= 25.0:
        adjustment_ml += 150
        reasons.append(f"Dry air ({humidity:.0f}%) accelerates respiratory moisture loss.")

    suggested_total = baseline_water_ml + adjustment_ml

    return {
        "baseline_water_ml": baseline_water_ml,
        "weather_adjustment_ml": adjustment_ml,
        "suggested_total_ml": suggested_total,
        "temperature": temperature,
        "humidity": humidity,
        "explanation": " ".join(reasons) if reasons else "Mild weather conditions; standard daily baseline hydration is sufficient.",
    }


def get_weather_food_suggestions(
    temperature: float,
    humidity: float,
    user_diet: Optional[str] = None,
    user_allergens: Optional[List[str]] = None,
    limit: int = 6,
) -> List[dict]:
    """
    Finds foods from the database tailored to weather conditions,
    respecting user dietary choices and allergens.
    """
    if temperature >= 28.0:
        primary_tags = {"cooling", "hydrating", "fruit", "salad", "coconut", "curd"}
    elif temperature <= 20.0:
        primary_tags = {"warming", "comfort_food", "spiced", "soup", "hot_drink"}
    else:
        primary_tags = {"hydrating", "digestive", "light"}
    humidity_tags = {"digestive", "light", "steamed", "fermented"} if humidity >= 65.0 else set()

    query = Food.query.filter_by(is_sample=True)

    diet_hierarchy = {
        "vegan": ["vegan"],
        "veg": ["vegan", "veg"],
        "egg": ["vegan", "veg", "egg"],
        "eggetarian": ["vegan", "veg", "egg"],
        "nonveg": ["vegan", "veg", "egg", "nonveg"],
    }
    if user_diet and user_diet.lower() in diet_hierarchy:
        allowed_diets = diet_hierarchy[user_diet.lower()]
        query = query.filter(Food.diet.in_(allowed_diets))

    matched = []
    user_allergens_set = {a.strip().lower() for a in (user_allergens or [])}

    for food in query.all():
        if user_allergens_set.intersection(a.strip().lower() for a in (food.allergens or [])):
            continue

        tags = {tag.lower() for tag in (food.tags or [])}
        temperature_matches = len(tags & primary_tags)
        humidity_matches = len(tags & (humidity_tags - primary_tags))
        if temperature_matches or humidity_matches:
            matched.append((-temperature_matches, -humidity_matches, food.id, food))

    matched.sort()
    return [food.to_dict(include_nutrition=True) for _, _, _, food in matched[:limit]]
