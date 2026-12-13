from datetime import date, timedelta
from app.models import (
    User,
    Recipe,
    RecipeIngredient,
    FavoriteRecipe,
    RecipeHistory,
    PantryItem,
    GroceryItem,
    LabResult,
    MealPlan,
)
from app.services.recipe_seed import seed_recipes_if_needed
from app.extensions import db


def test_seed_recipes(client):
    with client.application.app_context():
        seed_recipes_if_needed()
        count = Recipe.query.count()
        assert count >= 10


def test_pantry_recommendation_ready_to_cook(client, auth_headers):
    # Pre-seed pantry with ingredients for Vegetable Pulao:
    # rice 150g, peas 50g, carrot 60g, onion 50g, tomato 60g, ghee 10g, spices 5g
    today = date.today().isoformat()
    future = (date.today() + timedelta(days=30)).isoformat()

    items = [
        {"name": "Basmati rice", "category": "Grains", "quantity": 500, "unit": "g"},
        {"name": "Green peas", "category": "Vegetables", "quantity": 200, "unit": "g"},
        {"name": "Carrot", "category": "Vegetables", "quantity": 300, "unit": "g"},
        {"name": "Onion", "category": "Vegetables", "quantity": 200, "unit": "g"},
        {"name": "Tomato", "category": "Vegetables", "quantity": 250, "unit": "g"},
        {"name": "Ghee", "category": "Dairy", "quantity": 100, "unit": "g"},
        {"name": "Whole spices", "category": "Spices", "quantity": 50, "unit": "g"},
    ]
    for it in items:
        client.post(
            "/api/v1/pantry",
            headers=auth_headers,
            json={**it, "purchase_date": today, "expiry_date": future},
        )

    res = client.get("/api/v1/recipes/recommended/pantry", headers=auth_headers)
    assert res.status_code == 200
    data = res.get_json()
    assert "recipes" in data
    assert len(data["recipes"]) > 0

    # Top recipe should be Vegetable Pulao with 100% match
    top = data["recipes"][0]
    assert top["slug"] == "veg-pulao"
    assert top["match_percentage"] == 100.0
    assert top["classification"] == "Ready to Cook"
    assert top["missing_count"] == 0


def test_pantry_recommendation_excludes_expired_items(client, auth_headers):
    # Add expired spinach (expired 2 days ago)
    past = (date.today() - timedelta(days=2)).isoformat()
    client.post(
        "/api/v1/pantry",
        headers=auth_headers,
        json={"name": "Fresh Spinach", "category": "Vegetables", "quantity": 500, "unit": "g", "expiry_date": past},
    )

    res = client.get("/api/v1/recipes/recommended/pantry", headers=auth_headers)
    assert res.status_code == 200
    data = res.get_json()

    # Find Palak Paneer in recommendations
    palak = next((r for r in data["recipes"] if r["slug"] == "palak-paneer"), None)
    if palak:
        # Spinach must NOT be considered available because it is expired!
        spinach_ing = next(i for i in palak["pantry_match"]["ingredient_breakdown"] if "spinach" in i["name"].lower())
        assert spinach_ing["is_sufficient"] is False


def test_pantry_recommendation_strict_allergy_and_diet(client, auth_headers, app):
    # Set user to Vegan with Milk allergy
    with app.app_context():
        client.patch(
            "/api/v1/auth/me",
            headers=auth_headers,
            json={"diet_type": "vegan", "allergies": ["milk", "dairy"]},
        )

    res = client.get("/api/v1/recipes/recommended/pantry", headers=auth_headers)
    assert res.status_code == 200
    recipes = res.get_json()["recipes"]

    # Palak Paneer (contains paneer/milk) must be filtered out!
    assert not any(r["slug"] == "palak-paneer" for r in recipes)
    # Egg Bhurji must be filtered out!
    assert not any(r["slug"] == "egg-bhurji" for r in recipes)
    # All returned recipes must be vegan
    for r in recipes:
        assert r["diet"] == "vegan"


def test_lab_recommendations_no_lab_reports(client, auth_headers):
    res = client.get("/api/v1/recipes/recommended/lab", headers=auth_headers)
    assert res.status_code == 200
    data = res.get_json()
    assert data["has_lab_data"] is False
    assert "Enter your lab results" in data["message"]
    assert "disclaimer" in data


def test_lab_recommendations_with_low_haemoglobin(client, auth_headers, app):
    # 1. Give lab consent and add low haemoglobin test result (9.5 g/dL, reference is 12-16)
    with app.app_context():
        client.post("/api/v1/lab/consent", headers=auth_headers, json={"consented": True})
        client.post(
            "/api/v1/lab/results",
            headers=auth_headers,
            json={
                "parameter": "haemoglobin",
                "value": 9.5,
                "unit": "g/dL",
                "test_date": date.today().isoformat(),
            },
        )

    res = client.get("/api/v1/recipes/recommended/lab", headers=auth_headers)
    assert res.status_code == 200
    data = res.get_json()
    assert data["has_lab_data"] is True
    assert len(data["recipes"]) > 0

    # Top recommendations should include iron-rich meals (Palak Paneer, Rajma, Sprouted Moong)
    slugs = [r["slug"] for r in data["recipes"]]
    assert any(s in slugs for s in ["palak-paneer", "rajma-masala", "sprouted-moong-chaat"])

    top = data["recipes"][0]
    assert "lab_explanation" in top
    assert len(top["lab_explanation"]) > 5
    assert "pantry_match" in top  # Contextual pantry availability present


