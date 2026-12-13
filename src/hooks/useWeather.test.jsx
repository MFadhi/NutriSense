// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { AppProvider } from "../context/AppContext";
import Topbar from "../components/Topbar";
import Weather from "../pages/Weather";
import Dashboard from "../pages/Dashboard";

let root, locate;
const position = { coords: { latitude: 12.9716, longitude: 77.5946 } };
const sample = (fields = {}) => ({
  weather: { temperature: 24.1, humidity: 58, condition_text: "Overcast", ...fields },
  hydration: { baseline_water_ml: 2500, suggested_total_ml: 2500 },
});
const header = () => document.querySelector("header [aria-live]").textContent;
const click = async (city) => {
  const button = [...document.querySelectorAll("button")].find(b => b.textContent.trim() === city);
  await act(() => button.click());
};

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  locate = vi.fn(success => success(position));
  Object.defineProperty(navigator, "geolocation", { configurable: true, value: { getCurrentPosition: locate } });
  vi.stubGlobal("fetch", vi.fn());
  root = createRoot(document.body.appendChild(document.createElement("div")));
});

async function render() {
  await act(async () => {
    root.render(
      <MemoryRouter>
        <AppProvider><Topbar /><Weather /><Dashboard /></AppProvider>
      </MemoryRouter>
    );
  });
}

afterEach(async () => {
  await act(() => root.unmount());
  document.body.replaceChildren();
  localStorage.clear();
  delete navigator.geolocation;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("shares a single GPS lookup, rounded coordinates and a real location label across views", async () => {
  fetch.mockResolvedValue(Response.json(sample({ city: "Bengaluru", city_is_approximate: true })));
  await render();
  expect(locate).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch.mock.calls[0][0]).toMatch(/weather\/recommendations\?lat=12.97&lon=77.59$/);
  expect(header()).toContain("Near Bengaluru");
  expect(header()).toContain("24°C");
  expect(document.body.textContent).toContain("Weather · Near Bengaluru");
  expect(JSON.stringify(localStorage)).not.toMatch(/Bengaluru|12\.97|77\.59/);
});

it("offers manual city selection when GPS is denied and ignores earlier city responses", async () => {
  locate.mockImplementation((success, fail) => fail({ code: 1 }));
  await render();
  expect(header()).toBe("Choose city");
  expect(fetch).not.toHaveBeenCalled();
  const slow = Promise.withResolvers();
  fetch.mockReturnValueOnce(slow.promise).mockResolvedValueOnce(Response.json(sample({ temperature: 0 })));
  await click("Delhi");
  await click("Mumbai");
  await act(async () => { slow.resolve(Response.json(sample({ temperature: 36 }))); });
  expect(header()).toContain("Mumbai");
  expect(header()).toContain("0°C");
  expect(document.body.textContent).toContain("Weather · Mumbai");
});

it("rejects synthetic weather, automatically retries, and labels the last reading during outages", async () => {
  vi.useFakeTimers();
  fetch.mockResolvedValueOnce(Response.json(sample({ city: "Kochi", is_fallback: true })))
    .mockResolvedValueOnce(Response.json(sample({ city: "Kochi" })))
    .mockRejectedValue(new Error("Offline"));
  await render();
  expect(header()).toContain("Kochi");
  expect(header()).not.toContain("24°C");
  await act(() => vi.advanceTimersByTimeAsync(60000));
  expect(header()).toContain("24°C");
  await act(() => vi.advanceTimersByTimeAsync(30 * 60000));
  expect(header()).toContain("Last reading");
  expect(header()).toContain("Kochi");
});

it("shows current conditions even if recommendations fail", async () => {
  fetch.mockResolvedValueOnce(Response.json({}, { status: 503 }))
    .mockResolvedValueOnce(Response.json(sample({ city: "Chennai", temperature: 29.8 }).weather));
  await render();
  expect(fetch.mock.calls[1][0]).toContain("/weather/current?");
  expect(header()).toContain("Chennai");
  expect(header()).toContain("30°C");
  expect(document.body.textContent).toContain("usual water target");
});
