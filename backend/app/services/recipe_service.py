from datetime import datetime, timezone, date, timedelta
from typing import Dict, List, Any, Optional, Tuple
from ..extensions import db
from ..models import (
    User,
    UserProfile,
    Recipe,
    RecipeIngredient,
    FavoriteRecipe,
    RecipeHistory,
    PantryItem,
    GroceryItem,
    LabResult,
    MealPlan,
    Food,
)
from ..services.lab_rule_engine import get_rule_engine
from ..services.pantry_sync_service import merge_quantities


# Configurable thresholds
READY_TO_COOK_THRESHOLD = 100.0
ALMOST_READY_THRESHOLD = 60.0

MEDICAL_SAFETY_DISCLAIMER = (
    "Nutritional recommendations represent general educational dietary guidance based on nutritional "
    "profiles and published clinical guidelines. They do not constitute medical diagnosis, treatment, "
    "or prescription therapy. Please consult a qualified healthcare professional before making substantial "
    "changes to your diet or therapeutic regimen."
)


def normalize_quantity_to_base(qty: float, unit: str) -> Tuple[float, str]:
    """
    Normalizes quantity into a standard base unit for comparison:
    - Mass -> grams ('g')
    - Volume -> millilitres ('ml')
    - Count -> pieces ('pcs')
    """
    u = (unit or "g").strip().lower()

    # Mass
    if u in ("kg", "kilogram", "kilograms"):
        return qty * 1000.0, "g"
    if u in ("g", "gram", "grams"):
        return qty, "g"

    # Volume
    if u in ("l", "litre", "liter", "litres", "liters"):
        return qty * 1000.0, "ml"
    if u in ("ml", "millilitre", "milliliter", "millilitres"):
        return qty, "ml"
    if u in ("tbsp", "tablespoon"):
        return qty * 15.0, "ml"
    if u in ("tsp", "teaspoon"):
        return qty * 5.0, "ml"
    if u in ("cup", "cups"):
        return qty * 240.0, "ml"

    # Pieces / default
    return qty, "pcs"


def check_ingredient_availability(
    ingredient: RecipeIngredient,
    pantry_items: List[PantryItem],
    scale_factor: float = 1.0,
) -> Dict[str, Any]:
    """
    Checks availability of a specific recipe ingredient against user's active, non-expired pantry items.
    Returns detailed availability breakdown and missing quantity.
    """
    required_qty = float(ingredient.quantity) * scale_factor
    req_base_qty, req_base_unit = normalize_quantity_to_base(required_qty, ingredient.unit)

    keyword = ingredient.match_keyword.strip().lower()
    name_clean = ingredient.name.strip().lower()

    # Find matching unconsumed, non-expired pantry items
    total_avail_base = 0.0
    matched_pantry_items = []
    has_expiring_soon = False
    today = date.today()
    expiring_cutoff = today + timedelta(days=3)

    for item in pantry_items:
        # Exclude expired or consumed
        if item.is_consumed:
            continue
        if item.expiry_date and item.expiry_date < today:
            continue

        item_name = item.name.strip().lower()
        # Keyword matching or name substring matching
        if (
            keyword in item_name
            or item_name in keyword
            or name_clean in item_name
            or item_name in name_clean
        ):
            p_base_qty, p_base_unit = normalize_quantity_to_base(float(item.quantity), item.unit)

            # Check unit compatibility
            if p_base_unit == req_base_unit or (p_base_unit in ("g", "ml") and req_base_unit in ("g", "ml")):
                total_avail_base += p_base_qty
                matched_pantry_items.append(item)
                if item.expiry_date and item.expiry_date <= expiring_cutoff:
                    has_expiring_soon = True

    is_sufficient = total_avail_base >= (req_base_qty - 0.01)

    # Convert back to recipe ingredient unit for display
    if req_base_unit == "g" and ingredient.unit.lower() == "kg":
        avail_in_unit = round(total_avail_base / 1000.0, 2)
        missing_in_unit = max(0.0, round(required_qty - avail_in_unit, 2))
    elif req_base_unit == "ml" and ingredient.unit.lower() == "l":
        avail_in_unit = round(total_avail_base / 1000.0, 2)
        missing_in_unit = max(0.0, round(required_qty - avail_in_unit, 2))
    else:
        avail_in_unit = round(total_avail_base, 1)
        missing_in_unit = max(0.0, round(required_qty - avail_in_unit, 1))

    return {
        "ingredient_id": ingredient.id,
        "name": ingredient.name,
        "required_quantity": round(required_qty, 2),
        "available_quantity": avail_in_unit,
        "missing_quantity": missing_in_unit if not is_sufficient else 0.0,
        "unit": ingredient.unit,
        "display_qty": ingredient.display_qty or f"{round(required_qty, 1)} {ingredient.unit}",
        "is_sufficient": is_sufficient,
        "is_partial": (not is_sufficient) and (total_avail_base > 0),
        "is_expiring_soon": has_expiring_soon,
        "matched_pantry_ids": [p.id for p in matched_pantry_items],
    }


