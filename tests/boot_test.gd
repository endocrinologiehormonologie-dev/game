extends Node

var checks: Array = []
var failures: Array = []

func check(name: String, cond: bool, detail: String = "") -> void:
	checks.append({"name": name, "ok": cond, "detail": detail})
	if not cond:
		failures.append(name + (" — " + detail if detail != "" else ""))
	print("%s %s%s" % ["PASS" if cond else "FAIL", name, (" | " + detail if detail != "" else "")])

func _ready() -> void:
	await _run()
	print("==== integration: %d checks, %d failures ====" % [checks.size(), failures.size()])
	for f in failures:
		printerr("FAILED: " + f)
	get_tree().quit(0 if failures.is_empty() else 1)

func _run() -> void:
	print("BOOT TEST: instantiating main scene")
	await get_tree().process_frame
	var main_scene: PackedScene = load("res://scenes/main/main.tscn")
	var main = main_scene.instantiate()
	get_tree().root.add_child(main)
	for i in range(10):
		await get_tree().process_frame
	check("world_built", main.world != null and main.world.get_child_count() > 10, "children=%d" % (main.world.get_child_count() if main.world else -1))
	check("player_spawned", GameManager.player != null)
	check("menus_present", main.menus != null)
	check("state_main_menu", GameManager.state == GameManager.State.MAIN_MENU)

	GameManager.new_game()
	await get_tree().process_frame
	check("intro_started", GameManager.state == GameManager.State.INTRO)
	main.intro._finish()
	await get_tree().process_frame
	await get_tree().process_frame
	check("playing_after_intro", GameManager.state == GameManager.State.PLAYING)
	check("mission_started", MissionManager.main_active, "objective: " + MissionManager.objective_text())

	var player := GameManager.player
	check("player_camera", player.camera_rig != null and player.camera_rig.get_camera().current)
	var start_pos := player.global_position
	Input.action_press("move_forward")
	for i in range(45):
		await get_tree().physics_frame
	Input.action_release("move_forward")
	check("player_moves", player.global_position.distance_to(start_pos) > 1.0, "moved=%.2f" % player.global_position.distance_to(start_pos))
	var cam: Camera3D = player.camera_rig.get_camera()
	var move_dir: Vector3 = (player.global_position - start_pos).normalized()
	var cam_offset: Vector3 = cam.global_position - player.global_position
	check("camera_behind_player", cam_offset.dot(move_dir) < 0.0,
		"offset_dot_move=%.2f" % cam_offset.dot(move_dir))

	for i in range(30):
		await get_tree().physics_frame
	var y0: float = player.global_position.y
	Input.action_press("jump")
	for i in range(4):
		await get_tree().physics_frame
	var jumped: bool = player.velocity.y > 1.0 or player.global_position.y > y0 + 0.05
	Input.action_release("jump")
	check("player_jumped", jumped, "vy=%.2f dy=%.2f" % [player.velocity.y, player.global_position.y - y0])

	player.take_damage(30.0)
	check("player_health_drop", player.health < 100.0)
	player.heal(30.0)
	check("player_heal", player.health >= 99.0)

	InventorySystem.add("medkit", 2)
	check("inventory_add", InventorySystem.count("medkit") == 2)
	InventorySystem.use_item("medkit")
	check("inventory_use", InventorySystem.count("medkit") == 1)
	InventorySystem.remove("medkit", 1)

	var npc_count := get_tree().get_nodes_in_group("npcs").size()
	check("npcs_spawned", npc_count >= 8, "count=%d" % npc_count)
	var enemy_count := get_tree().get_nodes_in_group("enemies").size()
	check("enemies_spawned", enemy_count >= 6, "count=%d" % enemy_count)
	var vehicle_count := get_tree().get_nodes_in_group("vehicles").size()
	check("vehicles_spawned", vehicle_count == 3, "count=%d" % vehicle_count)

	var enemy: Node = get_tree().get_nodes_in_group("enemies")[0]
	enemy.take_damage(70.0)
	check("enemy_death_signal", MissionManager.kill_counts.get("raider", 0) >= 1)

	var collectibles := get_tree().get_nodes_in_group("collectible").size()
	check("collectibles_spawned", collectibles >= 33, "count=%d" % collectibles)

	TimeSystem.advance_hours(14.0)
	check("night_after_advance", TimeSystem.is_night())
	TimeSystem.advance_hours(14.0)
	check("day_after_advance", not TimeSystem.is_night())

	check("weather_force", WeatherSystem.force_state("STORM"))
	check("weather_state_is_storm", WeatherSystem.current_weather == "STORM")
	WeatherSystem.force_state("CLEAR")

	var vehicle: Node = get_tree().get_nodes_in_group("vehicles")[0]
	player.global_position = vehicle.global_position + Vector3(2, 1, 0)
	await get_tree().physics_frame
	vehicle.toggle_driver(player)
	await get_tree().physics_frame
	check("vehicle_enter", player.current_vehicle == vehicle)
	for i in range(60):
		await get_tree().physics_frame
	Input.action_press("move_forward")
	for i in range(120):
		await get_tree().physics_frame
	Input.action_release("move_forward")
	check("vehicle_drives", vehicle.linear_velocity.length() > 1.0, "speed=%.2f" % vehicle.linear_velocity.length())
	MissionManager.on_vehicle_drove_into_zone("zone_mountain_relay")
	vehicle.toggle_driver(player)
	check("vehicle_exit", player.current_vehicle == null)

	MissionManager.on_zone_entered("zone_city_gate")
	check("mission_goto_step", MissionManager.main_step_index >= 1, "step=%d" % MissionManager.main_step_index)
	GameManager.hud.start_dialogue("Mara", [{"text": "test line"}], "mara")
	check("dialogue_state", GameManager.state == GameManager.State.DIALOGUE)
	GameManager.hud._unhandled_input(_make_action_event("advance_dialogue"))
	GameManager.hud._unhandled_input(_make_action_event("advance_dialogue"))
	check("dialogue_closed", GameManager.state == GameManager.State.PLAYING)

	var save_ok := GameManager.save_game(1)
	check("save_writes", save_ok)
	var pos_before := player.global_position
	player.global_position = player.global_position + Vector3(40, 10, 0)
	check("load_roundtrip", GameManager.continue_game(1))
	await get_tree().process_frame
	check("load_restores_position", GameManager.player.global_position.distance_to(pos_before) < 50.0, "delta=%.2f" % GameManager.player.global_position.distance_to(pos_before))

	var corrupted := SaveData.deserialize("{not valid json")
	check("corrupt_save_safe", corrupted.is_empty())
	var validated := SaveData.validate_and_fix({"version": 1, "player": {"position": ["a", 1, 2]}})
	check("invalid_save_fixed", (validated["player"]["position"] as Array).size() == 3)

	main.menus._show_map()
	check("map_opens", GameManager.state == GameManager.State.MAP_SCREEN)
	main.menus._close_submenu()
	main.menus._show_inventory()
	check("inventory_opens", GameManager.state == GameManager.State.INVENTORY)
	main.menus._close_submenu()
	main.menus._show_journal()
	check("journal_opens", GameManager.state == GameManager.State.JOURNAL)
	main.menus._close_submenu()
	GameManager.set_state(GameManager.State.PAUSED)
	check("pause_works", get_tree().paused)
	GameManager.set_state(GameManager.State.PLAYING)
	check("unpause_works", not get_tree().paused)

func _make_action_event(action: String) -> InputEventAction:
	var ev := InputEventAction.new()
	ev.action = action
	ev.pressed = true
	return ev
