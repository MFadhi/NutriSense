from flask import Blueprint, request, jsonify
from flask_jwt_extended import jwt_required, get_jwt_identity, verify_jwt_in_request

from ..extensions import db
from ..models import User, Recipe, RecipeIngredient, FavoriteRecipe, RecipeHistory, PantryItem
from ..services.recipe_seed import seed_recipes_if_needed
from ..services.recipe_service import (
    get_pantry_recommended_recipes,
    get_lab_recommended_recipes,
    get_all_recipes_discovered,
    prepare_recipe_and_deduct_pantry,
    add_missing_recipe_ingredients_to_grocery,
    generate_grocery_from_meal_plan,
    evaluate_recipe_pantry_match,
)

recipes_bp = Blueprint("recipes", __name__)


@recipes_bp.before_request
def ensure_recipes_seeded():
    """Seeds curated recipes on first recipe/grocery-generation request if table is empty."""
    try:
        seed_recipes_if_needed()
    except Exception:
        pass


# ---------------------------------------------------------------------------
# Section A: Based on Your Pantry
# ---------------------------------------------------------------------------
@recipes_bp.route("/recipes/recommended/pantry", methods=["GET"])
@jwt_required()
def recommended_by_pantry():
    user_id = int(get_jwt_identity())
    user = db.session.get(User, user_id)
    if not user:
        return jsonify({"error": {"code": "not_found", "message": "User not found."}}), 404

    diet_filter = request.args.get("diet")
    limit = int(request.args.get("limit", 20))

    recipes = get_pantry_recommended_recipes(user, diet_filter=diet_filter, limit=limit)
    return jsonify({
        "section": "pantry",
        "title": "Based on Your Pantry",
        "description": "Recommended using non-expired ingredients currently available in your kitchen.",
        "recipes": recipes,
        "total": len(recipes),
    }), 200


# ---------------------------------------------------------------------------
# Section B: Based on Your Lab Reports
# ---------------------------------------------------------------------------
@recipes_bp.route("/recipes/recommended/lab", methods=["GET"])
@jwt_required()
def recommended_by_lab():
    user_id = int(get_jwt_identity())
    user = db.session.get(User, user_id)
    if not user:
        return jsonify({"error": {"code": "not_found", "message": "User not found."}}), 404

    limit = int(request.args.get("limit", 15))
    result = get_lab_recommended_recipes(user, limit=limit)
    return jsonify(result), 200


# ---------------------------------------------------------------------------
# Section C: Explore All Recipes & Search
# ---------------------------------------------------------------------------
@recipes_bp.route("/recipes", methods=["GET"])
def list_recipes():
    user = None
    try:
        verify_jwt_in_request(optional=True)
        jwt_id = get_jwt_identity()
        if jwt_id:
            user = db.session.get(User, int(jwt_id))
    except Exception:
        pass

    q = request.args.get("search") or request.args.get("q")
    meal_type = request.args.get("meal_type")
    diet = request.args.get("diet")
    max_time = request.args.get("max_time", type=int)
    max_calories = request.args.get("max_calories", type=float)
    only_favs = request.args.get("only_favorites", "false").lower() == "true"

    recipes = get_all_recipes_discovered(
        user=user,
        search_query=q,
        meal_type=meal_type,
        diet=diet,
        max_time=max_time,
        max_calories=max_calories,
        only_favorites=only_favs,
    )
    return jsonify(recipes), 200


@recipes_bp.route("/recipes/<int:recipe_id>", methods=["GET"])
def get_recipe(recipe_id: int):
    recipe = db.session.get(Recipe, recipe_id)
    if not recipe:
        return jsonify({"error": {"code": "not_found", "message": "Recipe not found."}}), 404

    user = None
    is_favorite = False
    pantry_match = None
    try:
        verify_jwt_in_request(optional=True)
        jwt_id = get_jwt_identity()
        if jwt_id:
            user = db.session.get(User, int(jwt_id))
            if user:
                is_favorite = (
                    FavoriteRecipe.query.filter_by(user_id=user.id, recipe_id=recipe.id).first()
                    is not None
                )
                today = request.args.get("date") or str(Recipe.created_at)  # or date.today()
                pantry_items = (
                    PantryItem.query.filter_by(user_id=user.id, is_consumed=False).all()
                )
                pantry_match = evaluate_recipe_pantry_match(recipe, pantry_items)
    except Exception:
        pass

    data = recipe.to_dict()
    data["is_favorite"] = is_favorite
    data["pantry_match"] = pantry_match
    return jsonify(data), 200


