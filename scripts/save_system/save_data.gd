class_name SaveData
extends RefCounted

const VERSION := 1

static func default_state() -> Dictionary:
	return {
		"version": VERSION,
		"player": {"position": [0, 8, 0], "rotation_y": 0.0, "health": 100.0, "stamina": 100.0},
		"time_of_day": 8.5,
		"day_count": 1,
		"weather": "CLEAR",
		"inventory": [],
		"missions": {},
		"side_missions": {},
		"collectibles": [],
		"unlocked_fast_travel": [],
		"playtime_seconds": 0.0,
	}

static func validate_and_fix(state: Dictionary) -> Dictionary:
	var fixed := default_state()
	if not state is Dictionary:
		return fixed
	if state.get("version", 0) != VERSION:
		return fixed
	for key: String in ["time_of_day", "day_count", "weather", "playtime_seconds"]:
		if state.has(key):
			fixed[key] = state[key]
	for key: String in ["missions", "side_missions"]:
		if state.has(key) and state[key] is Dictionary:
			fixed[key] = state[key]
	if state.get("player") is Dictionary:
		var p: Dictionary = state["player"]
		var pos: Variant = p.get("position", null)
		if pos is Array and pos.size() == 3:
			var v := Vector3(float(pos[0]), float(pos[1]), float(pos[2]))
			if is_finite(v.x) and is_finite(v.y) and is_finite(v.z):
				fixed["player"]["position"] = pos
		fixed["player"]["rotation_y"] = clampf(float(p.get("rotation_y", 0.0)), -PI * 4.0, PI * 4.0)
		fixed["player"]["health"] = clampf(float(p.get("health", 100.0)), 0.0, 100.0)
		fixed["player"]["stamina"] = clampf(float(p.get("stamina", 100.0)), 0.0, 100.0)
	if state.get("inventory") is Array:
		var inv: Array = []
		for item in state["inventory"]:
			if item is Dictionary and item.has("id") and item.has("count"):
				inv.append({"id": str(item["id"]), "count": maxi(1, int(item["count"]))})
		fixed["inventory"] = inv
	if state.get("collectibles") is Array:
		fixed["collectibles"] = state["collectibles"]
	return fixed

static func serialize(state: Dictionary) -> String:
	return JSON.stringify(state, "\t")

static func deserialize(text: String) -> Dictionary:
	var parsed: Variant = JSON.parse_string(text)
	if parsed is Dictionary:
		return validate_and_fix(parsed)
	return {}
