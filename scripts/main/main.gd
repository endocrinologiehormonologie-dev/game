extends Node3D

const CITIZEN_LINES := [
	"Stay off the north road after dark. Raiders.",
	"The harbor used to feed half the coast. Now look at it.",
	"You hear the relay too? Everyone pretends they don't.",
	"We don't leave. This is home, Surge or no Surge.",
	"If you find relics, the old town merchant trades for them.",
]

const MARA_DIALOGUE := [
	{"text": "You're alive. That puts you ahead of most arrivals this month. I'm Mara — I keep what's left of this city running."},
	{"text": "The Surge took the grid, the ships, the radios. What it left is people like you, and questions nobody answers."},
	{"text": "Start at the harbor office. If any record of HORIZON survived, it's there."},
]

const MERCHANT_DIALOGUE := [
	{"text": "Relics, pre-Surge goods, honest prices. Well... prices."},
	{"text": "The old town was beautiful once. Come back at night, you can almost see it."},
]

var world: Node3D
var player: PlayerCharacter
var camera_rig: ThirdPersonCamera
var hud: Hud
var menus: Menus
var intro: IntroCinematic
var menu_camera: Camera3D
var _menu_angle: float = 0.0
var _interact_target: Node = null
var _tension: bool = false
var rain: GPUParticles3D

func _ready() -> void:
	var builder := WorldBuilder.new()
	builder.name = "WorldBuilder"
	add_child(builder)
	builder.build()
	world = builder
	rain = builder.get_node("Rain")

	_spawn_player()
	_spawn_agents()
	_build_ui()

	WeatherSystem.register_world(
		(builder.get_node("WorldEnv").environment as Environment),
		rain,
		builder.get_node("Lightning"))

	GameManager.player = player
	GameManager.world_root = world
	GameManager.hud = hud

	menus.new_game_requested.connect(func() -> void: GameManager.new_game())
	menus.continue_requested.connect(func() -> void:
		if not GameManager.continue_game():
			hud.push_notification("No save found."))
	GameManager.set_state(GameManager.State.MAIN_MENU)
	AudioManager.play_music("music_menu")
	get_viewport().scaling_3d_scale = 1.0

func _spawn_player() -> void:
	player = PlayerCharacter.create()
	add_child(player)
	var spawn := TerrainGen.PLAYER_SPAWN
	player.global_position = Vector3(spawn.x, TerrainGen.height_at(spawn.x, spawn.z) + 2.0, spawn.z)
	camera_rig = ThirdPersonCamera.new()
	camera_rig.name = "CameraRig"
	player.camera_rig = camera_rig
	player.add_child(camera_rig)
	camera_rig.snap_to(player)
	if rain.get_parent() != null:
		rain.get_parent().remove_child(rain)
	player.add_child(rain)

func _spawn_agents() -> void:
	var city_loop := _loop_points([Vector2(-250, 180), Vector2(-100, 180), Vector2(-100, 290), Vector2(-250, 290)])
	var city_loop2 := _loop_points([Vector2(-170, 170), Vector2(-100, 200), Vector2(-170, 290), Vector2(-250, 265)])
	var town_loop := PackedVector3Array()
	for i in range(4):
		var ang := TAU * float(i) / 4.0
		var px := 215.0 + cos(ang) * 26.0
		var pz := 140.0 + sin(ang) * 26.0
		town_loop.append(Vector3(px, TerrainGen.height_at(px, pz) + 0.2, pz))
	var mara_pos := Vector3(-265, 0, 233)
	mara_pos.y = TerrainGen.height_at(mara_pos.x, mara_pos.z) + 0.2
	var mara := NpcCharacter.create("mara", "Mara", PackedVector3Array(), MARA_DIALOGUE, {"shirt": Color(0.5, 0.3, 0.45)})
	add_child(mara)
	mara.global_position = mara_pos
	var merchant_pos := Vector3(227, 0, 158)
	merchant_pos.y = TerrainGen.height_at(merchant_pos.x, merchant_pos.z) + 0.2
	var merchant := NpcCharacter.create("merchant", "Merchant Ivo", PackedVector3Array(), MERCHANT_DIALOGUE, {"shirt": Color(0.6, 0.5, 0.25)})
	add_child(merchant)
	merchant.global_position = merchant_pos
	for i in range(4):
		var route := city_loop if i % 2 == 0 else city_loop2
		var npc := NpcCharacter.create("citizen_%d" % i, "Local", route, [CITIZEN_LINES[i % CITIZEN_LINES.size()]],
			{"shirt": Color(randf_range(0.3, 0.8), randf_range(0.3, 0.7), randf_range(0.3, 0.7))})
		add_child(npc)
		npc.global_position = route[0] + Vector3(randf_range(-4, 4), 0.5, randf_range(-4, 4))
		npc._route_index = i % route.size()
	for i in range(2):
		var npc := NpcCharacter.create("townsfolk_%d" % i, "Old Town Resident", town_loop, [CITIZEN_LINES[(i + 2) % CITIZEN_LINES.size()]])
		add_child(npc)
		npc.global_position = town_loop[i] + Vector3(0, 0.5, 0)

	var camp_center := Vector2(219, 114)
	for i in range(4):
		var route := PackedVector3Array()
		for j in range(3):
			var ang := TAU * float(j) / 3.0 + float(i) * 0.7
			var px := camp_center.x + cos(ang) * (4.0 + float(i) * 1.5)
			var pz := camp_center.y + sin(ang) * (4.0 + float(i) * 1.5)
			route.append(Vector3(px, TerrainGen.height_at(px, pz) + 0.2, pz))
		var e := EnemyCharacter.create("raider", "Raider %d" % (i + 1), route)
		add_child(e)
		e.global_position = route[0] + Vector3(0, 0.6, 0)
	var relay_center := Vector2(-66, -424)
	for i in range(2):
		var route := PackedVector3Array()
		for j in range(3):
			var ang := TAU * float(j) / 3.0 + float(i) * 1.1
			var px := relay_center.x + cos(ang) * 7.0
			var pz := relay_center.y + sin(ang) * 7.0
			route.append(Vector3(px, TerrainGen.height_at(px, pz) + 0.2, pz))
		var e := EnemyCharacter.create("raider", "Relay Raider %d" % (i + 1), route)
		add_child(e)
		e.global_position = route[0] + Vector3(0, 0.6, 0)

	var car := Vehicle.create("car")
	add_child(car)
	car.global_transform = _vehicle_spawn(Vector2(-195, 210), 0.5)
	var offroad := Vehicle.create("offroad")
	add_child(offroad)
	offroad.global_transform = _vehicle_spawn(Vector2(-75, 345), -1.2)
	var moto := Vehicle.create("moto")
	add_child(moto)
	moto.global_transform = _vehicle_spawn(Vector2(185, 165), 2.2)

