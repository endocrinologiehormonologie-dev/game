class_name Vehicle
extends VehicleBody3D

const CONFIG := {
	"car": {"name": "Aurora Compact", "engine": 4200.0, "brake": 45.0, "max_steer": 0.55, "wheel_r": 0.34, "mass": 950.0,
		"color": Color(0.75, 0.2, 0.15), "engine_sound": "engine_car", "size": Vector3(2.0, 0.75, 4.2)},
	"offroad": {"name": "Trailbreaker 4x4", "engine": 5600.0, "brake": 60.0, "max_steer": 0.6, "wheel_r": 0.44, "mass": 1250.0,
		"color": Color(0.25, 0.4, 0.25), "engine_sound": "engine_offroad", "size": Vector3(2.2, 0.9, 4.4)},
	"moto": {"name": "Swift GT Moto", "engine": 2800.0, "brake": 30.0, "max_steer": 0.7, "wheel_r": 0.32, "mass": 380.0,
		"color": Color(0.2, 0.3, 0.7), "engine_sound": "engine_moto", "size": Vector3(0.7, 0.55, 2.2)},
}

var vehicle_id: String = "car"
var display_name: String = "Car"
var max_hp: float = 100.0
var hp: float = 100.0
var driver: Node = null
var _steer_input: float = 0.0
var _engine_audio: AudioStreamPlayer3D
var _camera: Camera3D
var _prompt_hint: Label3D
var _cfg: Dictionary

static func create(type: String) -> Vehicle:
	var v := Vehicle.new()
	v.vehicle_id = type
	v._cfg = CONFIG[type]
	v.display_name = v._cfg["name"]
	v.name = "Vehicle_" + type
	v.mass = v._cfg["mass"]
	v.collision_layer = 4
	v.collision_mask = 1 | 8
	v.contact_monitor = true
	v.max_contacts_reported = 6
	return v

func _ready() -> void:
	add_to_group("vehicles")
	var size: Vector3 = _cfg["size"]
	var body_mat := StandardMaterial3D.new()
	body_mat.albedo_color = _cfg["color"]
	body_mat.metallic = 0.6
	body_mat.roughness = 0.35
	var body_mesh := MeshInstance3D.new()
	var box := BoxMesh.new()
	box.size = size
	body_mesh.mesh = box
	body_mesh.material_override = body_mat
	body_mesh.position = Vector3(0, 0.55, 0)
	add_child(body_mesh)
	var cs := CollisionShape3D.new()
	var shape := BoxShape3D.new()
	shape.size = size
	cs.shape = shape
	cs.position = Vector3(0, 0.55, 0)
	add_child(cs)
	if vehicle_id != "moto":
		var cabin := MeshInstance3D.new()
		var cabin_mesh := BoxMesh.new()
		cabin_mesh.size = Vector3(size.x * 0.85, 0.65, size.z * 0.45)
		cabin.mesh = cabin_mesh
		var glass := StandardMaterial3D.new()
		glass.albedo_color = Color(0.6, 0.75, 0.85, 0.85)
		glass.metallic = 0.8
		glass.roughness = 0.1
		cabin.material_override = glass
		cabin.position = Vector3(0, 1.25, -0.2)
		add_child(cabin)
		var cabin_cs := CollisionShape3D.new()
		var cabin_shape := BoxShape3D.new()
		cabin_shape.size = cabin_mesh.size
		cabin_cs.shape = cabin_shape
		cabin_cs.position = cabin.position
		add_child(cabin_cs)
	else:
		var handle := MeshInstance3D.new()
		var handle_mesh := BoxMesh.new()
		handle_mesh.size = Vector3(0.6, 0.1, 0.1)
		handle.mesh = handle_mesh
		handle.material_override = body_mat
		handle.position = Vector3(0, 1.15, -0.5)
		add_child(handle)
	var wheel_r: float = float(_cfg["wheel_r"])
	var positions: Array = [
		Vector3(size.x * 0.5 - 0.1, wheel_r * 0.4, -size.z * 0.32),
		Vector3(-size.x * 0.5 + 0.1, wheel_r * 0.4, -size.z * 0.32),
		Vector3(size.x * 0.5 - 0.1, wheel_r * 0.4, size.z * 0.32),
		Vector3(-size.x * 0.5 + 0.1, wheel_r * 0.4, size.z * 0.32),
	]
	for i in range(4):
		var wheel := VehicleWheel3D.new()
		wheel.use_as_traction = i >= 2 or vehicle_id == "moto"
		wheel.use_as_steering = i < 2
		wheel.wheel_radius = wheel_r
		wheel.wheel_rest_length = 0.25
		wheel.suspension_travel = 0.35
		wheel.suspension_stiffness = 42.0 if vehicle_id != "offroad" else 30.0
		wheel.damping_compression = 4.4
		wheel.damping_relaxation = 4.5
		wheel.wheel_friction_slip = 3.2
		wheel.position = positions[i]
		var wm := MeshInstance3D.new()
		var wm_mesh := CylinderMesh.new()
		wm_mesh.top_radius = wheel_r
		wm_mesh.bottom_radius = wheel_r
		wm_mesh.height = 0.28
		wm_mesh.radial_segments = 10
		wm.mesh = wm_mesh
		var tire := StandardMaterial3D.new()
		tire.albedo_color = Color(0.08, 0.08, 0.08)
		tire.roughness = 0.95
		wm.material_override = tire
		wm.rotation.z = PI * 0.5
		wheel.add_child(wm)
		add_child(wheel)
	_engine_audio = AudioStreamPlayer3D.new()
	_engine_audio.stream = AudioManager.stream(_cfg["engine_sound"])
	_engine_audio.bus = AudioManager.BUS_SFX
	_engine_audio.unit_size = 14.0
	_engine_audio.position = Vector3(0, 0.5, 0)
	_engine_audio.finished.connect(_engine_audio.play)
	add_child(_engine_audio)
	_camera = Camera3D.new()
	_camera.fov = 78.0
	_camera.near = 0.2
	_camera.far = 900.0
	var arm := SpringArm3D.new()
	arm.spring_length = 7.5
	arm.collision_mask = 1
	arm.margin = 0.3
	arm.position = Vector3(0, 2.0, 0)
	arm.rotation.x = -0.18
	arm.add_child(_camera)
	add_child(arm)
	_prompt_hint = Label3D.new()
	_prompt_hint.text = "[E] Drive " + display_name
	_prompt_hint.font_size = 40
	_prompt_hint.pixel_size = 0.006
	_prompt_hint.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	_prompt_hint.position = Vector3(0, 2.4, 0)
	_prompt_hint.visible = false
	add_child(_prompt_hint)
	body_entered.connect(_on_contact)

