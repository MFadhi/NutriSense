import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { FOODS } from "../data/foods";
import { DEFAULT_PANTRY } from "../data/pantry";
import {
  DEFAULT_PROFILE,
  DEFAULT_TARGETS,
  DEFAULT_PREFS,
  DEFAULT_DIARY,
  DEFAULT_NOTIFICATIONS,
} from "../data/defaults";
import { useGuestStorage } from "../hooks/useLocalStorage";
import { resetGuestData } from "../services/storage";
import { useWeather } from "../hooks/useWeather";
import { useAccountSession } from "../auth/useAccountSession";
import { getDailyDashboard, getWeeklyDashboard } from "../api/dashboard";
import * as AuthAPI from "../api/auth";
import * as LogsAPI from "../api/logs";
import * as WaterAPI from "../api/water";
import * as PantryGroceryAPI from "../api/pantryGrocery";
import { localToday, nowUtcIso } from "../utils/date";

const AppContext = createContext(null);
export const useApp = () => useContext(AppContext);

let seq = 0;
export const uid = (p) => `${p}${Date.now().toString(36)}${(seq++).toString(36)}`;

const norm = (s) => String(s || "").toLowerCase().trim();

/* Guess a shopping/pantry category from an ingredient name. */
const CATEGORY_RULES = [
  [/tomato|onion|carrot|spinach|cucumber|peas|vegetable|lettuce|mint|coriander|lemon|chilli|spice|bay|cumin|gourd/i, "Vegetables"],
  [/banana|apple|strawberr|mango|orange|fruit|pomegranate|watermelon/i, "Fruits"],
  [/rice|oats|bread|quinoa|wheat|flour|dal|lentil/i, "Grains"],
  [/milk|yogurt|curd|paneer|cheese|butter|ghee|feta|cream/i, "Dairy"],
];
export function guessCategory(name) {
  for (const [re, cat] of CATEGORY_RULES) if (re.test(name)) return cat;
  return "Others";
}

/**
 * Map API profile fields → local profile shape used by Settings/Topbar.
 */
function apiProfileToLocal(apiProfile, email) {
  apiProfile = apiProfile || {};
  const actMap = {
    sedentary: "Sedentary",
    lightly_active: "Lightly active",
    moderately_active: "Moderately active",
    very_active: "Very active",
    extra_active: "Athlete",
  };
  const dietMap = {
    veg: "Vegetarian",
    vegan: "Vegan",
    nonveg: "Non-vegetarian",
    eggetarian: "Eggetarian",
  };
  return {
    name: apiProfile.display_name || (email ? email.split("@")[0] : "Guest"),
    email: email || "",
    age: apiProfile.age ?? DEFAULT_PROFILE.age,
    height: apiProfile.height_cm || 170,
    weight: apiProfile.weight_kg || 65,
    activity: actMap[apiProfile.activity_level] || "Moderately active",
    avatar: DEFAULT_PROFILE.avatar,
    diet: apiProfile.diet_type ? [dietMap[apiProfile.diet_type] || apiProfile.diet_type] : ["Vegetarian"],
    goals: apiProfile.goal ? [apiProfile.goal] : DEFAULT_PROFILE.goals,
    _api: apiProfile,
  };
}

/**
 * Map API targets (from /dashboard/daily) → local targets shape.
 */
function apiTargetsToLocal(apiTargets) {
  if (!apiTargets) return null;
  return {
    calories: apiTargets.kcal || 2000,
    protein: apiTargets.protein_g || 100,
    carbs: apiTargets.carbs_g || 250,
    fat: apiTargets.fat_g || 65,
    water: apiTargets.water_ml || 2500,
  };
}

/**
 * Map API log entries → local diary shape.
 * API: array of food_log rows with meal ∈ {breakfast,lunch,snack,dinner}
 * Local: { breakfast:[], lunch:[], snacks:[], dinner:[] }
 */
