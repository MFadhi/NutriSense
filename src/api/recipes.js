import { get, post } from "./client";

export const getRecipes = (params = {}) => {
  const q = new URLSearchParams();
  if (params.search) q.set("search", params.search);
  if (params.q) q.set("q", params.q);
  if (params.meal_type && params.meal_type !== "all") q.set("meal_type", params.meal_type);
  if (params.diet && params.diet !== "all") q.set("diet", params.diet);
  if (params.max_time) q.set("max_time", params.max_time);
  if (params.max_calories) q.set("max_calories", params.max_calories);
  if (params.only_favorites) q.set("only_favorites", "true");
  const qs = q.toString();
  return get(`/recipes${qs ? `?${qs}` : ""}`);
};

export const getRecipe = (id) => get(`/recipes/${id}`);

export const getPantryRecommendations = (params = {}) => {
  const q = new URLSearchParams();
  if (params.diet) q.set("diet", params.diet);
  if (params.limit) q.set("limit", params.limit);
  const qs = q.toString();
  return get(`/recipes/recommended/pantry${qs ? `?${qs}` : ""}`);
};

export const getLabRecommendations = (limit = 15) =>
  get(`/recipes/recommended/lab?limit=${limit}`);

export const getRecipeAvailability = (id, servings = null) => {
  const q = servings ? `?servings=${servings}` : "";
  return get(`/recipes/${id}/availability${q}`);
};

export const prepareRecipe = (id, payload = {}) =>
  post(`/recipes/${id}/prepare`, payload);

export const addMissingRecipeToGrocery = (id, servings = null) =>
  post(`/recipes/${id}/add-missing-to-grocery`, servings ? { servings } : {});

export const toggleRecipeFavorite = (id) =>
  post(`/recipes/${id}/favorite`, {});

export const getFavoriteRecipes = () => get("/recipes/favorites");

export const getRecipeHistory = () => get("/recipes/history");

export const generateGroceryFromMealPlan = (planId = null) =>
  post("/grocery/from-meal-plan", planId ? { plan_id: planId } : {});