func is_interactable_prompt_visible() -> bool:
	return _prompt_hint.visible

func _physics_process(delta: float) -> void:
	if driver == null or GameManager.state != GameManager.State.PLAYING:
		return
	var throttle := Input.get_axis("move_back", "move_forward")
	var steer_target: float = Input.get_axis("move_left", "move_right") * float(_cfg["max_steer"])
	_steer_input = lerp(_steer_input, steer_target, minf(1.0, 6.0 * delta))
	steering = _steer_input
	var speed_kmh := linear_velocity.length() * 3.6
	var force: float = float(_cfg["engine"])
	var moving_forward := linear_velocity.dot(-transform.basis.z)
	brake = 0.0
	if Input.is_action_pressed("jump"):
		engine_force = 0.0
		brake = _cfg["brake"]
	elif throttle > 0.0:
		engine_force = throttle * force * (1.0 - clampf(speed_kmh / 140.0, 0.0, 0.85))
	elif throttle < 0.0:
		if moving_forward > 0.5:
			engine_force = 0.0
			brake = _cfg["brake"] * 0.7
		else:
			engine_force = throttle * force * 0.5
	else:
		engine_force = 0.0
		brake = _cfg["brake"] * 0.12
	if _engine_audio != null:
		if not _engine_audio.playing:
			_engine_audio.play()
		_engine_audio.pitch_scale = clampf(0.7 + speed_kmh / 90.0, 0.7, 2.2)
		_engine_audio.volume_db = -14.0 + clampf(speed_kmh / 12.0, 0.0, 10.0)
	_camera.rotation.y = clampf(-_steer_input * 0.35, -0.5, 0.5)
	if hp <= 0.0:
		engine_force = 0.0

func toggle_driver(player: Node) -> void:
	if driver == null:
		driver = player
		player.set("current_vehicle", self)
		player.visible = false
		player.get_node("CollisionShape3D").set_deferred("disabled", true)
		player.set_physics_process(false)
		_camera.current = true
		_prompt_hint.visible = false
		Input.set_mouse_mode(Input.MOUSE_MODE_CAPTURED)
		MissionManager.on_vehicle_entered(vehicle_id)
		if GameManager.hud != null:
			GameManager.hud.call("push_notification", "Driving: " + display_name)
	else:
		var exit_pos := global_position + transform.basis.x * 2.2 + Vector3(0, 1.2, 0)
		driver.global_position = exit_pos
		driver.set("current_vehicle", null)
		driver.visible = true
		driver.get_node("CollisionShape3D").set_deferred("disabled", false)
		driver.set_physics_process(true)
		driver = null
		engine_force = 0.0
		brake = _cfg["brake"]
		_engine_audio.stop()
		_prompt_hint.visible = false

func _on_contact(body: Node) -> void:
	if driver == null:
		return
	var impact := linear_velocity.length()
	if impact > 8.0:
		var damage := (impact - 8.0) * 2.5
		hp = maxf(0.0, hp - damage)
		if driver.has_method("take_damage"):
			driver.call("take_damage", damage * 0.4, true)

func show_prompt(show: bool) -> void:
	_prompt_hint.visible = show and driver == null

func hud_text() -> String:
	return "%s  %.0f km/h  HP %.0f%%" % [display_name, linear_velocity.length() * 3.6, hp]
