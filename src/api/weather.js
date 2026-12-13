import { get } from "./client";
import { mockWeather } from "./mock/mockAdapter";

const isMock = import.meta.env.VITE_USE_MOCK === "true";

// A sleeping Render instance can take much longer than the normal API timeout.
function requestWeather(path, lat, lon, city) {
  const query = new URLSearchParams({ lat, lon });
  if (city) query.set("city", city);
  return get(`/weather/${path}?${query}`, { timeoutMs: 75000 });
}

export const getCurrentWeather = (lat, lon, city) =>
  isMock ? mockWeather.getCurrent(lat, lon, city) : requestWeather("current", lat, lon, city);

export const getWeatherRecommendations = (lat, lon, city) =>
  isMock ? mockWeather.getRecommendations(lat, lon, city) : requestWeather("recommendations", lat, lon, city);
