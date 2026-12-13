import { useEffect, useState } from "react";
import { getCurrentWeather, getWeatherRecommendations } from "../api/weather";

const REFRESH_MS = 30 * 60_000;
const RETRY_MS = 60_000;

function locate() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("Choose a city below to see its weather."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({
        // Weather and nearest-city matching only need approximate coordinates.
        lat: Number(coords.latitude.toFixed(2)),
        lon: Number(coords.longitude.toFixed(2)),
      }),
      (err) => reject(new Error(err.code === 1
        ? "Location access is off. Choose a city or allow location in your browser."
        : "Could not find your location. Choose a city or try again.")),
      { timeout: 12000, maximumAge: 300000 },
    );
  });
}

function locationLabel(location, weather) {
  if (location.name) return location.name;
  if (weather?.city_is_approximate) return `Near ${weather.city}`;
  return weather?.city || "Current location";
}

// Shared by the header, dashboard and weather page. Coordinates and city
// choices stay in memory for the current guest or account session only.
export function useWeather(profile) {
  const [selectedCity, setSelectedCity] = useState(null);
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState({ loading: true });
  const refresh = () => setRevision((n) => n + 1);

  const selectCity = (location) => {
    setState({ loading: true, city: location?.name });
    setSelectedCity(location);
    refresh();
  };

  useEffect(() => {
    let active = true;
    let timer;
    const load = async () => {
      setState((prev) => ({ ...prev, loading: true, error: null }));
      let location;
      try {
        location = selectedCity || await locate();
      } catch (err) {
        if (active) setState({ loading: false, error: err.message });
        return;
      }
      if (!active) return;

      const { lat, lon, name } = location;
      let data;
      try {
        data = await getWeatherRecommendations(lat, lon, name);
      } catch (err) {
        if (!active || err.code === "session_changed") return;
        // The weather can still be read if the nutrition service fails.
        try {
          data = { weather: await getCurrentWeather(lat, lon, name) };
        } catch {
          // Retain the last real reading only for the same location.
        }
      }
      if (!active) return;
      const reading = data?.weather;
      const valid = !reading?.is_fallback && Number.isFinite(reading?.temperature);
      const city = locationLabel(location, reading);
      const key = `${lat},${lon}`;
      setState((prev) => {
        if (valid) return { loading: false, key, city, data };
        if (prev.key === key && prev.data) {
          return {
            ...prev, loading: false,
            data: { weather: { ...prev.data.weather, is_stale: true } },
          };
        }
        return { loading: false, city, key, error: "Could not load current conditions. Retrying in a minute." };
      });
      timer = window.setTimeout(load, valid && !reading.is_stale && data.hydration ? REFRESH_MS : RETRY_MS);
    };

    load();
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [selectedCity, revision, profile]);

  const { city, data, loading } = state;
  const reading = data?.weather;
  const label = reading
    ? `${Math.round(reading.temperature)}°C${reading.is_stale ? " · Last reading" : ""}`
    : loading ? "Checking weather…" : city ? "Retry weather" : "Choose city";

  return { ...state, label, selectedCity, selectCity, refresh };
}