def evaluate_recipe_pantry_match(
    recipe: Recipe,
    pantry_items: List[PantryItem],
    scale_factor: float = 1.0,
) -> Dict[str, Any]:
    """
    Evaluates recipe against active non-expired pantry items.
    Calculates match percentage, availability classification, and missing items.
    """
    ingredients = recipe.ingredients
    total_count = len(ingredients)
    if total_count == 0:
        return {
            "match_percentage": 100.0,
            "classification": "Ready to Cook",
            "available_count": 0,
            "missing_count": 0,
            "available_ingredients": [],
            "missing_ingredients": [],
            "expiring_ingredient_count": 0,
        }

    avail_breakdown = [
        check_ingredient_availability(ing, pantry_items, scale_factor)
        for ing in ingredients
    ]

    fully_available = [b for b in avail_breakdown if b["is_sufficient"]]
    missing_items = [b for b in avail_breakdown if not b["is_sufficient"]]
    expiring_count = sum(1 for b in avail_breakdown if b["is_expiring_soon"])

    match_percentage = round((len(fully_available) / total_count) * 100.0, 1)

    if match_percentage >= READY_TO_COOK_THRESHOLD:
        classification = "Ready to Cook"
    elif match_percentage >= ALMOST_READY_THRESHOLD:
        classification = "Almost Ready"
    else:
        classification = "Missing Ingredients"

    return {
        "match_percentage": match_percentage,
        "classification": classification,
        "available_count": len(fully_available),
        "missing_count": len(missing_items),
        "available_ingredients": fully_available,
        "missing_ingredients": missing_items,
        "expiring_ingredient_count": expiring_count,
        "ingredient_breakdown": avail_breakdown,
    }


def is_diet_and_allergy_compatible(
    recipe: Recipe,
    user_diet: str,
    user_allergies: List[str],
) -> bool:
    """
    Enforces strict mandatory allergy and dietary restriction filtering.
    """
    user_diet = (user_diet or "veg").lower()
    recipe_diet = (recipe.diet or "veg").lower()

    # Diet hierarchy
    if user_diet == "vegan" and recipe_diet != "vegan":
        return False
    if user_diet == "veg" and recipe_diet not in ("veg", "vegan"):
        return False
    if user_diet == "eggetarian" and recipe_diet not in ("veg", "vegan", "eggetarian"):
        return False

    # Strict allergy check
    user_allergens_set = set(a.lower().strip() for a in user_allergies if a)
    if user_allergens_set:
        recipe_allergens_set = set(a.lower().strip() for a in (recipe.allergens or []))
        if user_allergens_set.intersection(recipe_allergens_set):
            return False

        # Also scan ingredient names for obvious allergen mention
        for ing in recipe.ingredients:
            ing_lower = ing.name.lower()
            for allergen in user_allergens_set:
                if allergen in ing_lower:
                    return False

    return True


