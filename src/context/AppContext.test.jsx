// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { AppProvider, useApp } from "./AppContext";
import { clearTokens, getAccessToken, setAccessToken } from "../auth/tokenStore";
import { post } from "../api/client";
import Topbar from "../components/Topbar";
import Dashboard from "../pages/Dashboard";
import Settings from "../pages/Settings";

let root, app, accounts, pendingPantry;
const json = (data, status = 200) => Response.json(data, { status });

function Probe() {
  app = useApp();
  const [draft, setDraft] = useState("");
  return <button id="draft" onClick={() => setDraft("unfinished")}>{draft}</button>;
}

async function mount(page = null) {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => {
    root.render(<StrictMode><MemoryRouter><AppProvider><Probe />{page}</AppProvider></MemoryRouter></StrictMode>);
  });
}

async function signIn(id) {
  await act(() => app.login("access-" + id, "refresh-" + id, { id }));
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  accounts = [null, ...[1, 2].map((id) => ({
    id,
    email: "person" + id + "@example.org",
    profile: { display_name: "Person " + id, dob: "2000-02-03", preferences: {} },
    logs: [],
  }))];
  pendingPantry = null;
  vi.stubGlobal("fetch", vi.fn(async (url, opts) => {
    const route = new URL(url, location.origin).pathname.split("/api/v1")[1];
    if (route === "/weather/recommendations") return json({});
    if (route === "/auth/login") {
      const user = accounts.find((a) => a?.email === JSON.parse(opts.body).email);
      if (!user) return json({ error: { message: "Invalid credentials" } }, 401);
      return json({ user, access_token: "access-" + user.id, refresh_token: "refresh-" + user.id });
    }
    const id = Number(new Headers(opts.headers).get("Authorization")?.split("-")[1]);
    const user = accounts[id];
    if (!user) return json({}, 401);
    switch (route) {
      case "/auth/refresh": return json({ access_token: "access-" + id });
      case "/auth/me":
        if (opts.method === "PATCH") Object.assign(user.profile, JSON.parse(opts.body));
        return json(user);
      case "/logs":
        if (opts.method === "POST") {
          const log = { ...JSON.parse(opts.body), id: user.logs.length + 1 };
          user.logs.push(log);
          return json({ log }, 201);
        }
        return json({ meals: { breakfast: { logs: user.logs } } });
      case "/dashboard/daily": return json({ targets: { kcal: id * 1500 } });
      case "/dashboard/weekly": return json({ days: [{ label: "Sun", kcal: id * 90 }] });
      case "/water": return json({ entries: [{ id, amount_ml: 250 * id }] });
      case "/pantry": return pendingPantry || json([{ id, name: "item " + id }]);
      case "/pantry/dashboard": return json({ total_items: id });
      case "/grocery": return json([{ id }]);
      default: return json({}, 404);
    }
  }));
});

afterEach(async () => {
  await act(() => root?.unmount());
  root = null;
  document.body.replaceChildren();
  localStorage.clear();
  clearTokens();
  vi.unstubAllGlobals();
});

it("separates guest records, account data, page drafts and login credentials", async () => {
  localStorage.setItem("nutrisense_profile", JSON.stringify({ name: "legacy" }));
  localStorage.setItem("nutrisense_auth", JSON.stringify({ isAuthenticated: true, token: "legacy" }));
  await mount(<Dashboard />);
  expect(app.profile.name).toBe("Guest");
  await act(() => app.addWater(100));
  await signIn(1);
  expect(document.body.textContent).toContain("Person");
  await act(() => document.querySelector("#draft").click());
  await act(() => app.savePreference("weeklyReport", true));
  expect(app.water).toBe(250);
  expect(app.prefs.weeklyReport).toBe(true);
  expect(app.pantry[0].id).toBe(1);
  expect(JSON.stringify(localStorage)).not.toMatch(/access-1|refresh-1|Person 1|item 1|legacy.*token/);
  await act(() => app.logout());
  expect(document.querySelector("#draft").textContent).toBe("");
  expect(app.water).toBe(100);
  expect(app.pantry).toEqual([]);
  expect(sessionStorage.getItem("nl_rt")).toBeNull();
  await signIn(2);
  expect(app.profile.name).toBe("Person 2");
  expect(app.prefs.weeklyReport).toBe(false);
  expect(app.water).toBe(500);
  expect(app.targets.calories).toBe(3000);
  expect(app.weeklyIntake[0].calories).toBe(180);
  expect(app.pantry[0].id).toBe(2);
  expect(app.shopping[0].id).toBe(2);
  await act(() => window.dispatchEvent(new CustomEvent("nutrilens:signout")));
  expect(app.auth.isAuthenticated).toBe(false);
  expect(app.shopping).toEqual([]);
  await signIn(1);
  expect(app.prefs.weeklyReport).toBe(true);
});

