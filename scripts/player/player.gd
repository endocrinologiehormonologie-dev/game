class_name PlayerCharacter
extends CharacterBody3D

const WALK_SPEED := 4.2
const RUN_SPEED := 6.6
const SPRINT_SPEED := 9.0
const CROUCH_SPEED := 2.2
const JUMP_VELOCITY := 4.9
const GRAVITY := 12.5
const STAMINA_DRAIN := 14.0
const STAMINA_REGEN := 10.0

var health: float = 100.0
var stamina: float = 100.0
var is_crouching: bool = false
var current_vehicle: Node = null
var flashlight_on: bool = false
var move_speed_now: float = 0.0
var _footstep_timer: float = 0.0
var _water_timer: float = 0.0
var _hurt_cooldown: float = 0.0
var _was_on_floor: bool = true
var _parts: Dictionary
var _foot_player: AudioStreamPlayer
var _flashlight: SpotLight3D
var camera_rig: Node3D

static func create() -> PlayerCharacter:
	var p := PlayerCharacter.new()
	p.name = "Player"
	p.collision_layer = 2
	p.collision_mask = 1 | 4 | 8
	var cs := CollisionShape3D.new()
	cs.name = "CollisionShape3D"
	var capsule := CapsuleShape3D.new()
	capsule.radius = 0.35
	capsule.height = 1.7
	cs.shape = capsule
	cs.position.y = 0.9
	p.add_child(cs)
	p._parts = Mannequin.build({"shirt": Color(0.45, 0.35, 0.25), "pants": Color(0.25, 0.28, 0.33)})
	p.add_child(p._parts["root"])
	p._flashlight = SpotLight3D.new()
	p._flashlight.spot_range = 24.0
	p._flashlight.spot_angle = 28.0
	p._flashlight.light_energy = 3.2
	p._flashlight.light_color = Color(1.0, 0.95, 0.8)
	p._flashlight.position = Vector3(0, 1.6, 0.2)
	p._flashlight.rotation.x = -0.08
	p._flashlight.visible = false
	p.add_child(p._flashlight)
	p._foot_player = AudioStreamPlayer.new()
	p._foot_player.bus = AudioManager.BUS_SFX
	p._foot_player.volume_db = -10.0
	p.add_child(p._foot_player)
	return p

func _ready() -> void:
	add_to_group("player")

func _physics_process(delta: float) -> void:
	if current_vehicle != null or GameManager.state != GameManager.State.PLAYING:
		velocity.x = 0
		velocity.z = 0
		if not is_on_floor():
			velocity.y -= GRAVITY * delta
			move_and_slide()
		return
	var input_vec := Input.get_vector("move_left", "move_right", "move_forward", "move_back")
	var sprinting := Input.is_action_pressed("sprint") and stamina > 1.0 and input_vec.length() > 0.1 and not is_crouching
	is_crouching = Input.is_action_pressed("crouch")
	var target_speed := RUN_SPEED
	if is_crouching:
		target_speed = CROUCH_SPEED
	elif sprinting:
		target_speed = SPRINT_SPEED
	elif input_vec.length() > 0.1:
		target_speed = WALK_SPEED
	var cam_yaw: float = camera_rig.get("yaw") if camera_rig != null else 0.0
	var dir := (Vector3(input_vec.x, 0, input_vec.y).rotated(Vector3.UP, cam_yaw)).normalized()
	if input_vec.length() < 0.1:
		dir = Vector3.ZERO
	var accel := 10.0 if is_on_floor() else 3.0
	velocity.x = move_toward(velocity.x, dir.x * target_speed, accel * target_speed * delta)
	velocity.z = move_toward(velocity.z, dir.z * target_speed, accel * target_speed * delta)
	if is_on_floor():
		if Input.is_action_just_pressed("jump") and not is_crouching:
			velocity.y = JUMP_VELOCITY
	else:
		velocity.y -= GRAVITY * delta
	if sprinting:
		stamina = maxf(0.0, stamina - STAMINA_DRAIN * delta)
	else:
		stamina = minf(100.0, stamina + STAMINA_REGEN * delta)
	move_and_slide()
	move_speed_now = Vector2(velocity.x, velocity.z).length()
	if camera_rig != null:
		camera_rig.call("follow", self, delta)
	_animate(delta)
	_footsteps(delta)
	_environment_effects(delta)
	_fall_damage()
	if Input.is_action_just_pressed("flashlight"):
		flashlight_on = not flashlight_on
		_flashlight.visible = flashlight_on
		AudioManager.play_ui("ui_click", -10.0)
	_hurt_cooldown = maxf(0.0, _hurt_cooldown - delta)
	if health <= 0.0:
		GameManager.notify_player_died()

func _animate(delta: float) -> void:
	Mannequin.animate(_parts, move_speed_now, delta, is_crouching, not is_on_floor() and velocity.y > 0.5)
	var moving := move_speed_now > 0.5
	if moving:
		var target_yaw := atan2(velocity.x, velocity.z)
		rotation.y = lerp_angle(rotation.y, target_yaw, 10.0 * delta)
	else:
		var cam_yaw: float = camera_rig.get("yaw") if camera_rig != null else rotation.y
		rotation.y = lerp_angle(rotation.y, cam_yaw, 6.0 * delta)

func _footsteps(delta: float) -> void:
	if move_speed_now < 1.0 or not is_on_floor():
		_footstep_timer = 0.22
		return
	_footstep_timer -= delta
	if _footstep_timer <= 0.0:
		_footstep_timer = clampf(2.6 / maxf(move_speed_now, 1.0), 0.26, 0.7)
		var kind := TerrainGen.surface_kind(global_position.x, global_position.z)
		var stream: AudioStream = AudioManager.stream("footstep_concrete" if kind in ["road", "concrete"] else "footstep_grass")
		if stream != null:
			_foot_player.stream = stream
			_foot_player.pitch_scale = randf_range(0.9, 1.1)
			_foot_player.play()

func _environment_effects(delta: float) -> void:
	if global_position.y < -0.4 and TerrainGen.is_water(global_position.x, global_position.z):
		_water_timer += delta
		if _water_timer > 1.0:
			_water_timer = 0.0
			take_damage(8.0, true)
			GameManager.hud.call("push_notification", "You are drowning! Get to shore!")
	else:
		_water_timer = 0.0

func _fall_damage() -> void:
	if is_on_floor() and not _was_on_floor and velocity.y < -1.0:
		var impact: float = _last_fall_speed
		if impact > 14.0:
			take_damage(minf(60.0, (impact - 14.0) * 4.0), true)
	_was_on_floor = is_on_floor()
	if not is_on_floor():
		_last_fall_speed = -velocity.y

var _last_fall_speed: float = 0.0

func take_damage(amount: float, ignore_invuln: bool = false) -> void:
	if _hurt_cooldown > 0.0 and not ignore_invuln:
		return
	_hurt_cooldown = 0.35
	health = maxf(0.0, health - amount)
	if GameManager.hud != null:
		GameManager.hud.call("flash_damage")

func heal(amount: float) -> void:
	health = minf(100.0, health + amount)