def get_pantry_recommended_recipes(
    user: User,
    diet_filter: Optional[str] = None,
    limit: int = 20,
) -> List[Dict[str, Any]]:
    """
    Section A: Pantry-Based Recipe Recommendations
    Ranks recipes by:
    1. Ready to cook (100% match)
    2. Utilizing ingredients approaching expiry
    3. Match percentage desc
    4. Missing ingredients count asc
    """
    profile = user.profile if user else None
    user_diet = diet_filter or (profile.diet_type if profile else "veg")
    user_allergies = profile.allergies if (profile and profile.allergies) else []

    # Active, non-expired pantry items
    today = date.today()
    active_pantry = (
        PantryItem.query.filter_by(user_id=user.id, is_consumed=False)
        .filter((PantryItem.expiry_date >= today) | (PantryItem.expiry_date.is_(None)))
        .all()
    )

    all_recipes = Recipe.query.all()
    recommended = []

    for recipe in all_recipes:
        if not is_diet_and_allergy_compatible(recipe, user_diet, user_allergies):
            continue

        match_info = evaluate_recipe_pantry_match(recipe, active_pantry)

        # Base score = match percentage
        # Bonus priority if recipe utilizes ingredients expiring soon (+15 points per expiring ingredient)
        score = match_info["match_percentage"] + (match_info["expiring_ingredient_count"] * 15.0)

        # Check if user favorited
        is_fav = (
            FavoriteRecipe.query.filter_by(user_id=user.id, recipe_id=recipe.id).first()
            is not None
        )

        r_dict = recipe.to_dict()
        r_dict["is_favorite"] = is_fav
        r_dict["pantry_match"] = match_info
        r_dict["match_percentage"] = match_info["match_percentage"]
        r_dict["classification"] = match_info["classification"]
        r_dict["available_count"] = match_info["available_count"]
        r_dict["missing_count"] = match_info["missing_count"]
        r_dict["expiring_ingredient_count"] = match_info["expiring_ingredient_count"]
        r_dict["score"] = score

        recommended.append(r_dict)

    # Sort: highest score first, then fewest missing ingredients
    recommended.sort(key=lambda x: (x["score"], -x["missing_count"]), reverse=True)
    return recommended[:limit]