def test_general_recipe_discovery_and_filters(client, auth_headers):
    # 1. All recipes
    res = client.get("/api/v1/recipes")
    assert res.status_code == 200
    all_r = res.get_json()
    assert len(all_r) >= 10

    # 2. Meal type filter: breakfast
    res_b = client.get("/api/v1/recipes?meal_type=breakfast")
    assert res_b.status_code == 200
    for r in res_b.get_json():
        assert r["meal_type"] == "breakfast"

    # 3. Search query: "oats"
    res_s = client.get("/api/v1/recipes?search=oats")
    assert res_s.status_code == 200
    search_results = res_s.get_json()
    assert len(search_results) >= 1
    assert any("oats" in r["name"].lower() for r in search_results)

    # 4. Max prep time: 10 minutes
    res_t = client.get("/api/v1/recipes?max_time=25")
    assert res_t.status_code == 200
    for r in res_t.get_json():
        assert r["time"] <= 25


def test_recipe_favorites_toggle_and_list(client, auth_headers):
    # Get first recipe
    r_list = client.get("/api/v1/recipes").get_json()
    r_id = r_list[0]["id"]

    # Toggle favorite ON
    fav_res = client.post(f"/api/v1/recipes/{r_id}/favorite", headers=auth_headers)
    assert fav_res.status_code == 200
    assert fav_res.get_json()["is_favorite"] is True

    # List favorites
    list_fav = client.get("/api/v1/recipes/favorites", headers=auth_headers)
    assert list_fav.status_code == 200
    favs = list_fav.get_json()
    assert any(f["id"] == r_id for f in favs)

    # Toggle favorite OFF
    unfav_res = client.post(f"/api/v1/recipes/{r_id}/favorite", headers=auth_headers)
    assert unfav_res.status_code == 200
    assert unfav_res.get_json()["is_favorite"] is False


def test_cooking_and_pantry_deduction(client, auth_headers):
    # Pre-seed pantry with 500g rolled oats
    p_res = client.post(
        "/api/v1/pantry",
        headers=auth_headers,
        json={"name": "Rolled oats", "category": "Grains", "quantity": 500, "unit": "g"},
    )
    p_id = p_res.get_json()["id"]

    # Find vegetable oats upma
    upma = client.get("/api/v1/recipes?search=Upma").get_json()[0]
    upma_id = upma["id"]

    # Prepare recipe (2 servings)
    prep_res = client.post(
        f"/api/v1/recipes/{upma_id}/prepare",
        headers=auth_headers,
        json={"servings": 2},
    )
    assert prep_res.status_code == 200
    receipt = prep_res.get_json()
    assert "deductions" in receipt
    assert receipt["servings_prepared"] == 2

    # Check updated pantry item
    p_updated = client.get("/api/v1/pantry", headers=auth_headers).get_json()
    oats_item = next(p for p in p_updated if p["id"] == p_id)
    # Deducted 70g from 500g -> 430g remaining
    assert oats_item["quantity"] == 430.0

    # Check recipe history
    hist = client.get("/api/v1/recipes/history", headers=auth_headers).get_json()
    assert len(hist) >= 1
    assert hist[0]["recipe_id"] == upma_id


def test_add_missing_recipe_ingredients_to_grocery(client, auth_headers):
    # Find Palak Paneer recipe
    palak = client.get("/api/v1/recipes?search=Palak").get_json()[0]
    palak_id = palak["id"]

    # User currently has NO spinach or paneer in pantry
    add_res = client.post(
        f"/api/v1/recipes/{palak_id}/add-missing-to-grocery",
        headers=auth_headers,
        json={"servings": 2},
    )
    assert add_res.status_code == 200
    res_data = add_res.get_json()
    assert len(res_data["items"]) > 0

    # Verify grocery items were created
    grocery_list = client.get("/api/v1/grocery", headers=auth_headers).get_json()
    assert any("spinach" in g["name"].lower() for g in grocery_list)
    assert any("paneer" in g["name"].lower() for g in grocery_list)


def test_meal_planner_grocery_generation(client, auth_headers, app):
    # 1. Generate a daily meal plan
    with app.app_context():
        plan_res = client.post(
            "/api/v1/meal-planner/generate/daily",
            headers=auth_headers,
            json={"day": "Wednesday"},
        )
        assert plan_res.status_code == 200
        plan_data = plan_res.get_json()

        # Save meal plan
        save_res = client.post(
            "/api/v1/meal-planner/save",
            headers=auth_headers,
            json={
                "title": "Wednesday Plan",
                "plan_type": "daily",
                "plan_data": plan_data,
                "totals": plan_data.get("totals", {}),
            },
        )
        assert save_res.status_code == 201
        saved_plan = save_res.get_json()
        plan_id = saved_plan["id"]

    # 2. Generate grocery from this saved meal plan
    gen_res = client.post(
        "/api/v1/grocery/from-meal-plan",
        headers=auth_headers,
        json={"plan_id": plan_id},
    )
    assert gen_res.status_code == 200
    gen_data = gen_res.get_json()
    assert "items" in gen_data
    assert len(gen_data["items"]) > 0