func _vehicle_spawn(p: Vector2, yaw: float) -> Transform3D:
	var y := TerrainGen.height_at(p.x, p.y) + 1.0
	return Transform3D(Basis(Vector3.UP, yaw), Vector3(p.x, y, p.y))

func _loop_points(points: Array) -> PackedVector3Array:
	var out := PackedVector3Array()
	for p in points:
		out.append(Vector3(p.x, TerrainGen.height_at(p.x, p.y) + 0.2, p.y))
	return out

func _build_ui() -> void:
	hud = Hud.new()
	hud.name = "Hud"
	add_child(hud)
	menus = Menus.new()
	menus.name = "Menus"
	add_child(menus)
	intro = IntroCinematic.new()
	intro.name = "Intro"
	add_child(intro)
	intro.finished.connect(_on_intro_finished)

	menu_camera = Camera3D.new()
	menu_camera.name = "MenuCamera"
	menu_camera.fov = 60.0
	menu_camera.far = 900.0
	add_child(menu_camera)

func _on_intro_finished() -> void:
	_start_play()

func _start_play() -> void:
	intro.letterbox_done()
	GameManager.set_state(GameManager.State.PLAYING)
	camera_rig.attach_camera()
	camera_rig.snap_to(player)
	if not MissionManager.main_active and not MissionManager.main_finished:
		MissionManager.start_main()
	AudioManager.play_music("music_explore")

func _process(delta: float) -> void:
	match GameManager.state:
		GameManager.State.MAIN_MENU:
			_menu_angle += delta * 0.06
			var center := Vector3(-170, 4, 240)
			var radius := 260.0
			menu_camera.global_position = center + Vector3(cos(_menu_angle) * radius, 120, sin(_menu_angle) * radius)
			menu_camera.look_at(center + Vector3(0, 20, 0), Vector3.UP)
			menu_camera.current = true
		GameManager.State.PLAYING:
			_update_interaction()
			_update_tension_music()

func _update_interaction() -> void:
	var best: Node = null
	var best_d := 3.6
	for node in get_tree().get_nodes_in_group("interactable"):
		var n := node as Node3D
		if n == null or not n.call("can_interact"):
			continue
		var d := n.global_position.distance_to(player.global_position)
		if d < best_d:
			best_d = d
			best = node
	for npc in get_tree().get_nodes_in_group("npcs"):
		var d := (npc as Node3D).global_position.distance_to(player.global_position)
		if d < minf(best_d, 3.4):
			best_d = d
			best = npc
	for veh in get_tree().get_nodes_in_group("vehicles"):
		var v := veh as Node3D
		var d := v.global_position.distance_to(player.global_position)
		if d < minf(best_d, 3.8):
			best_d = d
			best = veh
	_interact_target = best
	if player.get("current_vehicle") != null:
		hud.set_interaction_prompt("[E] Exit vehicle")
	elif best != null:
		if best is NpcCharacter:
			hud.set_interaction_prompt("[E] Talk to " + best.display_name)
		elif best is Vehicle:
			hud.set_interaction_prompt("[E] Drive " + best.display_name)
		else:
			hud.set_interaction_prompt("[E] " + str(best.prompt_text))
	else:
		hud.set_interaction_prompt("")

func _unhandled_input(event: InputEvent) -> void:
	if GameManager.state != GameManager.State.PLAYING:
		return
	if event.is_action_pressed("interact"):
		if player.get("current_vehicle") != null:
			(player.get("current_vehicle") as Vehicle).toggle_driver(player)
		elif _interact_target != null:
			if _interact_target is NpcCharacter:
				(_interact_target as NpcCharacter).start_dialogue()
			elif _interact_target is Vehicle:
				(_interact_target as Vehicle).toggle_driver(player)
			else:
				_interact_target.call("interact")

func _update_tension_music() -> void:
	var danger := false
	for e in get_tree().get_nodes_in_group("enemies"):
		if int(e.get("state")) in [2, 3] and e.global_position.distance_to(player.global_position) < 40.0:
			danger = true
			break
	if danger != _tension:
		_tension = danger
		AudioManager.play_music("music_tension" if danger else "music_explore")
