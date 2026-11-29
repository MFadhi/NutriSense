from datetime import datetime, timezone
from ..extensions import db


class Recipe(db.Model):
    __tablename__ = "recipes"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    slug = db.Column(db.String(100), unique=True, nullable=False, index=True)
    name = db.Column(db.String(200), nullable=False, index=True)
    description = db.Column(db.Text, nullable=True)
    image_url = db.Column(db.String(500), nullable=True)
    servings = db.Column(db.Integer, default=2, nullable=False)
    prep_time_minutes = db.Column(db.Integer, default=15, nullable=False)
    cook_time_minutes = db.Column(db.Integer, default=15, nullable=False)
    difficulty = db.Column(db.String(20), default="Easy", nullable=False)
    meal_type = db.Column(db.String(50), default="lunch", nullable=False)  # breakfast, lunch, dinner, snack
    diet = db.Column(db.String(20), default="veg", nullable=False)  # veg, vegan, nonveg, eggetarian
    calories = db.Column(db.Numeric(8, 2), nullable=False)
    protein_g = db.Column(db.Numeric(8, 2), nullable=False)
    carbs_g = db.Column(db.Numeric(8, 2), nullable=False)
    fat_g = db.Column(db.Numeric(8, 2), nullable=False)
    fibre_g = db.Column(db.Numeric(8, 2), default=0.0, nullable=False)
    tags = db.Column(db.JSON, default=list, nullable=False)
    allergens = db.Column(db.JSON, default=list, nullable=False)
    instructions = db.Column(db.JSON, default=list, nullable=False)
    created_at = db.Column(
        db.DateTime, default=lambda: datetime.now(timezone.utc), nullable=False
    )
    updated_at = db.Column(
        db.DateTime,
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
        nullable=False,
    )

    ingredients = db.relationship(
        "RecipeIngredient",
        backref="recipe",
        cascade="all, delete-orphan",
        lazy="joined",
    )

    def to_dict(self, include_ingredients: bool = True):
        data = {
            "id": self.id,
            "slug": self.slug,
            "name": self.name,
            "description": self.description,
            "image_url": self.image_url,
            "image": self.image_url,  # frontend compatibility
            "servings": self.servings,
            "prep_time_minutes": self.prep_time_minutes,
            "cook_time_minutes": self.cook_time_minutes,
            "time": self.prep_time_minutes + self.cook_time_minutes,  # total minutes
            "difficulty": self.difficulty,
            "meal_type": self.meal_type,
            "diet": self.diet,
            "calories": float(self.calories),
            "protein": float(self.protein_g),
            "carbs": float(self.carbs_g),
            "fat": float(self.fat_g),
            "fibre": float(self.fibre_g),
            "protein_g": float(self.protein_g),
            "carbs_g": float(self.carbs_g),
            "fat_g": float(self.fat_g),
            "fibre_g": float(self.fibre_g),
            "tags": self.tags or [],
            "allergens": self.allergens or [],
            "steps": self.instructions or [],
            "instructions": self.instructions or [],
        }
        if include_ingredients:
            data["ingredients"] = [ing.to_dict() for ing in self.ingredients]
        return data


class RecipeIngredient(db.Model):
    __tablename__ = "recipe_ingredients"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    recipe_id = db.Column(
        db.Integer,
        db.ForeignKey("recipes.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    food_id = db.Column(
        db.Integer,
        db.ForeignKey("foods.id", ondelete="SET NULL"),
        nullable=True,
    )
    name = db.Column(db.String(200), nullable=False)
    quantity = db.Column(db.Numeric(8, 2), default=1.0, nullable=False)
    unit = db.Column(db.String(20), default="g", nullable=False)
    match_keyword = db.Column(db.String(100), nullable=False, index=True)
    display_qty = db.Column(db.String(50), nullable=True)
    is_optional = db.Column(db.Boolean, default=False, nullable=False)

    def to_dict(self):
        return {
            "id": self.id,
            "recipe_id": self.recipe_id,
            "food_id": self.food_id,
            "name": self.name,
            "quantity": float(self.quantity),
            "unit": self.unit,
            "qty": self.display_qty or f"{float(self.quantity)} {self.unit}".strip(),
            "display_qty": self.display_qty or f"{float(self.quantity)} {self.unit}".strip(),
            "match": self.match_keyword,
            "match_keyword": self.match_keyword,
            "is_optional": self.is_optional,
        }


class FavoriteRecipe(db.Model):
    __tablename__ = "favorite_recipes"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    user_id = db.Column(
        db.Integer,
        db.ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    recipe_id = db.Column(
        db.Integer,
        db.ForeignKey("recipes.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    created_at = db.Column(
        db.DateTime, default=lambda: datetime.now(timezone.utc), nullable=False
    )

    __table_args__ = (
        db.UniqueConstraint("user_id", "recipe_id", name="uq_user_recipe_favorite"),
    )

    user = db.relationship("User", backref=db.backref("favorite_recipes", cascade="all, delete-orphan"))
    recipe = db.relationship("Recipe")


class RecipeHistory(db.Model):
    __tablename__ = "recipe_history"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    user_id = db.Column(
        db.Integer,
        db.ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    recipe_id = db.Column(
        db.Integer,
        db.ForeignKey("recipes.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    servings_prepared = db.Column(db.Integer, default=1, nullable=False)
    ingredients_deducted = db.Column(db.JSON, default=list, nullable=False)
    notes = db.Column(db.String(500), nullable=True)
    prepared_at = db.Column(
        db.DateTime, default=lambda: datetime.now(timezone.utc), nullable=False
    )

    user = db.relationship("User", backref=db.backref("recipe_history", cascade="all, delete-orphan"))
    recipe = db.relationship("Recipe")

    def to_dict(self):
        return {
            "id": self.id,
            "user_id": self.user_id,
            "recipe_id": self.recipe_id,
            "recipe_name": self.recipe.name if self.recipe else None,
            "servings_prepared": self.servings_prepared,
            "ingredients_deducted": self.ingredients_deducted,
            "notes": self.notes,
            "prepared_at": self.prepared_at.isoformat() if self.prepared_at else None,
        }
