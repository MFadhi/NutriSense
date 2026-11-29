import { useEffect, useMemo, useState, useCallback } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  Activity,
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock,
  FileText,
  Flame,
  Heart,
  ListPlus,
  Package,
  Search,
  Sparkles,
  Zap,
} from "lucide-react";
import { useApp } from "../context/AppContext";
import RecipeModal from "../components/RecipeModal";
import { Badge, Card, PageHeader, ProgressBar } from "../components/ui";
import * as RecipesAPI from "../api/recipes";

const MEAL_FILTERS = [
  { id: "all", label: "All Meals" },
  { id: "breakfast", label: "Breakfast" },
  { id: "lunch", label: "Lunch" },
  { id: "dinner", label: "Dinner" },
  { id: "snack", label: "Snack" },
];

const DIET_FILTERS = [
  { id: "all", label: "All Diets" },
  { id: "veg", label: "Vegetarian" },
  { id: "vegan", label: "Vegan" },
  { id: "nonveg", label: "Non-Veg" },
  { id: "eggetarian", label: "Eggetarian" },
];

export default function Recipes() {
  const { pantry, auth, addMissingToShopping, toast } = useApp();
  const navigate = useNavigate();
  const location = useLocation();

  const [selectedRecipe, setSelectedRecipe] = useState(null);

  // Section A: Pantry Recommendations
  const [pantryRecipes, setPantryRecipes] = useState([]);
  const [loadingPantry, setLoadingPantry] = useState(true);

  // Section B: Lab Recommendations
  const [labData, setLabData] = useState({
    has_lab_data: false,
    message: "",
    disclaimer: "",
    active_insights: [],
    recipes: [],
  });
  const [loadingLab, setLoadingLab] = useState(true);

  // Section C: General Discovery
  const [discoveredRecipes, setDiscoveredRecipes] = useState([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [mealFilter, setMealFilter] = useState("all");
  const [dietFilter, setDietFilter] = useState("all");
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [loadingDiscovery, setLoadingDiscovery] = useState(true);

  // Load Section A: Pantry Recommendations
  const fetchPantryRecommendations = useCallback(async () => {
    if (!auth.isAuthenticated) {
      setLoadingPantry(false);
      return;
    }
    try {
      const res = await RecipesAPI.getPantryRecommendations();
      setPantryRecipes(res.recipes || []);
    } catch (err) {
      console.warn("Failed to load pantry recommendations:", err);
    } finally {
      setLoadingPantry(false);
    }
  }, [auth.isAuthenticated]);

  // Load Section B: Lab Recommendations
  const fetchLabRecommendations = useCallback(async () => {
    if (!auth.isAuthenticated) {
      setLoadingLab(false);
      return;
    }
    try {
      const res = await RecipesAPI.getLabRecommendations();
      setLabData(res);
    } catch (err) {
      console.warn("Failed to load lab recommendations:", err);
    } finally {
      setLoadingLab(false);
    }
  }, [auth.isAuthenticated]);

  // Load Section C: Explore All Recipes
  const fetchDiscoveredRecipes = useCallback(async () => {
    try {
      const res = await RecipesAPI.getRecipes({
        search: searchQuery,
        meal_type: mealFilter,
        diet: dietFilter,
        only_favorites: onlyFavorites,
      });
      setDiscoveredRecipes(res || []);
    } catch (err) {
      console.warn("Failed to load recipes:", err);
    } finally {
      setLoadingDiscovery(false);
    }
  }, [searchQuery, mealFilter, dietFilter, onlyFavorites]);

  // Load data on mount / auth change
  useEffect(() => {
    fetchPantryRecommendations();
    fetchLabRecommendations();
  }, [fetchPantryRecommendations, fetchLabRecommendations]);

  // When pantry inventory changes, automatically refresh pantry recommendations!
  useEffect(() => {
    fetchPantryRecommendations();
  }, [pantry, fetchPantryRecommendations]);

  useEffect(() => {
    fetchDiscoveredRecipes();
  }, [fetchDiscoveredRecipes]);

  // Deep linking check
  useEffect(() => {
    if (location.state?.openRecipe) {
      RecipesAPI.getRecipe(location.state.openRecipe)
        .then((r) => r && setSelectedRecipe(r))
        .catch(() => {});
      navigate(location.pathname, { replace: true, state: {} });
    }
  }, [location.state, location.pathname, navigate]);

  const handleFavoriteToggle = async (recipeId, currentFavState) => {
    if (auth.isAuthenticated) {
      try {
        const res = await RecipesAPI.toggleRecipeFavorite(recipeId);
        toast(res.is_favorite ? "Saved to favorites" : "Removed from favorites");
        // Update local state across all sections
        const updateFav = (list) =>
          list.map((r) => (r.id === recipeId ? { ...r, is_favorite: res.is_favorite } : r));
        setPantryRecipes(updateFav);
        setLabData((prev) => ({ ...prev, recipes: updateFav(prev.recipes) }));
        setDiscoveredRecipes(updateFav);
      } catch (err) {
        toast("Failed to update favorite");
      }
    } else {
      toast("Please sign in to save favorite recipes");
    }
  };

  const handleAddMissingToGrocery = async (recipe) => {
    if (auth.isAuthenticated) {
      try {
        await RecipesAPI.addMissingRecipeToGrocery(recipe.id);
        toast(`Added missing ingredients for ${recipe.name} to shopping list`);
      } catch (err) {
        toast("Failed to add to shopping list");
      }
    } else {
      const missing = (recipe.pantry_match?.missing_ingredients || []).map((m) => ({
        name: m.name,
        qty: `${m.missing_quantity} ${m.unit || "pcs"}`,
      }));
      addMissingToShopping(missing, recipe.name);
    }
  };

  return (
    <div className="space-y-10">
      <PageHeader
        title="Recipe Recommendations"
        subtitle="Intelligent recipe matching powered by your kitchen pantry inventory and confirmed clinical laboratory reports."
      />

      {/* =================================================================== */}
      {/* SECTION A: BASED ON YOUR PANTRY */}
      {/* =================================================================== */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2.5">
          <div className="flex items-center gap-2">
            <span className="grid h-8 w-8 place-items-center rounded-xl bg-leaf-100 text-leaf-700">
              <Package size={17} />
            </span>
            <div>
              <h2 className="text-base font-extrabold text-ink">Based on Your Pantry</h2>
              <p className="text-xs font-semibold text-mist">
                Matched to active, non-expired ingredients currently available in your kitchen.
              </p>
            </div>
          </div>
          {pantryRecipes.filter((r) => r.match_percentage === 100).length > 0 && (
            <span className="rounded-full bg-leaf-100 px-3 py-1 text-xs font-extrabold text-leaf-800">
              {pantryRecipes.filter((r) => r.match_percentage === 100).length} Ready to Cook
            </span>
          )}
        </div>

        {loadingPantry ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((i) => (
              <Card key={i} className="h-64 animate-pulse bg-leaf-50/40 p-4" />
            ))}
          </div>
        ) : pantryRecipes.length === 0 ? (
          <Card className="p-6 text-center">
            <p className="text-sm font-semibold text-mist">
              No matching recipes found for your current pantry inventory. Add ingredients in My Pantry to see live recommendations!
            </p>
          </Card>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {pantryRecipes.map((r) => {
              const isReady = r.match_percentage >= 100;
              const isAlmost = r.match_percentage >= 60 && !isReady;

              return (
                <Card key={r.id} hover className="flex flex-col overflow-hidden">
                  <div className="relative h-44 w-full">
                    <img
                      src={r.image || r.image_url}
                      alt={r.name}
                      loading="lazy"
                      className="absolute inset-0 h-full w-full object-cover"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-ink/60 via-transparent to-transparent" />

                    {/* Ready or Match Badge */}
                    <span className="absolute top-3 left-3">
                      {isReady ? (
                        <span className="flex items-center gap-1 rounded-full bg-leaf-500 px-2.5 py-1 text-[11px] font-extrabold text-white shadow-md">
                          <CheckCircle2 size={12} /> Ready to Cook
                        </span>
                      ) : isAlmost ? (
                        <span className="flex items-center gap-1 rounded-full bg-amber-500 px-2.5 py-1 text-[11px] font-extrabold text-white shadow-md">
                          Almost Ready ({Math.round(r.match_percentage)}%)
                        </span>
                      ) : (
                        <span className="rounded-full bg-ink/60 px-2.5 py-1 text-[11px] font-extrabold text-white backdrop-blur">
                          {Math.round(r.match_percentage)}% Match
                        </span>
                      )}
                    </span>

                    {/* Favorite Button */}
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleFavoriteToggle(r.id, r.is_favorite);
                      }}
                      className={`absolute top-3 right-3 grid h-8 w-8 place-items-center rounded-full backdrop-blur transition-all ${
                        r.is_favorite ? "bg-red-500 text-white" : "bg-ink/40 text-white hover:bg-ink/60"
                      }`}
                      title={r.is_favorite ? "Remove favorite" : "Save as favorite"}
                    >
                      <Heart size={15} className={r.is_favorite ? "fill-white" : ""} />
                    </button>

                    <span className="absolute bottom-3 left-3 flex items-center gap-1.5 text-[11px] font-bold text-white">
                      <Clock size={11} /> {r.time} min · <Zap size={11} /> {r.protein} g protein · <Flame size={11} /> {r.calories} kcal
                    </span>
                  </div>

                  <div className="flex flex-1 flex-col p-4">
                    <p className="text-[14.5px] font-extrabold text-ink line-clamp-1">{r.name}</p>
                    <p className="mt-0.5 text-[11px] font-semibold text-mist truncate">
                      {(r.tags || []).join(" · ")}
                    </p>

                    {/* Pantry Match Bar */}
                    <div className="mt-3">
                      <div className="mb-1 flex justify-between text-[10.5px] font-extrabold">
                        <span className="text-mist uppercase tracking-wide">Pantry availability</span>
                        <span className="text-leaf-600 font-extrabold">
                          {r.available_count}/{r.available_count + r.missing_count} ingredients
                        </span>
                      </div>
                      <ProgressBar value={r.available_count} max={r.available_count + r.missing_count} height={6} />
                    </div>

                    {/* Missing chips */}
                    <div className="mt-2.5 min-h-[24px] flex flex-wrap items-center gap-1">
                      {r.missing_count > 0 ? (
                        <>
                          <span className="text-[10px] font-bold text-amber-700">Need:</span>
                          {(r.pantry_match?.missing_ingredients || []).slice(0, 2).map((m) => (
                            <Badge key={m.name} color="amber" className="text-[9.5px]">
                              {m.name}
                            </Badge>
                          ))}
                          {r.missing_count > 2 && (
                            <Badge color="gray" className="text-[9.5px]">
                              +{r.missing_count - 2} more
                            </Badge>
                          )}
                        </>
                      ) : (
                        <span className="text-[10.5px] font-bold text-leaf-600 flex items-center gap-1">
                          <CheckCircle2 size={12} /> All ingredients stocked in pantry
                        </span>
                      )}
                    </div>

                    {/* Card Action Buttons */}
                    <div className="mt-auto pt-3 flex gap-2">
                      <button
                        className="btn btn-outline btn-xs flex-1 font-bold"
                        onClick={() => setSelectedRecipe(r)}
                      >
                        View Recipe
                      </button>
                      {r.missing_count > 0 && (
                        <button
                          className="btn btn-soft btn-xs text-leaf-700"
                          title="Add missing items to shopping list"
                          onClick={() => handleAddMissingToGrocery(r)}
                        >
                          <ListPlus size={13} />
                        </button>
                      )}
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </section>

      {/* =================================================================== */}
      {/* SECTION B: BASED ON YOUR LAB REPORTS */}
      {/* =================================================================== */}
      <section className="space-y-4 rounded-2xl border border-leaf-200 bg-leaf-50/40 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-leaf-200/80 pb-3">
          <div className="flex items-center gap-2.5">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-leaf-200 text-leaf-800">
              <Activity size={19} />
            </span>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-extrabold text-ink">Based on Your Lab Reports</h2>
                <span className="rounded-full bg-leaf-100 px-2 py-0.5 text-[10px] font-extrabold text-leaf-800 uppercase tracking-wider">
                  Clinical Insights
                </span>
              </div>
              <p className="text-xs font-semibold text-mist">
                Personalized recipes aligned with your confirmed laboratory parameters and nutritional priorities.
              </p>
            </div>
          </div>
        </div>

        {/* Informational Medical Safety Disclaimer */}
        <p className="text-[11px] leading-relaxed font-semibold text-mist italic">
          Disclaimer: {labData.disclaimer || "Recommendations represent general educational nutritional guidance and do not replace professional medical advice."}
        </p>

        {loadingLab ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((i) => (
              <Card key={i} className="h-64 animate-pulse bg-white p-4" />
            ))}
          </div>
        ) : !labData.has_lab_data ? (
          <Card className="flex flex-col items-center justify-center p-8 text-center bg-white">
            <span className="grid h-12 w-12 place-items-center rounded-full bg-leaf-100 text-leaf-700 mb-3">
              <FileText size={22} />
            </span>
            <h3 className="text-sm font-extrabold text-ink">No Confirmed Laboratory Report Found</h3>
            <p className="mt-1 max-w-md text-xs font-medium text-mist">
              {labData.message || "Upload and confirm your laboratory report to receive personalized recipe recommendations based on your nutritional needs."}
            </p>
            <button
              onClick={() => navigate("/labs")}
              className="btn btn-primary btn-sm mt-4"
            >
              Go to Lab Reports <ArrowRight size={14} />
            </button>
          </Card>
        ) : labData.recipes.length === 0 ? (
          <Card className="p-6 text-center bg-white">
            <p className="text-sm font-semibold text-mist">
              {labData.message || "Your laboratory parameters are within normal ranges. Explore our general recipe collection below!"}
            </p>
          </Card>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {labData.recipes.map((r) => (
              <Card key={r.id} hover className="flex flex-col overflow-hidden bg-white">
                <div className="relative h-44 w-full">
                  <img
                    src={r.image || r.image_url}
                    alt={r.name}
                    loading="lazy"
                    className="absolute inset-0 h-full w-full object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-ink/65 via-transparent to-transparent" />

                  {/* Lab Insight Tag Badge */}
                  <span className="absolute top-3 left-3">
                    <span className="flex items-center gap-1 rounded-full bg-leaf-600 px-2.5 py-1 text-[10px] font-extrabold text-white shadow-md">
                      <Sparkles size={11} /> Clinical Match
                    </span>
                  </span>

                  {/* Favorite Button */}
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleFavoriteToggle(r.id, r.is_favorite);
                    }}
                    className={`absolute top-3 right-3 grid h-8 w-8 place-items-center rounded-full backdrop-blur transition-all ${
                      r.is_favorite ? "bg-red-500 text-white" : "bg-ink/40 text-white hover:bg-ink/60"
                    }`}
                    title={r.is_favorite ? "Remove favorite" : "Save as favorite"}
                  >
                    <Heart size={15} className={r.is_favorite ? "fill-white" : ""} />
                  </button>

                  <span className="absolute bottom-3 left-3 flex items-center gap-1.5 text-[11px] font-bold text-white">
                    <Clock size={11} /> {r.time} min · <Zap size={11} /> {r.protein} g protein · <Flame size={11} /> {r.calories} kcal
                  </span>
                </div>

                <div className="flex flex-1 flex-col p-4">
                  <p className="text-[14.5px] font-extrabold text-ink line-clamp-1">{r.name}</p>

                  {/* Clinical Reason Box */}
                  <div className="mt-2 rounded-xl bg-leaf-50 p-2.5 text-[11px] font-semibold text-leaf-800 leading-snug">
                    {r.lab_explanation}
                  </div>

                  {/* Contextual Pantry Availability */}
                  <div className="mt-3 flex items-center justify-between text-[11px] font-bold text-mist">
                    <span>Pantry stock:</span>
                    <span className="text-ink">
                      {r.available_count}/{r.available_count + r.missing_count} ingredients
                    </span>
                  </div>

                  {/* Action Buttons */}
                  <div className="mt-auto pt-3 flex gap-2">
                    <button
                      className="btn btn-outline btn-xs flex-1 font-bold"
                      onClick={() => setSelectedRecipe(r)}
                    >
                      View Recipe
                    </button>
                    {r.missing_count > 0 && (
                      <button
                        className="btn btn-soft btn-xs text-leaf-700"
                        title="Add missing items to shopping list"
                        onClick={() => handleAddMissingToGrocery(r)}
                      >
                        <ListPlus size={13} />
                      </button>
                    )}
                  </div>
                </div>
              </Card>
            ))}
          </div>
        )}
      </section>

      {/* =================================================================== */}
      {/* SECTION C: EXPLORE ALL RECIPES */}
      {/* =================================================================== */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-2.5">
          <div>
            <h2 className="text-base font-extrabold text-ink">Explore All Recipes</h2>
            <p className="text-xs font-semibold text-mist">
              Discover curated wholesome Indian and international recipes with verifiable nutrition.
            </p>
          </div>

          {/* Search bar */}
          <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
            <Search size={15} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-mist" />
            <input
              className="input !pl-10 text-xs"
              placeholder="Search recipes, ingredients…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
        </div>

        {/* Filter Pills */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Meal types */}
          <div className="flex flex-wrap gap-1">
            {MEAL_FILTERS.map((f) => (
              <button
                key={f.id}
                onClick={() => setMealFilter(f.id)}
                className={`rounded-full border px-3 py-1 text-xs font-bold transition-all ${
                  mealFilter === f.id
                    ? "border-leaf-400 bg-leaf-400 text-white shadow-sm"
                    : "border-line bg-white text-mist hover:border-leaf-300 hover:text-leaf-700"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="h-4 w-px bg-line mx-1 hidden sm:block" />

          {/* Diet filters */}
          <div className="flex flex-wrap gap-1">
            {DIET_FILTERS.map((d) => (
              <button
                key={d.id}
                onClick={() => setDietFilter(d.id)}
                className={`rounded-full border px-3 py-1 text-xs font-bold transition-all ${
                  dietFilter === d.id
                    ? "border-leaf-400 bg-leaf-400 text-white shadow-sm"
                    : "border-line bg-white text-mist hover:border-leaf-300 hover:text-leaf-700"
                }`}
              >
                {d.label}
              </button>
            ))}
          </div>

          <div className="h-4 w-px bg-line mx-1 hidden sm:block" />

          {/* Favorites toggle */}
          <button
            onClick={() => setOnlyFavorites((prev) => !prev)}
            className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold transition-all ${
              onlyFavorites
                ? "border-red-400 bg-red-500 text-white shadow-sm"
                : "border-line bg-white text-mist hover:border-red-300 hover:text-red-500"
            }`}
          >
            <Heart size={13} className={onlyFavorites ? "fill-white" : ""} />
            Favorites
          </button>
        </div>

        {/* Discovered Grid */}
        {loadingDiscovery ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <Card key={i} className="h-64 animate-pulse bg-leaf-50/30 p-4" />
            ))}
          </div>
        ) : discoveredRecipes.length === 0 ? (
          <Card className="p-8 text-center">
            <p className="text-sm font-semibold text-mist">
              No recipes matched your search or filters. Try adjusting your search term or filter tags.
            </p>
          </Card>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {discoveredRecipes.map((r) => (
              <Card key={r.id} hover className="flex flex-col overflow-hidden">
                <div className="relative h-44 w-full">
                  <img
                    src={r.image || r.image_url}
                    alt={r.name}
                    loading="lazy"
                    className="absolute inset-0 h-full w-full object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-ink/60 via-transparent to-transparent" />

                  {/* Favorite button */}
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleFavoriteToggle(r.id, r.is_favorite);
                    }}
                    className={`absolute top-3 right-3 grid h-8 w-8 place-items-center rounded-full backdrop-blur transition-all ${
                      r.is_favorite ? "bg-red-500 text-white" : "bg-ink/40 text-white hover:bg-ink/60"
                    }`}
                    title={r.is_favorite ? "Remove favorite" : "Save as favorite"}
                  >
                    <Heart size={15} className={r.is_favorite ? "fill-white" : ""} />
                  </button>

                  <span className="absolute bottom-3 left-3 flex items-center gap-1.5 text-[11px] font-bold text-white">
                    <Clock size={11} /> {r.time} min · <Zap size={11} /> {r.protein} g protein · <Flame size={11} /> {r.calories} kcal
                  </span>
                </div>

                <div className="flex flex-1 flex-col p-4">
                  <p className="text-[14.5px] font-extrabold text-ink line-clamp-1">{r.name}</p>
                  <p className="mt-0.5 text-[11px] font-semibold text-mist truncate">
                    {(r.tags || []).join(" · ")}
                  </p>

                  {/* Pantry availability match */}
                  <div className="mt-3">
                    <div className="mb-1 flex justify-between text-[10.5px] font-extrabold">
                      <span className="text-mist uppercase tracking-wide">Pantry match</span>
                      <span className="text-leaf-600 font-extrabold">
                        {r.available_count}/{r.available_count + r.missing_count}
                      </span>
                    </div>
                    <ProgressBar value={r.available_count} max={r.available_count + r.missing_count} height={6} />
                  </div>

                  <div className="mt-auto pt-3 flex gap-2">
                    <button
                      className="btn btn-outline btn-xs flex-1 font-bold"
                      onClick={() => setSelectedRecipe(r)}
                    >
                      View Recipe
                    </button>
                    {r.missing_count > 0 && (
                      <button
                        className="btn btn-soft btn-xs text-leaf-700"
                        title="Add missing items to shopping list"
                        onClick={() => handleAddMissingToGrocery(r)}
                      >
                        <ListPlus size={13} />
                      </button>
                    )}
                  </div>
                </div>
              </Card>
            ))}
          </div>
        )}
      </section>

      {/* Recipe Modal */}
      {selectedRecipe && (
        <RecipeModal
          recipe={selectedRecipe}
          onClose={() => setSelectedRecipe(null)}
          onFavoriteToggle={(id, fav) => {
            const update = (list) =>
              list.map((r) => (r.id === id ? { ...r, is_favorite: fav } : r));
            setPantryRecipes(update);
            setLabData((prev) => ({ ...prev, recipes: update(prev.recipes) }));
            setDiscoveredRecipes(update);
          }}
          onPantryUpdated={() => {
            fetchPantryRecommendations();
            fetchDiscoveredRecipes();
          }}
        />
      )}
    </div>
  );
}