def get_lab_recommended_recipes(
    user: User,
    limit: int = 15,
) -> Dict[str, Any]:
    """
    Section B: Laboratory Report-Based Recipe Recommendations
    Integrates Phase 4 clinical insights and evaluates recipes against clinical nutrition rules.
    """
    profile = user.profile if user else None
    user_diet = (profile.diet_type if profile else "veg") or "veg"
    user_allergies = profile.allergies if (profile and profile.allergies) else []

    # Retrieve user's latest confirmed lab results
    lab_results = (
        LabResult.query.filter_by(user_id=user.id)
        .order_by(LabResult.test_date.desc())
        .all()
    )

    if not lab_results:
        return {
            "has_lab_data": False,
            "message": "Upload and confirm your laboratory report to receive personalized recipe recommendations based on your nutritional needs.",
            "disclaimer": MEDICAL_SAFETY_DISCLAIMER,
            "active_insights": [],
            "recipes": [],
        }

    rule_engine = get_rule_engine()
    latest_by_param: Dict[str, LabResult] = {}
    for r in lab_results:
        if r.parameter not in latest_by_param:
            latest_by_param[r.parameter] = r

    # Evaluate rules for each parameter
    suggested_tags = set()
    limit_tags = set()
    active_insights = []
    tag_to_insight_map = {}

    for param, res in latest_by_param.items():
        ev = rule_engine.evaluate_result(
            param_key=param,
            value=res.value,
            unit=res.unit,
            user_diet=user_diet,
            user_allergens=user_allergies,
        )

        classification = ev.get("classification", "within_reference")
        if classification in ("above_reference", "below_reference", "borderline"):
            for rec in ev.get("recommendations", []):
                rule_title = rec.get("title", f"{param.replace('_', ' ').title()} Support")
                rule_summary = rec.get("summary", "")
                rule_explanation = rec.get("explanation", "")

                for t in rec.get("suggested_tags", []):
                    t_lower = t.lower()
                    suggested_tags.add(t_lower)
                    tag_to_insight_map[t_lower] = {
                        "parameter": param,
                        "title": rule_title,
                        "summary": rule_summary,
                        "explanation": rule_explanation,
                    }

                for lt in rec.get("limit_tags", []):
                    limit_tags.add(lt.lower())

                active_insights.append({
                    "parameter": param,
                    "condition": classification,
                    "title": rule_title,
                    "summary": rule_summary,
                    "explanation": rule_explanation,
                })

    if not suggested_tags:
        # All lab values are normal / within reference
        return {
            "has_lab_data": True,
            "message": "All your latest laboratory parameters are within normal reference intervals! Keep up the balanced diet.",
            "disclaimer": MEDICAL_SAFETY_DISCLAIMER,
            "active_insights": [],
            "recipes": [],
        }

    # Retrieve pantry items for secondary availability context
    today = date.today()
    active_pantry = (
        PantryItem.query.filter_by(user_id=user.id, is_consumed=False)
        .filter((PantryItem.expiry_date >= today) | (PantryItem.expiry_date.is_(None)))
        .all()
    )

    all_recipes = Recipe.query.all()
    lab_recipes = []

    for recipe in all_recipes:
        if not is_diet_and_allergy_compatible(recipe, user_diet, user_allergies):
            continue

        recipe_tags = set(t.lower() for t in (recipe.tags or []))

        # Check conflicting limit tags
        if recipe_tags.intersection(limit_tags):
            continue

        # Calculate tag match overlap
        matched_tags = recipe_tags.intersection(suggested_tags)
        if not matched_tags:
            continue

        # Formulate clinical rationale from matched insights
        reasons = []
        matched_insights_list = []
        for mt in matched_tags:
            info = tag_to_insight_map.get(mt)
            if info and info["title"] not in [m["title"] for m in matched_insights_list]:
                matched_insights_list.append(info)
                reasons.append(info["summary"] or info["explanation"])

        explanation_text = " ".join(reasons[:2])
        if not explanation_text:
            explanation_text = "Nutrient-dense recipe supporting your active nutritional and metabolic goals."

        # Compute pantry availability as additional context (not primary ranking)
        pantry_match = evaluate_recipe_pantry_match(recipe, active_pantry)

        # Check favorite
        is_fav = (
            FavoriteRecipe.query.filter_by(user_id=user.id, recipe_id=recipe.id).first()
            is not None
        )

        # Scoring: Tag overlap count is primary; pantry match is a secondary tie-breaker
        lab_score = (len(matched_tags) * 100.0) + (pantry_match["match_percentage"] * 0.2)

        r_dict = recipe.to_dict()
        r_dict["is_favorite"] = is_fav
        r_dict["lab_score"] = lab_score
        r_dict["matched_tags"] = list(matched_tags)
        r_dict["lab_explanation"] = explanation_text
        r_dict["matched_insights"] = matched_insights_list
        r_dict["pantry_match"] = pantry_match
        r_dict["match_percentage"] = pantry_match["match_percentage"]
        r_dict["available_count"] = pantry_match["available_count"]
        r_dict["missing_count"] = pantry_match["missing_count"]

        lab_recipes.append(r_dict)

    lab_recipes.sort(key=lambda x: x["lab_score"], reverse=True)

    return {
        "has_lab_data": True,
        "disclaimer": MEDICAL_SAFETY_DISCLAIMER,
        "active_insights": active_insights,
        "recipes": lab_recipes[:limit],
    }


def get_all_recipes_discovered(
    user: Optional[User],
    search_query: Optional[str] = None,
    meal_type: Optional[str] = None,
    diet: Optional[str] = None,
    max_time: Optional[int] = None,
    max_calories: Optional[float] = None,
    only_favorites: bool = False,
) -> List[Dict[str, Any]]:
    """
    Section C: General Recipe Discovery
    Explore all recipes with search and multi-facet filtering.
    """
    query = Recipe.query

    if meal_type and meal_type.lower() != "all":
        query = query.filter(Recipe.meal_type == meal_type.lower())

    if diet and diet.lower() != "all":
        query = query.filter(Recipe.diet == diet.lower())

    if search_query:
        term = f"%{search_query.strip().lower()}%"
        query = query.filter(
            (db.func.lower(Recipe.name).like(term))
            | (db.func.lower(Recipe.description).like(term))
        )

    recipes = query.all()

    # User active pantry for context
    active_pantry = []
    favorite_ids = set()
    if user:
        today = date.today()
        active_pantry = (
            PantryItem.query.filter_by(user_id=user.id, is_consumed=False)
            .filter((PantryItem.expiry_date >= today) | (PantryItem.expiry_date.is_(None)))
            .all()
        )
        favs = FavoriteRecipe.query.filter_by(user_id=user.id).all()
        favorite_ids = set(f.recipe_id for f in favs)

    results = []
    for r in recipes:
        total_time = r.prep_time_minutes + r.cook_time_minutes
        if max_time and total_time > max_time:
            continue
        if max_calories and float(r.calories) > max_calories:
            continue
        if only_favorites and (r.id not in favorite_ids):
            continue

        pantry_match = evaluate_recipe_pantry_match(r, active_pantry)
        r_dict = r.to_dict()
        r_dict["is_favorite"] = r.id in favorite_ids
        r_dict["pantry_match"] = pantry_match
        r_dict["match_percentage"] = pantry_match["match_percentage"]
        r_dict["classification"] = pantry_match["classification"]
        r_dict["available_count"] = pantry_match["available_count"]
        r_dict["missing_count"] = pantry_match["missing_count"]

        results.append(r_dict)

    return results