@recipes_bp.route("/recipes/<int:recipe_id>/availability", methods=["GET"])
@jwt_required()
def recipe_availability(recipe_id: int):
    user_id = int(get_jwt_identity())
    recipe = db.session.get(Recipe, recipe_id)
    if not recipe:
        return jsonify({"error": {"code": "not_found", "message": "Recipe not found."}}), 404

    servings = request.args.get("servings", type=int) or recipe.servings
    scale_factor = float(servings) / float(recipe.servings)

    pantry_items = PantryItem.query.filter_by(user_id=user_id, is_consumed=False).all()
    match_info = evaluate_recipe_pantry_match(recipe, pantry_items, scale_factor=scale_factor)

    return jsonify({
        "recipe_id": recipe.id,
        "recipe_name": recipe.name,
        "servings": servings,
        **match_info,
    }), 200


# ---------------------------------------------------------------------------
# Section 8: Cooking and Pantry Deduction
# ---------------------------------------------------------------------------
@recipes_bp.route("/recipes/<int:recipe_id>/prepare", methods=["POST"])
@jwt_required()
def prepare_recipe(recipe_id: int):
    user_id = int(get_jwt_identity())
    body = request.get_json(silent=True) or {}

    servings = body.get("servings")
    adjustments = body.get("adjustments")  # list of {ingredient_id, deduct_quantity}

    try:
        receipt = prepare_recipe_and_deduct_pantry(
            user_id=user_id,
            recipe_id=recipe_id,
            servings=servings,
            custom_adjustments=adjustments,
        )
        return jsonify(receipt), 200
    except ValueError as ve:
        return jsonify({"error": {"code": "invalid_operation", "message": str(ve)}}), 400
    except Exception as exc:
        db.session.rollback()
        return jsonify({"error": {"code": "deduction_failed", "message": str(exc)}}), 500


# ---------------------------------------------------------------------------
# Section 9: Add Missing Ingredients to Grocery
# ---------------------------------------------------------------------------
@recipes_bp.route("/recipes/<int:recipe_id>/add-missing-to-grocery", methods=["POST"])
@jwt_required()
def add_missing_to_grocery(recipe_id: int):
    user_id = int(get_jwt_identity())
    body = request.get_json(silent=True) or {}
    servings = body.get("servings")

    try:
        items = add_missing_recipe_ingredients_to_grocery(
            user_id=user_id,
            recipe_id=recipe_id,
            servings=servings,
        )
        return jsonify({
            "message": f"Added {len(items)} missing ingredient(s) to your shopping list.",
            "items": items,
        }), 200
    except ValueError as ve:
        return jsonify({"error": {"code": "not_found", "message": str(ve)}}), 404


# ---------------------------------------------------------------------------
# Favorite & History
# ---------------------------------------------------------------------------
@recipes_bp.route("/recipes/<int:recipe_id>/favorite", methods=["POST"])
@jwt_required()
def toggle_favorite(recipe_id: int):
    user_id = int(get_jwt_identity())
    recipe = db.session.get(Recipe, recipe_id)
    if not recipe:
        return jsonify({"error": {"code": "not_found", "message": "Recipe not found."}}), 404

    fav = FavoriteRecipe.query.filter_by(user_id=user_id, recipe_id=recipe.id).first()
    if fav:
        db.session.delete(fav)
        db.session.commit()
        return jsonify({"is_favorite": False, "message": "Removed from favorites."}), 200
    else:
        new_fav = FavoriteRecipe(user_id=user_id, recipe_id=recipe.id)
        db.session.add(new_fav)
        db.session.commit()
        return jsonify({"is_favorite": True, "message": "Saved to favorites."}), 200


@recipes_bp.route("/recipes/favorites", methods=["GET"])
@jwt_required()
def list_favorites():
    user_id = int(get_jwt_identity())
    user = db.session.get(User, user_id)
    recipes = get_all_recipes_discovered(user=user, only_favorites=True)
    return jsonify(recipes), 200


@recipes_bp.route("/recipes/history", methods=["GET"])
@jwt_required()
def list_recipe_history():
    user_id = int(get_jwt_identity())
    history_entries = (
        RecipeHistory.query.filter_by(user_id=user_id)
        .order_by(RecipeHistory.prepared_at.desc())
        .limit(50)
        .all()
    )
    return jsonify([h.to_dict() for h in history_entries]), 200


# ---------------------------------------------------------------------------
# Section 11: Grocery from Meal Plan
# ---------------------------------------------------------------------------
@recipes_bp.route("/grocery/from-meal-plan", methods=["POST"])
@jwt_required()
def grocery_from_meal_plan():
    user_id = int(get_jwt_identity())
    body = request.get_json(silent=True) or {}
    plan_id = body.get("plan_id")

    try:
        res = generate_grocery_from_meal_plan(user_id=user_id, plan_id=plan_id)
        return jsonify(res), 200
    except ValueError as ve:
        return jsonify({"error": {"code": "bad_request", "message": str(ve)}}), 400
    except Exception as exc:
        db.session.rollback()
        return jsonify({"error": {"code": "generation_failed", "message": str(exc)}}), 500
