import os
import uuid
from datetime import datetime
from pymongo import MongoClient
from errors import ApiError
from decimal import Decimal

MONGO_URI = os.getenv("MONGO_URI", "mongodb://admin:admin@mongodb:27017/travel_db?authSource=admin")
client = MongoClient(MONGO_URI)
db = client.get_database("travel_db")
plans_coll = db["plans"]

def init_indexes():
    plans_coll.create_index([("updated_at", -1)])

    plans_coll.create_index([("locations._id", 1)])

    plans_coll.create_index([("is_public", 1), ("updated_at", -1)])

init_indexes()


def list_plans(limit: int, offset: int, is_public: bool | None = None):
    query = {}
    if is_public is not None:
        query["is_public"] = is_public

    total = plans_coll.count_documents(query)
    cursor = plans_coll.find(query).sort("updated_at", -1).skip(offset).limit(limit)

    rows = list(cursor)
    for r in rows:
        r["id"] = str(r.pop("_id"))
    return rows, total


def get_plan(plan_id: str, with_locations: bool = True):
    projection = None if with_locations else {"locations": 0}
    doc = plans_coll.find_one({"_id": plan_id}, projection)
    if not doc:
        return None
    doc["id"] = str(doc.pop("_id"))
    return doc


def create_plan(data: dict) -> dict:
    plan_id = str(uuid.uuid4())
    now = datetime.utcnow()

    doc = {
        "_id": plan_id,
        "title": data["title"],
        "description": data.get("description"),
        "start_date": data.get("start_date"),
        "end_date": data.get("end_date"),
        "budget": data.get("budget"),
        "currency": data.get("currency", "USD"),
        "is_public": data.get("is_public", False),
        "version": 1,
        "locations": [],
        "created_at": now,
        "updated_at": now
    }

    plans_coll.insert_one(doc)
    doc["id"] = str(doc.pop("_id"))
    return doc


def update_plan(plan_id: str, data: dict, expected_version: int) -> dict:
    update_fields = {}
    for k, v in data.items():
        if v is not None and k != "version":
            if hasattr(v, 'isoformat'):
                update_fields[k] = v.isoformat()
            elif isinstance(v, Decimal):
                update_fields[k] = float(v)
            else:
                update_fields[k] = v

    update_fields["updated_at"] = datetime.utcnow()

    result = plans_coll.update_one(
        {"_id": plan_id, "version": expected_version},
        {"$set": update_fields, "$inc": {"version": 1}}
    )

    if result.matched_count == 0:
        existing = plans_coll.find_one({"_id": plan_id}, {"version": 1})
        if not existing:
            raise ApiError("Travel plan not found", 404)
        raise ApiError("Version conflict", 409, details={"expected": expected_version, "actual": existing["version"]})

    return get_plan(plan_id)


def delete_plan(plan_id: str) -> None:
    result = plans_coll.delete_one({"_id": plan_id})
    if result.deleted_count == 0:
        raise ApiError("Travel plan not found", 404)



def add_location(plan_id: str, data: dict, expected_version: int) -> dict:
    plan = plans_coll.find_one({"_id": plan_id}, {"version": 1, "locations": 1})
    if not plan:
        raise ApiError("Travel plan not found", 404)

    if plan["version"] != expected_version:
        raise ApiError("Version conflict", 409, details={"expected": expected_version, "actual": plan["version"]})

    locations = plan.get("locations", [])
    next_order = max([loc.get("visit_order", 0) for loc in locations], default=0) + 1

    loc_id = str(uuid.uuid4())

    clean_data = {}
    for k, v in data.items():
        if v is not None:
            if hasattr(v, 'isoformat'):
                clean_data[k] = v.isoformat()
            elif isinstance(v, Decimal):
                clean_data[k] = float(v)
            else:
                clean_data[k] = v

    new_location = {
        "_id": loc_id,
        **clean_data,
        "visit_order": next_order,
        "created_at": datetime.utcnow()
    }

    plans_coll.update_one(
        {"_id": plan_id, "version": expected_version},
        {"$push": {"locations": new_location}, "$inc": {"version": 1}, "$set": {"updated_at": datetime.utcnow()}}
    )

    new_location["id"] = str(new_location.pop("_id"))
    new_location["plan_version"] = expected_version + 1
    return new_location


def update_location(location_id: str, data: dict, expected_version: int) -> dict:
    plan = plans_coll.find_one({"locations._id": location_id}, {"_id": 1, "version": 1})
    if not plan:
        raise ApiError("Location not found", 404)

    if plan["version"] != expected_version:
        raise ApiError("Version conflict", 409, details={"expected": expected_version, "actual": plan["version"]})

    update_fields = {}
    for k, v in data.items():
        if v is not None:
            if hasattr(v, 'isoformat'):
                update_fields[f"locations.$.{k}"] = v.isoformat()
            elif isinstance(v, Decimal):
                update_fields[f"locations.$.{k}"] = float(v)
            else:
                update_fields[f"locations.$.{k}"] = v

    plans_coll.update_one(
        {"_id": plan["_id"], "version": expected_version, "locations._id": location_id},
        {"$set": update_fields, "$inc": {"version": 1}}
    )

    updated_plan = plans_coll.find_one({"_id": plan["_id"]})
    for loc in updated_plan["locations"]:
        if loc["_id"] == location_id:
            loc["id"] = str(loc.pop("_id"))
            loc["plan_version"] = updated_plan["version"]
            return loc


def delete_location(location_id: str, expected_version: int) -> None:
    plan = plans_coll.find_one({"locations._id": location_id}, {"_id": 1, "version": 1})
    if not plan:
        raise ApiError("Location not found", 404)

    if plan["version"] != expected_version:
        raise ApiError("Version conflict", 409, details={"expected": expected_version, "actual": plan["version"]})

    plans_coll.update_one(
        {"_id": plan["_id"], "version": expected_version},
        {"$pull": {"locations": {"_id": location_id}}, "$inc": {"version": 1}}
    )


def plan_exists(plan_id: str) -> bool:
    return plans_coll.count_documents({"_id": plan_id}, limit=1) > 0


def location_exists(location_id: str) -> bool:
    return plans_coll.count_documents({"locations._id": location_id}, limit=1) > 0