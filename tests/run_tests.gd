extends SceneTree

var failures: Array = []
var count: int = 0

func check(name: String, cond: bool, detail: String = "") -> void:
	count += 1
	if not cond:
		failures.append(name + (" — " + detail if detail != "" else ""))
	print("%s %s%s" % ["PASS" if cond else "FAIL", name, (" | " + detail if detail != "" else "")])

func _init() -> void:
	print("=== PROJECT HORIZON — logic tests ===")
	_test_terrain()
	_test_waypoint_and_layout_data()
	_test_missions()
	_test_inventory()
	_test_save_data()
	_test_time_math()
	print("==== logic: %d checks, %d failures ====" % [count, failures.size()])
	for f in failures:
		printerr("FAILED: " + f)
	quit(0 if failures.is_empty() else 1)

func _test_terrain() -> void:
	var h1 := TerrainGen.height_at(100.0, 200.0)
	var h2 := TerrainGen.height_at(100.0, 200.0)
	check("terrain_deterministic", h1 == h2)
	var city_h := TerrainGen.height_at(TerrainGen.CITY_CENTER.x + 20, TerrainGen.CITY_CENTER.y + 20)
	check("city_is_flat_plateau", absf(city_h - 4.0) < 1.5, "h=%.2f" % city_h)
	var sea_h := TerrainGen.height_at(0.0, 470.0)
	check("sea_is_below_water", sea_h < -4.0, "h=%.2f" % sea_h)
	var mountain_h := TerrainGen.height_at(TerrainGen.MOUNTAIN_RELAY.x, TerrainGen.MOUNTAIN_RELAY.y)
	check("mountains_are_high", mountain_h > 40.0, "h=%.2f" % mountain_h)
	check("city_gate_is_walkable", TerrainGen.height_at(TerrainGen.CITY_GATE.x, TerrainGen.CITY_GATE.y) > 1.0)
	var beach_h := TerrainGen.height_at(TerrainGen.PLAYER_SPAWN.x, TerrainGen.PLAYER_SPAWN.z)
	check("player_spawn_on_beach", beach_h > 0.5 and beach_h < 6.0, "h=%.2f" % beach_h)
	check("water_check_sea", TerrainGen.is_water(0.0, 470.0))
	var river_center: Vector2 = TerrainGen.river_points()[2]
	check("river_is_carved", TerrainGen.height_at(river_center.x, river_center.y) < 2.0, "h=%.2f" % TerrainGen.height_at(river_center.x, river_center.y))
	check("roads_exist", TerrainGen.roads().size() >= 10)
	var bridge_zone: Dictionary = TerrainGen.bridges()[0]
	var bc: Vector2 = bridge_zone["center"]
	var bridge_h := TerrainGen.height_at(bc.x, bc.y)
	check("bridge_zone_river_still_carved", bridge_h < 1.0, "h=%.2f" % bridge_h)
	var kinds := {}
	for i in range(20):
		kinds[TerrainGen.surface_kind(-100.0 + i * 40.0, 100.0 + (i % 3) * 60.0)] = true
	check("surface_kinds_vary", kinds.size() >= 2, str(kinds.keys()))

func _test_waypoint_and_layout_data() -> void:
	var connected := true
	for road in TerrainGen.roads():
		var pts: PackedVector2Array = road["points"]
		if pts.size() < 2:
			connected = false
	check("road_polylines_valid", connected)
	var river := TerrainGen.river_points()
	check("river_reaches_sea", river[river.size() - 1].y > 380.0)
	var land_ok := true
	for lm in WorldData.LANDMARKS:
		var h := TerrainGen.height_at(lm["pos"].x, lm["pos"].y)
		if h < -10.0 or h > 200.0:
			land_ok = false
	check("landmarks_on_land", land_ok)
	var relay_h := TerrainGen.height_at(-66.0, -424.0)
	check("relay_area_on_mountain", relay_h > 25.0, "h=%.2f" % relay_h)