it("saves manual diary totals to the account and restores them after reload", async () => {
  await mount(<Settings />);
  await signIn(1);
  expect(document.querySelector('input[type="date"]').value).toBe("2000-02-03");
  await act(() => app.addDiaryItem("breakfast", {
    customFood: { name: "Oats", calories: 110, protein: 4, fat: 2, carbs: 20 },
  }, 2));
  expect(accounts[1].logs[0]).toMatchObject({ food_name: "Oats", kcal: 220, protein_g: 8 });
  await act(() => root.unmount());
  setAccessToken(null);
  await mount();
  expect(getAccessToken()).toBe("access-1");
  expect(app.totals.calories).toBe(220);
  await act(() => app.logout());
  await signIn(2);
  expect(app.totals.count).toBe(0);
  await act(() => app.logout());
  await signIn(1);
  expect(app.totals.calories).toBe(220);
});

it("ignores late reads and never retries account A's write using B's token", async () => {
  await mount();
  const slow = Promise.withResolvers();
  pendingPantry = slow.promise;
  await signIn(1);
  const oldRequest = Promise.withResolvers();
  fetch.mockImplementationOnce(() => oldRequest.promise);
  const write = post("/water", { amount_ml: 200 });
  pendingPantry = null;
  await act(() => app.logout());
  await signIn(2);
  await act(async () => {
    slow.resolve(json([{ id: 1 }]));
    oldRequest.resolve(json({}, 401));
    await expect(write).rejects.toMatchObject({ code: "session_changed" });
  });
  expect(app.pantry[0].id).toBe(2);
  expect(getAccessToken()).toBe("access-2");
  expect(fetch.mock.calls.filter(([url, opts]) => url.endsWith("/water") && opts.method === "POST")).toHaveLength(1);
});

it("does not display failed writes as successful local changes", async () => {
  await mount();
  await signIn(1);
  fetch.mockResolvedValueOnce(json({}, 500));
  await act(() => app.addIngredient({ name: "Unconfirmed" }));
  expect(app.pantry).toHaveLength(1);
  expect(app.pantry[0].name).toBe("item 1");
  fetch.mockResolvedValueOnce(json({}, 500));
  await act(() => app.savePreference("weeklyReport", true));
  expect(app.prefs.weeklyReport).toBe(false);
});

it("updates settings through the login UI and clears account fields on sign-out", async () => {
  const button = (text) => [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === text);
  const type = async (selector, value) => {
    const field = document.querySelector(selector);
    await act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, value);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  await mount(<><Topbar /><Settings /></>);
  await act(() => button("Sign In").click());
  await type('input[type="email"]', accounts[1].email);
  await type('input[type="password"]', "password-test");
  await act(() => document.querySelector('input[type="password"]').form.requestSubmit());
  expect(app.auth.user.id).toBe(1);
  await type('input[maxlength="100"]', "Alex");
  await type('input[type="date"]', "1999-10-23");
  await act(() => document.querySelector("form").requestSubmit());
  await act(() => document.querySelector('[aria-label="Weekly nutrition report"]').click());
  expect(accounts[1].profile).toMatchObject({
    display_name: "Alex", dob: "1999-10-23", preferences: { weeklyReport: true },
  });
  await act(() => button("Sign out").click());
  expect(document.body.textContent).not.toContain("Alex");
  expect(document.querySelector('input[type="date"]').value).toBe("");
  await signIn(2);
  expect(document.querySelector('input[type="date"]').value).toBe("2000-02-03");
  await act(() => app.logout());
  await signIn(1);
  expect(document.querySelector('input[type="date"]').value).toBe("1999-10-23");
  expect(button("Alex")).toBeDefined();
});
