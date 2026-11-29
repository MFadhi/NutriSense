import { useState } from "react";
import {
  Activity,
  Check,
  CheckCircle2,
  ChefHat,
  CircleAlert,
  Clock,
  Flame,
  Heart,
  ListPlus,
  Minus,
  Plus,
  Users,
  UtensilsCrossed,
  Zap,
} from "lucide-react";
import { useApp } from "../context/AppContext";
import { Badge, Modal, ProgressBar } from "./ui";
import * as RecipesAPI from "../api/recipes";

export default function RecipeModal({
  recipe,
  onClose,
  onFavoriteToggle,
  onPantryUpdated,
}) {
  const { pantry, loadPantry, addMissingToShopping, auth, toast } = useApp();

  const [servings, setServings] = useState(() => (recipe?.servings ? Number(recipe.servings) : 2));
  const [isFavorite, setIsFavorite] = useState(() => !!recipe?.is_favorite);
  const [prepareModalOpen, setPrepareModalOpen] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [addingGrocery, setAddingGrocery] = useState(false);

  if (!recipe) return null;

  const baseServings = Number(recipe.servings) || 2;
  const scale = servings / baseServings;

  // Scaled nutrients
  const calories = Math.round(Number(recipe.calories || 0) * scale);
  const protein = Math.round(Number(recipe.protein_g || recipe.protein || 0) * scale);
  const carbs = Math.round(Number(recipe.carbs_g || recipe.carbs || 0) * scale);
  const fat = Math.round(Number(recipe.fat_g || recipe.fat || 0) * scale);
  const fibre = Math.round(Number(recipe.fibre_g || recipe.fibre || 0) * scale);

  // Scaled ingredients and pantry availability calculation
  const ingredients = (recipe.ingredients || []).map((ing) => {
    const rawQty = Number(ing.quantity || 1) * scale;
    const cleanName = ing.name.toLowerCase();
    const keyword = (ing.match_keyword || ing.match || cleanName).toLowerCase();

    // Find in user's active non-expired pantry
    let availableStock = 0;
    const now = new Date();
    pantry.forEach((p) => {
      if (p.is_consumed) return;
      if (p.expiry_date && new Date(p.expiry_date) < now) return;
      const pName = p.name.toLowerCase();
      if (pName.includes(keyword) || keyword.includes(pName) || pName.includes(cleanName)) {
        availableStock += Number(p.quantity || p.qty || 0);
      }
    });

    const isAvailable = availableStock >= rawQty * 0.99;
    const missingQty = Math.max(0, Math.round((rawQty - availableStock) * 10) / 10);

    return {
      ...ing,
      scaledQty: Math.round(rawQty * 10) / 10,
      availableStock: Math.round(availableStock * 10) / 10,
      isAvailable,
      missingQty,
    };
  });

  const availableCount = ingredients.filter((i) => i.isAvailable).length;
  const missingIngredients = ingredients.filter((i) => !i.isAvailable);
  const matchPct = ingredients.length > 0 ? Math.round((availableCount / ingredients.length) * 100) : 100;

  const handleFavoriteToggle = async () => {
    setIsFavorite((prev) => !prev);
    if (auth.isAuthenticated) {
      try {
        const res = await RecipesAPI.toggleRecipeFavorite(recipe.id);
        setIsFavorite(res.is_favorite);
        toast(res.is_favorite ? "Saved to favorite recipes" : "Removed from favorites");
        if (onFavoriteToggle) onFavoriteToggle(recipe.id, res.is_favorite);
        return;
      } catch (err) {
        setIsFavorite((prev) => !prev);
        toast("Failed to update favorite");
      }
    } else {
      toast(!isFavorite ? "Saved to favorites" : "Removed from favorites");
    }
  };

  const handleAddMissingToGrocery = async () => {
    setAddingGrocery(true);
    try {
      if (auth.isAuthenticated) {
        await RecipesAPI.addMissingRecipeToGrocery(recipe.id, servings);
        toast(`Added missing ingredients to shopping list`);
      } else {
        addMissingToShopping(
          missingIngredients.map((m) => ({
            name: m.name,
            qty: `${m.missingQty} ${m.unit || "pcs"}`,
          })),
          recipe.name
        );
      }
      onClose();
    } catch (err) {
      toast("Could not add to grocery list");
    } finally {
      setAddingGrocery(false);
    }
  };

  const handleConfirmPrepare = async () => {
    setPreparing(true);
    try {
      if (auth.isAuthenticated) {
        const receipt = await RecipesAPI.prepareRecipe(recipe.id, { servings });
        await loadPantry();
        toast(receipt.message || `Prepared ${recipe.name}! Pantry inventory updated.`);
        if (onPantryUpdated) onPantryUpdated();
      } else {
        toast(`Cooked ${recipe.name}! Enjoy your meal.`);
      }
      setPrepareModalOpen(false);
      onClose();
    } catch (err) {
      toast(err.message || "Failed to deduct pantry stock.");
    } finally {
      setPreparing(false);
    }
  };

  return (
    <>
      <Modal
        open={!!recipe && !prepareModalOpen}
        onClose={onClose}
        title={recipe.name}
        subtitle={`${recipe.time || (recipe.prep_time_minutes + recipe.cook_time_minutes)} min · ${recipe.difficulty || "Easy"} · ${(recipe.tags || []).join(" · ")}`}
        maxW="max-w-2xl"
      >
        <div className="relative">
          <img
            src={recipe.image || recipe.image_url}
            alt={recipe.name}
            className="h-48 w-full rounded-2xl border border-line object-cover sm:h-56"
          />
          <button
            onClick={handleFavoriteToggle}
            className={`absolute top-3 right-3 grid h-9 w-9 place-items-center rounded-full backdrop-blur transition-all ${
              isFavorite
                ? "bg-red-500 text-white shadow-md"
                : "bg-ink/40 text-white hover:bg-ink/60"
            }`}
            title={isFavorite ? "Remove from favorites" : "Save as favorite"}
          >
            <Heart size={18} className={isFavorite ? "fill-white" : ""} />
          </button>
        </div>

        {/* Clinical Rationale Badge if from Lab Insights */}
        {recipe.lab_explanation && (
          <div className="mt-4 rounded-xl border border-leaf-300 bg-leaf-50/80 p-3.5 text-xs text-leaf-800">
            <div className="mb-1 flex items-center gap-1.5 font-extrabold text-leaf-700 uppercase tracking-wide">
              <Activity size={14} />
              <span>Recommended Based on Your Lab Insights</span>
            </div>
            <p className="font-semibold leading-relaxed text-ink/80">{recipe.lab_explanation}</p>
          </div>
        )}

        {/* Servings Adjuster Bar */}
        <div className="mt-4 flex items-center justify-between rounded-xl bg-leaf-50 px-4 py-2.5">
          <div className="flex items-center gap-2">
            <Users size={16} className="text-leaf-600" />
            <span className="text-xs font-bold text-ink">Servings</span>
          </div>
          <div className="flex items-center gap-3">
            <button
              className="icon-btn h-7 w-7 bg-white shadow-sm"
              onClick={() => setServings((s) => Math.max(1, s - 1))}
              disabled={servings <= 1}
            >
              <Minus size={13} />
            </button>
            <span className="w-6 text-center text-sm font-extrabold text-ink">{servings}</span>
            <button
              className="icon-btn h-7 w-7 bg-white shadow-sm"
              onClick={() => setServings((s) => s + 1)}
            >
              <Plus size={13} />
            </button>
          </div>
        </div>

        {/* Nutritional Breakdown */}
        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-5">
          {[
            { icon: Flame, label: "Calories", value: calories, unit: "kcal" },
            { icon: Zap, label: "Protein", value: protein, unit: "g" },
            { icon: Clock, label: "Carbs", value: carbs, unit: "g" },
            { icon: Users, label: "Fat", value: fat, unit: "g" },
            { icon: Activity, label: "Fibre", value: fibre, unit: "g" },
          ].map(({ icon: Icon, label, value, unit }) => (
            <div key={label} className="rounded-xl bg-leaf-75 px-3 py-2.5 text-center">
              <Icon size={14} className="mx-auto text-leaf-500" />
              <p className="mt-1 text-base leading-none font-extrabold text-ink">
                {value} <span className="text-[10px] font-bold text-mist">{unit}</span>
              </p>
              <p className="mt-0.5 text-[9.5px] font-bold tracking-wide text-mist uppercase">{label}</p>
            </div>
          ))}
        </div>

        {/* Pantry Availability Match Bar */}
        <div className="mt-5">
          <div className="mb-1.5 flex items-center justify-between text-xs font-bold">
            <span className="text-ink">Pantry Availability</span>
            <div className="flex items-center gap-2">
              <span className="rounded-full bg-leaf-100 px-2 py-0.5 text-[11px] font-extrabold text-leaf-800">
                {matchPct}% in stock
              </span>
              <span className="text-leaf-600">
                {availableCount}/{ingredients.length} ingredients
              </span>
            </div>
          </div>
          <ProgressBar value={availableCount} max={Math.max(1, ingredients.length)} height={7} />
        </div>

        {/* Ingredients List */}
        <p className="mt-5 mb-2 text-[11px] font-extrabold tracking-[0.12em] text-mist uppercase">
          Required Ingredients ({servings} {servings === 1 ? "serving" : "servings"})
        </p>
        <div className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
          {ingredients.map((ing) => (
            <div
              key={ing.name}
              className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 ${
                ing.isAvailable ? "bg-leaf-50/50" : "bg-amber-50/50"
              }`}
            >
              <div className="flex items-center gap-2 truncate">
                {ing.isAvailable ? (
                  <CheckCircle2 size={15} className="shrink-0 text-leaf-600" />
                ) : (
                  <CircleAlert size={15} className="shrink-0 text-amber-500" />
                )}
                <span className="text-[12.5px] font-semibold text-ink truncate">
                  {ing.name}{" "}
                  <span className="font-medium text-mist">
                    · {ing.scaledQty} {ing.unit}
                  </span>
                </span>
              </div>
              {!ing.isAvailable && (
                <Badge color="amber" className="ml-2 shrink-0 text-[10px]">
                  Need +{ing.missingQty} {ing.unit}
                </Badge>
              )}
            </div>
          ))}
        </div>

        {/* Cooking Method / Steps */}
        <p className="mt-5 mb-2 text-[11px] font-extrabold tracking-[0.12em] text-mist uppercase">
          Cooking Instructions
        </p>
        <ol className="space-y-2.5">
          {(recipe.instructions || recipe.steps || []).map((step, i) => (
            <li key={i} className="flex gap-3">
              <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-leaf-100 text-[11px] font-extrabold text-leaf-700">
                {i + 1}
              </span>
              <p className="pt-0.5 text-[13px] leading-relaxed font-medium text-ink/85">{step}</p>
            </li>
          ))}
        </ol>

        {/* Bottom Actions */}
        <div className="mt-6 flex flex-wrap gap-2.5 pt-2">
          <button
            className="btn btn-primary"
            onClick={() => setPrepareModalOpen(true)}
          >
            <ChefHat size={16} /> Mark as Prepared & Deduct
          </button>

          <button
            className="btn btn-outline"
            disabled={missingIngredients.length === 0 || addingGrocery}
            onClick={handleAddMissingToGrocery}
          >
            <ListPlus size={16} />
            {missingIngredients.length > 0
              ? `Add ${missingIngredients.length} missing to shopping list`
              : "All ingredients in pantry"}
          </button>

          <button className="btn btn-ghost" onClick={onClose}>
            Close
          </button>
        </div>
      </Modal>

      {/* Cooking & Pantry Deduction Confirmation Modal */}
      <Modal
        open={prepareModalOpen}
        onClose={() => setPrepareModalOpen(false)}
        title="Confirm Cooking & Pantry Deduction"
        subtitle={`Deduct ${servings} servings of ingredients for "${recipe.name}" from your kitchen pantry.`}
      >
        <div className="space-y-4">
          <div className="rounded-xl border border-leaf-200 bg-leaf-50 p-3 text-xs font-semibold text-leaf-800">
            Deducting these quantities will update your stocked pantry inventory in an atomic transaction and record your recipe preparation history.
          </div>

          <p className="text-[11px] font-extrabold tracking-wide text-mist uppercase">
            Ingredients to be deducted from pantry:
          </p>

          <div className="divide-y divide-line rounded-xl border border-line bg-white">
            {ingredients.map((ing) => (
              <div key={ing.name} className="flex items-center justify-between p-3 text-xs">
                <span className="font-bold text-ink">{ing.name}</span>
                <span className="font-bold text-leaf-700">
                  - {ing.scaledQty} {ing.unit}
                </span>
              </div>
            ))}
          </div>

          <div className="flex gap-2.5 pt-2">
            <button
              className="btn btn-primary flex-1"
              onClick={handleConfirmPrepare}
              disabled={preparing}
            >
              <Check size={16} /> {preparing ? "Updating Pantry…" : "Confirm Preparation"}
            </button>
            <button
              className="btn btn-outline"
              onClick={() => setPrepareModalOpen(false)}
              disabled={preparing}
            >
              Cancel
            </button>
          </div>
        </div>
      </Modal>
    </>
  );
}