function apiLogsToLocalDiary(logs) {
  const diary = { breakfast: [], lunch: [], snacks: [], dinner: [] };
  for (const log of logs || []) {
    const mealKey = log.meal === "snack" ? "snacks" : log.meal;
    const servings = Number(log.quantity) || 1;
    if (!diary[mealKey]) diary[mealKey] = [];
    diary[mealKey].push({
      id: log.id,
      _logId: log.id,
      foodId: log.food_id || null,
      customFood: {
        id: log.id,
        name: log.food_name,
        serving: log.portion_label || `${log.portion_grams || 100}g`,
        category: "API",
        calories: (log.kcal || 0) / servings,
        protein: (log.protein_g || 0) / servings,
        carbs: (log.carbs_g || 0) / servings,
        fat: (log.fat_g || 0) / servings,
        image: null,
        iconKey: "food",
        // Keep raw for edit/display
        _raw: log,
      },
      servings,
      time: new Date(log.logged_at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }),
    });
  }
  return diary;
}

function diaryForDate(saved, date) {
  return saved?.date === date ? saved.meals : DEFAULT_DIARY;
}

export function AppProvider({ children }) {
  const { account, login, logout, restoreFailed, retry } = useAccountSession();
  if (account === undefined) {
    return (
      <div role="status" className="p-8 text-center text-ink">
        {restoreFailed ? (
          <>
            <p>Could not load your account. Check your connection and try again.</p>
            <button className="btn btn-primary mt-4" onClick={retry}>Retry</button>
            <button className="btn btn-outline mt-4 ml-2" onClick={logout}>Sign out</button>
          </>
        ) : "Loading your account…"}
      </div>
    );
  }

  // Remount the entire UI at the identity boundary, including page-local
  // drafts, modal state and pending requests from the previous session.
  return (
    <AccountData key={account?.id ?? "guest"} account={account} login={login} logout={logout}>
      {children}
    </AccountData>
  );
}