func _test_missions() -> void:
	var errors := MissionDefs.validate()
	check("mission_defs_valid", errors.is_empty(), str(errors))
	check("main_mission_count", MissionDefs.MAIN.size() >= 5, "count=%d" % MissionDefs.MAIN.size())
	check("side_mission_count", MissionDefs.SIDE.size() >= 2)
	var all_targets := {}
	for m: Dictionary in MissionDefs.MAIN + MissionDefs.SIDE:
		for s: Dictionary in m["steps"]:
			all_targets[str(s["type"]) + ":" + str(s["target"])] = true
	for needed in ["goto:zone_city_gate", "talk:mara", "interact:harbor_office", "collect:radio_part",
		"interact:generator_1", "defeat:raider", "interact:archive_door", "drive_to:zone_mountain_relay",
		"interact:antenna_console", "collect:relic"]:
		check("mission_target_defined_" + needed.replace(":", "_"), all_targets.has(needed))

func _test_inventory() -> void:
	var inv := InventoryData.new()
	check("inventory_add", inv.add("medkit", 2))
	check("inventory_stack", inv.count("medkit") == 2)
	check("inventory_add_more", inv.add("medkit", 1) and inv.count("medkit") == 3)
	check("inventory_remove", inv.remove("medkit", 2) and inv.count("medkit") == 1)
	check("inventory_remove_too_many", not inv.remove("medkit", 5))
	check("inventory_unknown_item", not inv.add("nonexistent"))
	check("inventory_use_usable", inv.use("medkit") and inv.count("medkit") == 0)
	inv.add("relic", 5)
	var arr := inv.to_array()
	var inv2 := InventoryData.new()
	inv2.from_array(arr)
	check("inventory_serialize_roundtrip", inv2.count("relic") == 5)
	check("inventory_relic_stack", inv2.count("relic") == 5)

func _test_save_data() -> void:
	var state := SaveData.default_state()
	state["player"]["position"] = [12.5, 8.0, -30.0]
	state["inventory"] = [{"id": "medkit", "count": 2}]
	state["missions"] = {"main_index": 2, "main_step": 1, "main_active": true, "main_finished": false}
	var text := SaveData.serialize(state)
	var loaded := SaveData.deserialize(text)
	check("save_roundtrip_version", loaded.get("version") == SaveData.VERSION)
	check("save_roundtrip_position", (loaded["player"]["position"] as Array)[0] == 12.5)
	check("save_roundtrip_inventory", (loaded["inventory"] as Array).size() == 1)
	check("save_roundtrip_missions", int(loaded["missions"]["main_index"]) == 2)
	check("corrupt_json_empty", SaveData.deserialize("{{{bad").is_empty())
	var bad := SaveData.validate_and_fix({"version": 1, "player": {"position": [NAN, 0, 0], "health": 500.0}})
	var fixed_pos: Array = bad["player"]["position"]
	check("nonfinite_position_rejected", fixed_pos[0] == 0.0 and fixed_pos[1] == 8.0 and fixed_pos[2] == 0.0)
	check("health_clamped", float(bad["player"]["health"]) <= 100.0)
	var wrong_version := SaveData.validate_and_fix({"version": 99})
	check("wrong_version_defaulted", float(wrong_version["player"]["health"]) == 100.0)

func _test_time_math() -> void:
	var cases := [[12.0, true], [23.0, false], [3.0, false], [8.0, true], [19.0, false]]
	var all_ok := true
	for c in cases:
		var elev := sin((c[0] - 6.0) / 12.0 * PI)
		var is_day: bool = elev > -0.08 and c[0] >= 6.0 and c[0] < 19.5
		if is_day != c[1]:
			all_ok = false
	check("day_night_boundaries", all_ok)
	var noon_elev: float = sin((12.0 - 6.0) / 12.0 * PI)
	check("noon_sun_high", noon_elev > 0.99)
	var midnight_elev: float = sin((0.0 - 6.0) / 12.0 * PI)
	check("midnight_sun_below", midnight_elev < -0.99)
	check("weather_profiles_complete", WeatherProfiles.validate())
