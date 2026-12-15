extends Node

enum State { BOOT, MAIN_MENU, INTRO, PLAYING, PAUSED, DIALOGUE, MAP_SCREEN, INVENTORY, JOURNAL, GAME_OVER }

signal state_changed(new_state: State)
signal player_died
signal player_respawned

var state: int = State.BOOT
var player: CharacterBody3D
var world_root: Node3D
var hud: CanvasLayer
var current_slot: int = 1
var playtime_seconds: float = 0.0
var _autosave_timer: float = 0.0
var _pending_next_mission: float = -1.0

func _ready() -> void:
	process_mode = Node.PROCESS_MODE_ALWAYS
	MissionManager.mission_completed.connect(_on_mission_completed)
	InventorySystem.item_added.connect(func(_id: String, _c: int) -> void: MissionManager.on_item_added(_id, _c))

func set_state(new_state: int) -> void:
	if state == new_state:
		return
	state = new_state
	get_tree().paused = state in [State.PAUSED, State.MAP_SCREEN, State.INVENTORY, State.JOURNAL] and state != State.MAIN_MENU
	if state == State.MAIN_MENU:
		get_tree().paused = false
	state_changed.emit(new_state)

func is_playing() -> bool:
	return state == State.PLAYING

func capture_state() -> Dictionary:
	var st := SaveData.default_state()
	st["player"] = {
		"position": [player.global_position.x, player.global_position.y, player.global_position.z] if player != null else [0, 8, 0],
		"rotation_y": player.rotation.y if player != null else 0.0,
		"health": player.get("health") if player != null else 100.0,
		"stamina": player.get("stamina") if player != null else 100.0,
	}
	st["time_of_day"] = TimeSystem.time_of_day
	st["day_count"] = TimeSystem.day_count
	st["weather"] = WeatherSystem.current_weather
	st["inventory"] = InventorySystem.to_state()
	st["missions"] = MissionManager.to_state()
	st["collectibles"] = GameManager.collected_ids()
	st["playtime_seconds"] = playtime_seconds
	return st

func collected_ids() -> Array:
	var out: Array = []
	if world_root != null:
		for c in get_tree().get_nodes_in_group("collectible"):
			if c.get("collected"):
				out.append(str(c.get("item_id")) + "@" + str(c.spawn_index))
	return out

func apply_state(st: Dictionary) -> void:
	playtime_seconds = float(st.get("playtime_seconds", 0.0))
	TimeSystem.from_state(st)
	WeatherSystem.from_state(st)
	InventorySystem.from_state(st.get("inventory", []))
	MissionManager.from_state(st.get("missions", {}))
	if player != null:
		var p: Dictionary = st.get("player", {})
		var pos: Array = p.get("position", [0, 8, 0])
		player.global_position = Vector3(float(pos[0]), float(pos[1]), float(pos[2]))
		player.rotation.y = float(p.get("rotation_y", 0.0))
		player.set("health", float(p.get("health", 100.0)))
		player.set("stamina", float(p.get("stamina", 100.0)))
		var velocity: Vector3 = player.get("velocity")
		velocity = Vector3.ZERO
		player.set("velocity", velocity)
	if world_root != null:
		world_root.call("restore_collectibles", st.get("collectibles", []))
	if hud != null:
		hud.call("refresh_all")

func new_game() -> void:
	InventorySystem.reset()
	MissionManager.reset()
	TimeSystem.time_of_day = 7.6
	TimeSystem.day_count = 1
	WeatherSystem.set_weather("CLEAR", true)
	playtime_seconds = 0.0
	if world_root != null:
		world_root.call("reset_world_state")
	if player != null:
		player.global_position = TerrainGen.PLAYER_SPAWN + Vector3(0, 3, 0)
		player.set("health", 100.0)
		player.set("stamina", 100.0)
	set_state(State.INTRO)

func continue_game(slot: int = -1) -> bool:
	var use_slot := slot if slot > 0 else SaveSystem.AUTOSAVE_SLOT
	var st := SaveSystem.load_slot(use_slot)
	if st.is_empty():
		return false
	current_slot = use_slot
	InventorySystem.reset()
	MissionManager.reset()
	TimeSystem.time_of_day = 8.0
	TimeSystem.day_count = 1
	WeatherSystem.set_weather("CLEAR", true)
	if world_root != null:
		world_root.call("reset_world_state")
	if player != null:
		player.global_position = TerrainGen.PLAYER_SPAWN + Vector3(0, 3, 0)
	apply_state(st)
	set_state(State.PLAYING)
	return true

func save_game(slot: int) -> bool:
	return SaveSystem.save_slot(slot, capture_state())

func autosave() -> void:
	save_game(SaveSystem.AUTOSAVE_SLOT)

func _process(delta: float) -> void:
	if state != State.PLAYING:
		return
	playtime_seconds += delta
	_autosave_timer += delta
	if _autosave_timer >= 120.0:
		_autosave_timer = 0.0
		autosave()
	if _pending_next_mission > 0.0:
		_pending_next_mission -= delta
		if _pending_next_mission <= 0.0:
			_pending_next_mission = -1.0
			if MissionManager.begin_next_mission():
				MissionManager.offer_side_missions()

func _on_mission_completed(_id: String, _title: String) -> void:
	autosave()
	_pending_next_mission = 8.0

func notify_player_died() -> void:
	if state == State.PLAYING:
		set_state(State.GAME_OVER)
		player_died.emit()

func respawn() -> void:
	if player != null:
		player.global_position = TerrainGen.PLAYER_SPAWN + Vector3(0, 3, 0)
		player.set("health", 100.0)
		player.set("stamina", 100.0)
		var v: Vector3 = player.get("velocity")
		v = Vector3.ZERO
		player.set("velocity", v)
	set_state(State.PLAYING)
	player_respawned.emit()

func quit_game() -> void:
	autosave()
	get_tree().quit()