function AccountData({ account, login, logout, children }) {
  const guest = !account;
  const auth = useMemo(() => ({
    user: account ? { id: account.id, email: account.email } : null,
    isAuthenticated: !!account,
  }), [account]);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [profile, setProfile] = useGuestStorage(
    guest, "profile", guest ? DEFAULT_PROFILE : apiProfileToLocal(account.profile, account.email)
  );
  const weather = useWeather(profile);
  const [targets, setTargets] = useState(DEFAULT_TARGETS);
  const [missingFields, setMissingFields] = useState([]);
  const [prefs, setPrefs] = useGuestStorage(guest, "prefs", {
    ...DEFAULT_PREFS, ...account?.profile?.preferences,
  });
  const [weeklyIntake, setWeeklyIntake] = useState([]);
  const [savingPreference, setSavingPreference] = useState(false);

  /* ------------------------------------------------------------------ Diary — API-backed when authenticated */
  const [diaryDate, setDiaryDate] = useState(localToday);
  const [savedDiary, setSavedDiary] = useGuestStorage(guest, "diary", null);
  const diary = useMemo(() => diaryForDate(savedDiary, diaryDate), [savedDiary, diaryDate]);
  const diaryRequest = useRef(0);
  const setDiary = useCallback((update, date = localToday()) => {
    setSavedDiary((saved) => ({
      date,
      meals: typeof update === "function" ? update(diaryForDate(saved, date)) : update,
    }));
  }, [setSavedDiary]);
  const [savedWater, setSavedWater] = useGuestStorage(guest, "water_ml", null);
  const water = savedWater?.date === diaryDate ? savedWater.total : 0;
  const waterLogs = savedWater?.date === diaryDate ? savedWater.entries : [];
  const waterRequest = useRef(0);
  const setWater = useCallback((update, date = localToday()) => {
    setSavedWater((saved) => {
      const current = saved?.date === date ? saved : { date, total: 0, entries: [] };
      return { ...current, ...update(current) };
    });
  }, [setSavedWater]);
  const clearWater = useCallback(() => {
    waterRequest.current += 1;
    setSavedWater(null);
  }, [setSavedWater]);

  const [pantry, setPantry] = useGuestStorage(guest, "pantry", guest ? DEFAULT_PANTRY : []);
  const [pantryDashboard, setPantryDashboard] = useState({ total_items: 0, expiring_soon: 0, expired: 0, recently_added: [] });
  const [shopping, setShopping] = useGuestStorage(guest, "shopping", []);
  const [notifications, setNotifications] = useState(DEFAULT_NOTIFICATIONS);
  const [toasts, setToasts] = useState([]);

  useEffect(() => {
    let midnightTimer;
    const syncDate = () => {
      window.clearTimeout(midnightTimer);
      setDiaryDate(localToday());
      const midnight = new Date();
      midnight.setHours(24, 0, 0, 0);
      midnightTimer = window.setTimeout(syncDate, midnight.getTime() - Date.now() + 1);
    };
    syncDate();
    window.addEventListener("focus", syncDate);
    document.addEventListener("visibilitychange", syncDate);
    return () => {
      window.clearTimeout(midnightTimer);
      window.removeEventListener("focus", syncDate);
      document.removeEventListener("visibilitychange", syncDate);
    };
  }, []);

  /* ------------------------------------------------------------------ Toasts */
  const toast = useCallback((message) => {
    const id = uid("t");
    setToasts((t) => [...t, { id, message }]);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 2800);
  }, []);

  // Targets belong to the signed-in profile. An incomplete profile has no
  // calculated targets yet, so keep the defaults until Settings is saved.
  useEffect(() => {
    if (guest) return;
    let active = true;
    getDailyDashboard(diaryDate).then(({ targets }) => {
      if (!active) return;
      setMissingFields([]);
      if (targets) setTargets(apiTargetsToLocal(targets));
    }).catch((err) => {
      if (!active) return;
      if (err.status === 409) {
        setMissingFields(err.details?.missing_fields || []);
        setTargets(DEFAULT_TARGETS);
      } else {
        toast("Could not load your nutrition targets.");
      }
    });
    return () => { active = false; };
  }, [guest, diaryDate, profile, toast]);

  useEffect(() => {
    if (guest) return;
    let active = true;
    getWeeklyDashboard(diaryDate).then(({ days }) => {
      if (active) setWeeklyIntake(days.map((day) => ({
        day: day.label || new Date(day.date + "T00:00:00").toLocaleDateString("en-US", { weekday: "short" }),
        calories: day.kcal,
      })));
    }).catch(() => { if (active) setWeeklyIntake([]); });
    return () => { active = false; };
  }, [guest, diaryDate, savedDiary, profile]);

  /* --------------------------------------------- Load diary from API today */
  const loadDiaryForDate = useCallback(async (dateStr) => {
    if (!auth.isAuthenticated || dateStr !== localToday()) return;
    const request = ++diaryRequest.current;
    try {
      const logs = await LogsAPI.getLogs(dateStr);
      if (request !== diaryRequest.current || dateStr !== localToday()) return;
      setDiary(apiLogsToLocalDiary(logs), dateStr);
    } catch {
      if (request === diaryRequest.current) toast("Could not load your diary.");
    }
  }, [auth.isAuthenticated, setDiary, toast]);

  // Load today's diary when the session or local day changes.
  useEffect(() => {
    if (auth.isAuthenticated) {
      loadDiaryForDate(diaryDate);
    }
  }, [auth.isAuthenticated, diaryDate, loadDiaryForDate]);

  /* -------------------------------------------- Load water from API today */
  const loadWaterForDate = useCallback(async (dateStr) => {
    if (!auth.isAuthenticated || dateStr !== localToday()) return;
    const request = ++waterRequest.current;
    try {
      const entries = await WaterAPI.getWater(dateStr);
      if (request !== waterRequest.current || dateStr !== localToday()) return;
      const total = entries.reduce((sum, entry) => sum + entry.amount_ml, 0);
      setWater(() => ({ total, entries }), dateStr);
    } catch {
      if (request === waterRequest.current) toast("Could not load your water log.");
    }
  }, [auth.isAuthenticated, setWater, toast]);

  useEffect(() => {
    if (auth.isAuthenticated) {
      loadWaterForDate(diaryDate);
    }
  }, [auth.isAuthenticated, diaryDate, loadWaterForDate]);

  /* ------------------------------------------- Load pantry & grocery from API */
  const pantryRequest = useRef(0);
  const groceryRequest = useRef(0);
  const loadPantry = useCallback(async () => {
    if (guest) return;
    const request = ++pantryRequest.current;
    try {
      const items = await PantryGroceryAPI.getPantryItems();
      if (request !== pantryRequest.current) return;
      setPantry(items);
      const dash = await PantryGroceryAPI.getPantryDashboard();
      if (request === pantryRequest.current) setPantryDashboard(dash);
    } catch {
      if (request === pantryRequest.current) toast("Could not refresh your pantry.");
    }
  }, [guest, setPantry, toast]);

  const loadGrocery = useCallback(async () => {
    if (guest) return;
    const request = ++groceryRequest.current;
    try {
      const items = await PantryGroceryAPI.getGroceryItems();
      if (request === groceryRequest.current) setShopping(items);
    } catch {
      if (request === groceryRequest.current) toast("Could not load your shopping list.");
    }
  }, [guest, setShopping, toast]);

  useEffect(() => {
    loadPantry();
    loadGrocery();
  }, [loadPantry, loadGrocery]);

  /* ------------------------------- Diary ------------------------------ */
  const resolveFood = useCallback(
    (item) => item.customFood || FOODS.find((f) => f.id === item.foodId) || null,
    []
  );

  const totals = useMemo(() => {
    const perMeal = {};
    const all = { calories: 0, protein: 0, carbs: 0, fat: 0, count: 0 };
    for (const meal of Object.keys(diary)) {
      const acc = { calories: 0, protein: 0, carbs: 0, fat: 0, count: 0 };
      for (const item of diary[meal] || []) {
        const food = resolveFood(item);
        if (!food) continue;
        const s = item.servings || 1;
        acc.calories += food.calories * s;
        acc.protein += food.protein * s;
        acc.carbs += food.carbs * s;
        acc.fat += food.fat * s;
        acc.count += 1;
      }
      perMeal[meal] = acc;
      all.calories += acc.calories;
      all.protein += acc.protein;
      all.carbs += acc.carbs;
      all.fat += acc.fat;
      all.count += acc.count;
    }
    return { perMeal, ...all };
  }, [diary, resolveFood]);

  // Catalog items are calculated by the API. Built-in suggestions carry
  // nutrients per serving, while manual API logs store the full totals.
  const addDiaryItem = useCallback(
    async (meal, payload, servings = 1) => {
      const date = localToday();
      const time = new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
      // Map "snacks" (UI) → "snack" (API enum)
      const mealKey = meal === "snack" ? "snacks" : meal;
      const apiMeal = mealKey === "snacks" ? "snack" : mealKey;

      if (auth.isAuthenticated) {
        const { apiFood, customFood, portionGrams, portionLabel, portionId } = payload;
        const foodFields = apiFood ? {
          food_id: apiFood.id,
          food_name: apiFood.name_en,
          ...(portionId ? { portion_id: portionId } : { grams: portionGrams || 100 }),
        } : {
          food_name: customFood.name,
          kcal: customFood.calories * servings,
          protein_g: customFood.protein * servings,
          carbs_g: customFood.carbs * servings,
          fat_g: customFood.fat * servings,
          fibre_g: (customFood.fibre || 0) * servings,
        };
        const { log } = await LogsAPI.createLog({
          ...foodFields,
          meal: apiMeal,
          logged_at: nowUtcIso(),
          log_date: date,
          quantity: servings,
          portion_label: portionLabel || customFood?.serving || "serving",
          portion_grams: portionGrams || 100,
        });
        if (date === localToday()) {
          const [item] = apiLogsToLocalDiary([log])[mealKey];
          setDiary((d) => ({
            ...d,
            [mealKey]: [...(d[mealKey] || []).filter((entry) => entry.id !== item.id), item],
          }), date);
          void loadDiaryForDate(date);
        }
        return;
      }

      if (date !== localToday()) return;
      setDiary((d) => ({
        ...d,
        [mealKey]: [...(d[mealKey] || []), { ...payload, id: uid("f"), servings, time }],
      }), date);
    },
    [auth.isAuthenticated, setDiary, loadDiaryForDate]
  );

  const removeDiaryItem = useCallback(
    async (meal, id) => {
      if (auth.isAuthenticated) {
        try {
          await LogsAPI.deleteLog(id);
          diaryRequest.current += 1;
        } catch {
          toast("Could not remove this diary entry.");
          return false;
        }
      }
      setDiary((d) => ({ ...d, [meal]: (d[meal] || []).filter((x) => x.id !== id) }));
      toast("Removed from diary");
      return true;
    },
    [auth.isAuthenticated, setDiary, toast]
  );

  /* ------------------------------- Water ------------------------------ */
  const addWater = useCallback(
    async (ml = 250) => {
      const today = localToday();
      if (auth.isAuthenticated) {
        try {
          const { water_log } = await WaterAPI.addWater({
            amount_ml: ml,
            log_date: today,
            logged_at: nowUtcIso(),
          });
          if (today === localToday()) {
            setWater(({ entries }) => {
              const next = [water_log, ...entries.filter((entry) => entry.id !== water_log.id)];
              return { entries: next, total: next.reduce((sum, entry) => sum + entry.amount_ml, 0) };
            }, today);
            void loadWaterForDate(today);
          }
          toast(`+${ml} ml water logged`);
        } catch (err) {
          toast("Failed to log water — please retry.");
        }
      } else {
        setWater(({ total }) => ({ total: Math.min(6000, total + ml) }), today);
        toast(`+${ml} ml water logged`);
      }
    },
    [auth.isAuthenticated, setWater, loadWaterForDate, toast]
  );

  const resetWater = useCallback(async () => {
    const date = localToday();
    if (!guest) {
      if (!window.confirm("Delete all your water entries for today?")) return;
      try {
        await WaterAPI.clearWaterForDate(date);
      } catch {
        toast("Could not reset your water log.");
        return;
      }
    }
    if (date === localToday()) clearWater();
  }, [guest, clearWater, toast]);

  /* ------------------------------- Pantry ----------------------------- */
  const addIngredient = useCallback(
    async (item) => {
      if (auth.isAuthenticated) {
        try {
          const created = await PantryGroceryAPI.addPantryItem({
            name: item.name,
            category: item.category,
            quantity: Number(item.qty || item.quantity) || 1,
            unit: item.unit || "pcs",
            purchase_date: item.purchase_date || null,
            expiry_date: item.expiry_date || null,
            notes: item.notes || null,
            food_id: item.food_id || null,
          });
          setPantry((p) => [created, ...p.filter((item) => item.id !== created.id)]);
          loadPantry();
          toast(`${item.name} added to pantry`);
          return;
        } catch (err) {
          toast(err?.message || "Could not save changes to your account. Please retry.");
          return false;
        }
      }
      setPantry((p) => [...p, { id: uid("p"), tags: [norm(item.name)], ...item }]);
      toast(`${item.name} added to pantry`);
    },
    [auth.isAuthenticated, setPantry, loadPantry, toast]
  );

  const updateIngredient = useCallback(
    async (id, patch) => {
      if (auth.isAuthenticated) {
        try {
          const updated = await PantryGroceryAPI.updatePantryItem(id, {
            name: patch.name,
            category: patch.category,
            quantity: patch.qty !== undefined ? Number(patch.qty) : (patch.quantity !== undefined ? Number(patch.quantity) : undefined),
            unit: patch.unit,
            expiry_date: patch.expiry_date,
            purchase_date: patch.purchase_date,
            notes: patch.notes,
          });
          setPantry((p) => p.map((x) => (x.id === id ? { ...x, ...updated } : x)));
          loadPantry();
          return;
        } catch (err) {
          toast(err?.message || "Could not save changes to your account. Please retry.");
          return false;
        }
      }
      setPantry((p) => p.map((x) => (x.id === id ? { ...x, ...patch } : x)));
    },
    [auth.isAuthenticated, setPantry, loadPantry, toast]
  );

  const consumeIngredient = useCallback(
    async (id, amount = null) => {
      if (auth.isAuthenticated) {
        try {
          const res = await PantryGroceryAPI.consumePantryItem(id, amount);
          if (res.is_consumed) {
            setPantry((p) => p.filter((x) => x.id !== id));
            toast("Ingredient marked as consumed");
          } else {
            setPantry((p) => p.map((x) => (x.id === id ? { ...x, ...res } : x)));
            toast(`Used ${amount} ${res.unit || ""}`);
          }
          loadPantry();
          return;
        } catch (err) {
          toast(err?.message || "Could not save changes to your account. Please retry.");
          return false;
        }
      }
      setPantry((p) => p.filter((x) => x.id !== id));
      toast("Ingredient consumed");
    },
    [auth.isAuthenticated, setPantry, loadPantry, toast]
  );

  const removeIngredient = useCallback(
    async (id) => {
      if (auth.isAuthenticated) {
        try {
          await PantryGroceryAPI.deletePantryItem(id);
          setPantry((p) => p.filter((x) => x.id !== id));
          loadPantry();
          toast("Ingredient removed");
          return;
        } catch (err) {
          toast(err?.message || "Could not save changes to your account. Please retry.");
          return false;
        }
      }
      setPantry((p) => p.filter((x) => x.id !== id));
      toast("Ingredient removed");
    },
    [auth.isAuthenticated, setPantry, loadPantry, toast]
  );

  const haveIngredient = useCallback(
    (match) => {
      const m = norm(match);
      return pantry.some(
        (p) =>
          !p.is_consumed &&
          (norm(p.name).includes(m) ||
          m.includes(norm(p.name)) ||
          (p.tags || []).some((t) => m.includes(norm(t)) || norm(t).includes(m)))
      );
    },
    [pantry]
  );

  const recipeStats = useCallback(
    (recipe) => {
      const missing = recipe.ingredients.filter((i) => !haveIngredient(i.match));
      const have = recipe.ingredients.length - missing.length;
      return {
        have,
        total: recipe.ingredients.length,
        missing,
        ready: missing.length === 0,
        isAvailable: (match) => haveIngredient(match),
      };
    },
    [haveIngredient]
  );

  /* ----------------------------- Shopping ----------------------------- */
  const addShoppingItem = useCallback(
    async ({ name, category, qty, unit, source }) => {
      const cat = category || guessCategory(name);
      const parsedQty = parseFloat(qty) || 1;
      const parsedUnit = unit || (typeof qty === "string" && qty.includes(" ") ? qty.split(" ").slice(1).join(" ") : "pcs");
      if (auth.isAuthenticated) {
        try {
          const created = await PantryGroceryAPI.addGroceryItem({
            name,
            category: cat,
            quantity: parsedQty,
            unit: parsedUnit,
            notes: source,
          });
          groceryRequest.current += 1;
          setShopping((s) => [created, ...s.filter((item) => item.id !== created.id)]);
          toast(`${name} added to list`);
          return;
        } catch (err) {
          toast(err?.message || "Could not save changes to your account. Please retry.");
          return false;
        }
      }
      setShopping((s) => {
        if (s.some((x) => norm(x.name) === norm(name) && !x.purchased && !x.is_purchased)) return s;
        return [...s, { id: uid("sh"), name, category: cat, qty: qty || "1 unit", unit: parsedUnit, quantity: parsedQty, purchased: false, is_purchased: false, source }];
      });
      toast(`${name} added to list`);
    },
    [auth.isAuthenticated, setShopping, toast]
  );

  const addMissingToShopping = useCallback(
    async (items, source) => {
      if (auth.isAuthenticated) {
        try {
          const batchPayload = items.map((i) => ({
            name: i.name,
            category: guessCategory(i.name),
            quantity: parseFloat(i.qty) || 1,
            unit: i.unit || (typeof i.qty === "string" && i.qty.includes(" ") ? i.qty.split(" ").slice(1).join(" ") : "pcs"),
            notes: source,
          }));
          const createdList = await PantryGroceryAPI.addGroceryBatch(batchPayload, source);
          await loadGrocery();
          toast(createdList.length > 0 ? `${createdList.length} items added to shopping list` : "Already on your list");
          return createdList.length;
        } catch (err) {
          toast(err?.message || "Could not save changes to your account. Please retry.");
          return false;
        }
      }
      const existing = new Set(shopping.filter((x) => !x.purchased && !x.is_purchased).map((x) => norm(x.name)));
      const fresh = [];
      for (const i of items) {
        const key = norm(i.name);
        if (existing.has(key)) continue;
        existing.add(key);
        fresh.push({ id: uid("sh"), name: i.name, category: guessCategory(i.name), qty: i.qty || "1 unit", purchased: false, is_purchased: false, source });
      }
      if (fresh.length) setShopping((s) => [...s, ...fresh]);
      toast(fresh.length > 0 ? `${fresh.length} item${fresh.length > 1 ? "s" : ""} added to shopping list` : "Already on your shopping list");
      return fresh.length;
    },
    [auth.isAuthenticated, shopping, setShopping, loadGrocery, toast]
  );

  const purchaseGroceryItemAndSync = useCallback(
    async (id, purchasePayload) => {
      if (auth.isAuthenticated) {
        const res = await PantryGroceryAPI.purchaseAndSyncToPantry(id, purchasePayload);
        await Promise.all([loadGrocery(), loadPantry()]);
        toast(`Synced ${res.pantry_item?.name || "item"} to pantry!`);
        return res;
      }
      // Local fallback
      setShopping((s) => s.map((x) => (x.id === id ? { ...x, purchased: true, is_purchased: true } : x)));
      const target = shopping.find((x) => x.id === id);
      if (target) {
        addIngredient({
          name: target.name,
          category: target.category,
          qty: purchasePayload.purchased_quantity || target.quantity || 1,
          unit: purchasePayload.unit || target.unit || "pcs",
        });
      }
      toast("Marked as purchased and added to pantry");
      return { message: "Item purchased and added to pantry" };
    },
    [auth.isAuthenticated, shopping, loadGrocery, loadPantry, setShopping, addIngredient, toast]
  );

  const unpurchaseGroceryItem = useCallback(
    async (id) => {
      if (auth.isAuthenticated) {
        await PantryGroceryAPI.unpurchaseGroceryItem(id);
        await loadGrocery();
        toast("Item marked as unpurchased");
        return;
      }
      setShopping((s) => s.map((x) => (x.id === id ? { ...x, purchased: false, is_purchased: false } : x)));
      toast("Item marked as unpurchased");
    },
    [auth.isAuthenticated, loadGrocery, setShopping, toast]
  );

  const correctGroceryPurchase = useCallback(
    async (id, newQty) => {
      if (auth.isAuthenticated) {
        const res = await PantryGroceryAPI.correctPurchaseQuantity(id, newQty);
        await Promise.all([loadGrocery(), loadPantry()]);
        toast("Purchase quantity corrected");
        return res;
      }
    },
    [auth.isAuthenticated, loadGrocery, loadPantry, toast]
  );

  const removeShoppingItem = useCallback(
    async (id) => {
      if (auth.isAuthenticated) {
        try {
          await PantryGroceryAPI.deleteGroceryItem(id);
          groceryRequest.current += 1;
          setShopping((s) => s.filter((x) => x.id !== id));
          toast("Item removed");
          return;
        } catch (err) {
          toast(err?.message || "Could not save changes to your account. Please retry.");
          return false;
        }
      }
      setShopping((s) => s.filter((x) => x.id !== id));
      toast("Item removed");
    },
    [auth.isAuthenticated, setShopping, toast]
  );

  const clearPurchased = useCallback(
    async () => {
      if (auth.isAuthenticated) {
        try {
          await PantryGroceryAPI.clearPurchasedGrocery();
          groceryRequest.current += 1;
          setShopping((s) => s.filter((x) => !x.purchased && !x.is_purchased));
          toast("Cleared purchased items");
          return;
        } catch (err) {
          toast(err?.message || "Could not save changes to your account. Please retry.");
          return false;
        }
      }
      setShopping((s) => s.filter((x) => !x.purchased && !x.is_purchased));
      toast("Cleared purchased items");
    },
    [auth.isAuthenticated, setShopping, toast]
  );

  const savePreference = useCallback(async (key, enabled) => {
    if (savingPreference) return;
    setSavingPreference(true);
    try {
      if (!guest) {
        const { profile } = await AuthAPI.updateMe({ preferences: { [key]: enabled } });
        if (profile?.preferences?.[key] !== enabled) throw new Error();
      }
      setPrefs((current) => ({ ...current, [key]: enabled }));
    } catch {
      toast("Could not save your notification preference. Please retry.");
    } finally {
      setSavingPreference(false);
    }
  }, [guest, savingPreference, setPrefs, toast]);

  /* --------------------------- Notifications --------------------------- */
  const unreadCount = notifications.filter((n) => !n.read).length;
  const markAllRead = useCallback(
    () => setNotifications((ns) => ns.map((n) => ({ ...n, read: true }))),
    [setNotifications]
  );

  const resetApp = useCallback(() => {
    if (guest) {
      resetGuestData();
      window.location.reload();
    } else {
      logout();
    }
  }, [guest, logout]);

  const value = {
    auth, authModalOpen, setAuthModalOpen, login, logout,
    profile, setProfile, weeklyIntake,
    targets, missingFields,
    prefs, savePreference, savingPreference,
    diary, diaryDate, totals, addDiaryItem, removeDiaryItem, resolveFood,
    loadDiaryForDate,
    water, waterLogs, addWater, resetWater, loadWaterForDate,
    pantry, pantryDashboard, loadPantry, addIngredient, updateIngredient, consumeIngredient, removeIngredient,
    haveIngredient, recipeStats,
    shopping, loadGrocery, addShoppingItem, addMissingToShopping, removeShoppingItem, clearPurchased,
    purchaseGroceryItemAndSync, unpurchaseGroceryItem, correctGroceryPurchase,
    notifications, unreadCount, markAllRead,
    toasts, toast,
    weather,
    resetDemo: resetApp,
    resetApp,
    apiProfileToLocal,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