def prepare_recipe_and_deduct_pantry(
    user_id: int,
    recipe_id: int,
    servings: Optional[int] = None,
    custom_adjustments: Optional[List[Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    """
    Section 8: Cooking and Pantry Deduction
    Deducts confirmed recipe ingredient quantities from user's pantry in an atomic transaction.
    Prevents negative inventory and records preparation in RecipeHistory.
    """
    recipe = db.session.get(Recipe, recipe_id)
    if not recipe:
        raise ValueError("Recipe not found.")

    target_servings = servings or recipe.servings
    scale_factor = float(target_servings) / float(recipe.servings)

    today = date.today()
    pantry_items = (
        PantryItem.query.filter_by(user_id=user_id, is_consumed=False)
        .filter((PantryItem.expiry_date >= today) | (PantryItem.expiry_date.is_(None)))
        .all()
    )

    deductions_log = []
    now = datetime.now(timezone.utc)

    # Use custom adjustments if provided, otherwise compute standard proportional deductions
    adjustment_map = {}
    if custom_adjustments:
        for adj in custom_adjustments:
            ing_id = adj.get("ingredient_id")
            if ing_id:
                adjustment_map[ing_id] = float(adj.get("deduct_quantity", 0.0))

    for ing in recipe.ingredients:
        if ing.id in adjustment_map:
            deduct_req = adjustment_map[ing.id]
        else:
            deduct_req = float(ing.quantity) * scale_factor

        if deduct_req <= 0:
            continue

        req_base_qty, req_base_unit = normalize_quantity_to_base(deduct_req, ing.unit)
        remaining_to_deduct = req_base_qty

        # Find matching pantry items and deduct
        keyword = ing.match_keyword.strip().lower()
        name_clean = ing.name.strip().lower()

        matching_items = []
        for p in pantry_items:
            p_name = p.name.strip().lower()
            if (keyword in p_name or p_name in keyword or name_clean in p_name or p_name in name_clean):
                matching_items.append(p)

        # Sort matching pantry items so oldest/expiring-first are deducted first
        matching_items.sort(key=lambda x: (x.expiry_date or date.max))

        for p in matching_items:
            if remaining_to_deduct <= 0:
                break
            p_base_qty, p_base_unit = normalize_quantity_to_base(float(p.quantity), p.unit)
            if p_base_unit != req_base_unit and not (p_base_unit in ("g", "ml") and req_base_unit in ("g", "ml")):
                continue

            deduct_amount = min(p_base_qty, remaining_to_deduct)
            remaining_to_deduct -= deduct_amount

            # Convert deduct_amount back to pantry item's unit
            if p.unit.lower() == "kg" and p_base_unit == "g":
                p_deduct_val = deduct_amount / 1000.0
            elif p.unit.lower() == "l" and p_base_unit == "ml":
                p_deduct_val = deduct_amount / 1000.0
            else:
                p_deduct_val = deduct_amount

            new_qty = max(0.0, float(p.quantity) - p_deduct_val)
            p.quantity = round(new_qty, 2)
            if p.quantity <= 0.001:
                p.quantity = 0.0
                p.is_consumed = True
            p.updated_at = now

            deductions_log.append({
                "pantry_item_id": p.id,
                "ingredient_name": ing.name,
                "pantry_item_name": p.name,
                "deducted_quantity": round(p_deduct_val, 2),
                "unit": p.unit,
                "remaining_quantity": float(p.quantity),
            })

    # Log recipe history
    history = RecipeHistory(
        user_id=user_id,
        recipe_id=recipe.id,
        servings_prepared=target_servings,
        ingredients_deducted=deductions_log,
        prepared_at=now,
    )
    db.session.add(history)
    db.session.commit()

    return {
        "message": f"Successfully prepared {recipe.name} ({target_servings} servings).",
        "recipe_id": recipe.id,
        "recipe_name": recipe.name,
        "servings_prepared": target_servings,
        "deductions": deductions_log,
        "history_id": history.id,
    }


def add_missing_recipe_ingredients_to_grocery(
    user_id: int,
    recipe_id: int,
    servings: Optional[int] = None,
) -> List[Dict[str, Any]]:
    """
    Checks missing quantities for a recipe and adds them to user's GroceryItem list idempotently.
    """
    recipe = db.session.get(Recipe, recipe_id)
    if not recipe:
        raise ValueError("Recipe not found.")

    target_servings = servings or recipe.servings
    scale_factor = float(target_servings) / float(recipe.servings)

    today = date.today()
    active_pantry = (
        PantryItem.query.filter_by(user_id=user_id, is_consumed=False)
        .filter((PantryItem.expiry_date >= today) | (PantryItem.expiry_date.is_(None)))
        .all()
    )

    match_info = evaluate_recipe_pantry_match(recipe, active_pantry, scale_factor)
    missing_ingredients = match_info["missing_ingredients"]

    added_items = []
    now = datetime.now(timezone.utc)

    for item in missing_ingredients:
        # Check if already unpurchased on grocery list
        clean_name = item["name"].strip()
        existing_grocery = (
            GroceryItem.query.filter_by(user_id=user_id, is_purchased=False)
            .filter(db.func.lower(GroceryItem.name) == clean_name.lower())
            .first()
        )

        req_qty = float(item["missing_quantity"]) if item["missing_quantity"] > 0 else float(item["required_quantity"])

        if existing_grocery:
            # Merge quantities
            merged_qty, merged_unit = merge_quantities(
                float(existing_grocery.quantity),
                existing_grocery.unit,
                req_qty,
                item["unit"],
            )
            existing_grocery.quantity = merged_qty
            existing_grocery.unit = merged_unit
            existing_grocery.notes = f"Updated from recipe: {recipe.name}"
            existing_grocery.updated_at = now
            added_items.append(existing_grocery.to_dict())
        else:
            new_grocery = GroceryItem(
                user_id=user_id,
                name=clean_name,
                category="Vegetables" if "veg" in clean_name.lower() else "Others",
                quantity=round(req_qty, 2),
                unit=item["unit"],
                notes=f"For recipe: {recipe.name}",
                is_purchased=False,
            )
            db.session.add(new_grocery)
            added_items.append(new_grocery.to_dict())

    db.session.commit()
    return added_items


def generate_grocery_from_meal_plan(
    user_id: int,
    plan_id: Optional[int] = None,
) -> Dict[str, Any]:
    """
    Section 11: Phase 5 Meal Planner Integration
    Generates smart grocery list from a saved daily or weekly meal plan,
    subtracting available non-expired pantry stock.
    """
    if plan_id:
        meal_plan = MealPlan.query.filter_by(id=plan_id, user_id=user_id).first()
    else:
        meal_plan = MealPlan.query.filter_by(user_id=user_id, is_active=True).first()
        if not meal_plan:
            meal_plan = (
                MealPlan.query.filter_by(user_id=user_id)
                .order_by(MealPlan.created_at.desc())
                .first()
            )

    if not meal_plan:
        raise ValueError("No saved or active meal plan found to generate grocery list from.")

    # Collect all meal items across the plan
    raw_meals = []
    p_data = meal_plan.plan_data or {}
    if meal_plan.plan_type == "weekly" or "days" in p_data:
        for day_entry in p_data.get("days", []):
            day_meals = day_entry.get("meals", {})
            for m_key, m_val in day_meals.items():
                for item in m_val.get("items", []):
                    raw_meals.append(item)
    elif "meals" in p_data:
        for m_key, m_val in p_data.get("meals", {}).items():
            for item in m_val.get("items", []):
                raw_meals.append(item)
    elif isinstance(p_data, list):
        for item in p_data:
            raw_meals.append(item)

    if not raw_meals:
        raise ValueError("Meal plan contains no items.")

    # Retrieve active non-expired pantry items
    today = date.today()
    active_pantry = (
        PantryItem.query.filter_by(user_id=user_id, is_consumed=False)
        .filter((PantryItem.expiry_date >= today) | (PantryItem.expiry_date.is_(None)))
        .all()
    )

    # Map planned foods to ingredient requirements
    # Aggregate requirements by normalized ingredient name
    req_totals = {}
    for m in raw_meals:
        food_name = m.get("food_name", "").strip()
        portion_grams = float(m.get("portion_grams", 100))

        # Check if food maps to a Recipe
        matched_recipe = (
            Recipe.query.filter(Recipe.name.ilike(f"%{food_name}%")).first()
        )
        if matched_recipe and matched_recipe.ingredients:
            scale = portion_grams / 200.0  # approximate recipe scale
            for ing in matched_recipe.ingredients:
                key = ing.name.strip().lower()
                ing_qty = float(ing.quantity) * scale
                if key not in req_totals:
                    req_totals[key] = {
                        "name": ing.name,
                        "quantity": ing_qty,
                        "unit": ing.unit,
                        "keyword": ing.match_keyword,
                    }
                else:
                    new_q, new_u = merge_quantities(
                        req_totals[key]["quantity"],
                        req_totals[key]["unit"],
                        ing_qty,
                        ing.unit,
                    )
                    req_totals[key]["quantity"] = new_q
                    req_totals[key]["unit"] = new_u
        else:
            # Single item food
            key = food_name.lower()
            if key not in req_totals:
                req_totals[key] = {
                    "name": food_name,
                    "quantity": portion_grams,
                    "unit": "g",
                    "keyword": food_name,
                }
            else:
                req_totals[key]["quantity"] += portion_grams

    # Subtract available pantry stock
    generated_grocery = []
    now = datetime.now(timezone.utc)

    for key, req in req_totals.items():
        needed_qty = req["quantity"]
        needed_unit = req["unit"]

        # Check pantry availability
        pantry_match = 0.0
        for p in active_pantry:
            p_name = p.name.strip().lower()
            if key in p_name or p_name in key or req["keyword"] in p_name:
                p_base, p_unit = normalize_quantity_to_base(float(p.quantity), p.unit)
                n_base, n_unit = normalize_quantity_to_base(needed_qty, needed_unit)
                if p_unit == n_unit:
                    pantry_match += p_base

        net_needed = needed_qty
        n_base, n_unit = normalize_quantity_to_base(needed_qty, needed_unit)
        if pantry_match >= n_base:
            # Fully in stock!
            continue
        elif pantry_match > 0:
            rem_base = n_base - pantry_match
            if needed_unit == "kg":
                net_needed = round(rem_base / 1000.0, 2)
            elif needed_unit == "L":
                net_needed = round(rem_base / 1000.0, 2)
            else:
                net_needed = round(rem_base, 1)

        # Upsert into grocery items
        existing_g = (
            GroceryItem.query.filter_by(user_id=user_id, is_purchased=False)
            .filter(db.func.lower(GroceryItem.name) == req["name"].strip().lower())
            .first()
        )
        plan_title = getattr(meal_plan, "title", None) or meal_plan.plan_type
        if existing_g:
            m_qty, m_unit = merge_quantities(
                float(existing_g.quantity),
                existing_g.unit,
                net_needed,
                needed_unit,
            )
            existing_g.quantity = m_qty
            existing_g.unit = m_unit
            existing_g.notes = f"Generated from meal plan: {plan_title}"
            existing_g.updated_at = now
            generated_grocery.append(existing_g.to_dict())
        else:
            g_item = GroceryItem(
                user_id=user_id,
                name=req["name"],
                category="Vegetables",
                quantity=round(net_needed, 2),
                unit=needed_unit,
                notes=f"Generated from meal plan: {plan_title}",
                is_purchased=False,
            )
            db.session.add(g_item)
            generated_grocery.append(g_item.to_dict())

    db.session.commit()
    plan_title = getattr(meal_plan, "title", None) or meal_plan.plan_type
    return {
        "message": f"Generated {len(generated_grocery)} grocery items from meal plan '{plan_title}'.",
        "plan_id": meal_plan.id,
        "items": generated_grocery,
    }
