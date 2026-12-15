class_name EnemyCharacter
extends CharacterBody3D

enum AIState { PATROL, INVESTIGATE, CHASE, ATTACK, RETREAT, SEARCH, DEAD }

const GRAVITY := 12.0
const PATROL_SPEED := 1.8
const CHASE_SPEED := 6.2
const ATTACK_RANGE := 2.3
const ATTACK_DAMAGE := 12.0
const ATTACK_COOLDOWN := 1.2

var enemy_tag: String = "raider"
var display_name: String = "Raider"
var health: float = 60.0
var patrol_route: PackedVector3Array = PackedVector3Array()
var state: int = AIState.PATROL
var suspicion: float = 0.0
var _route_index: int = 0
var _attack_timer: float = 0.0
var _state_timer: float = 0.0
var _last_known: Vector3 = Vector3.ZERO
var _retreat_dir: Vector3 = Vector3.ZERO
var _parts: Dictionary
var _home: Vector3 = Vector3.ZERO

static func create(tag: String, dname: String, route: PackedVector3Array) -> EnemyCharacter:
	var e := EnemyCharacter.new()
	e.enemy_tag = tag
	e.display_name = dname
	e.patrol_route = route
	e.name = "Enemy_" + dname.replace(" ", "_")
	e.collision_layer = 8
	e.collision_mask = 1 | 2
	e._parts = Mannequin.build({"shirt": Color(0.45, 0.2, 0.16), "pants": Color(0.2, 0.2, 0.18), "skin": Color(0.8, 0.62, 0.5)})
	e.add_child(e._parts["root"])
	return e

func _ready() -> void:
	add_to_group("enemies")
	_home = global_position if patrol_route.is_empty() else patrol_route[0]
	var cs := CollisionShape3D.new()
	var capsule := CapsuleShape3D.new()
	capsule.radius = 0.34
	capsule.height = 1.7
	cs.shape = capsule
	cs.position.y = 0.9
	add_child(cs)
	var marker := MeshInstance3D.new()
	var mesh := BoxMesh.new()
	mesh.size = Vector3(0.5, 0.14, 0.14)
	marker.mesh = mesh
	var mat := StandardMaterial3D.new()
	mat.albedo_color = Color(0.8, 0.15, 0.1)
	mat.emission_enabled = true
	mat.emission = Color(0.8, 0.1, 0.05)
	mat.emission_energy_multiplier = 0.8
	marker.mesh.material = mat
	marker.position = Vector3(0, 1.95, 0)
	add_child(marker)

func vision_range() -> float:
	var base := 22.0
	if TimeSystem.is_night():
		base *= 0.55
	var player := GameManager.player
	if player != null and player.get("is_crouching"):
		base *= 0.6
	if WeatherSystem.current_weather in ["HEAVY_RAIN", "STORM", "FOG"]:
		base *= 0.6
	return base

func _can_see_player() -> bool:
	var player := GameManager.player
	if player == null:
		return false
	var to_player := player.global_position + Vector3(0, 1.0, 0) - (global_position + Vector3(0, 1.5, 0))
	var dist := to_player.length()
	if dist > vision_range():
		return false
	var forward := -transform.basis.z
	if forward.dot(to_player.normalized()) < 0.25 and dist > 3.0:
		return false
	var space := get_world_3d().direct_space_state
	var query := PhysicsRayQueryParameters3D.create(global_position + Vector3(0, 1.5, 0), player.global_position + Vector3(0, 1.0, 0), 1)
	var hit: Dictionary = space.intersect_ray(query)
	return hit.is_empty()

func _physics_process(delta: float) -> void:
	if state == AIState.DEAD:
		return
	if not is_on_floor():
		velocity.y -= GRAVITY * delta
	_attack_timer = maxf(0.0, _attack_timer - delta)
	_state_timer += delta
	var player := GameManager.player
	var sees := _can_see_player() and player != null
	var speed := 0.0
	match state:
		AIState.PATROL:
			speed = _do_patrol(delta)
			if sees:
				suspicion += delta * 1.2
				if suspicion >= 1.0:
					_enter(AIState.CHASE)
					_last_known = player.global_position
		AIState.INVESTIGATE:
			speed = _move_towards(_last_known, PATROL_SPEED * 1.6, delta)
			if _state_timer > 5.0 or global_position.distance_to(_last_known) < 2.0:
				_enter(AIState.SEARCH)
			if sees:
				_enter(AIState.CHASE)
				_last_known = player.global_position
		AIState.CHASE:
			if player != null:
				_last_known = player.global_position
			speed = _move_towards(_last_known, CHASE_SPEED, delta)
			var dist := global_position.distance_to(_last_known)
			if dist < ATTACK_RANGE and player != null:
				_enter(AIState.ATTACK)
			elif not sees and _state_timer > 2.5:
				_enter(AIState.INVESTIGATE)
		AIState.ATTACK:
			if player == null:
				_enter(AIState.SEARCH)
			else:
				var to_player := player.global_position - global_position
				rotation.y = lerp_angle(rotation.y, atan2(to_player.x, to_player.z), 8.0 * delta)
				if to_player.length() > ATTACK_RANGE * 1.4:
					_enter(AIState.CHASE)
				elif _attack_timer <= 0.0:
					_attack_timer = ATTACK_COOLDOWN
					player.call("take_damage", ATTACK_DAMAGE)
					Mannequin.animate(_parts, 0.0, 0.016, false, false)
					(parts_arm_swipe())
			if health < 18.0:
				_enter(AIState.RETREAT)
		AIState.RETREAT:
			velocity.x = _retreat_dir.x * CHASE_SPEED
			velocity.z = _retreat_dir.z * CHASE_SPEED
			speed = CHASE_SPEED
			rotation.y = lerp_angle(rotation.y, atan2(_retreat_dir.x, _retreat_dir.z), 6.0 * delta)
			if _state_timer > 6.0:
				_enter(AIState.PATROL)
		AIState.SEARCH:
			if _state_timer > 6.0:
				_enter(AIState.PATROL)
			elif sees:
				_enter(AIState.CHASE)
				_last_known = player.global_position
	suspicion = maxf(0.0, suspicion - delta * 0.4 if not sees else suspicion)
	move_and_slide()
	Mannequin.animate(_parts, speed, delta, false, false)

func parts_arm_swipe() -> void:
	var tween := create_tween()
	var arm: Node3D = _parts["right_arm"]
	arm.rotation.x = -2.2
	tween.tween_property(arm, "rotation:x", 0.0, 0.4)

func _enter(new_state: int) -> void:
	state = new_state
	_state_timer = 0.0
	if new_state == AIState.RETREAT:
		var player := GameManager.player
		var away := global_position - player.global_position if player != null else Vector3.FORWARD
		away.y = 0.0
		_retreat_dir = away.normalized()
		if _retreat_dir.length() < 0.1:
			_retreat_dir = Vector3.FORWARD

func _do_patrol(delta: float) -> float:
	if patrol_route.is_empty():
		var to_home := _home - global_position
		to_home.y = 0.0
		if to_home.length() > 2.0:
			return _move_towards(_home, PATROL_SPEED, delta)
		return 0.0
	var target := patrol_route[_route_index]
	if global_position.distance_to(target) < 1.5:
		_route_index = (_route_index + 1) % patrol_route.size()
		return 0.0
	return _move_towards(target, PATROL_SPEED, delta)

func _move_towards(target: Vector3, speed: float, _delta: float) -> float:
	var to_target := target - global_position
	to_target.y = 0.0
	if to_target.length() < 0.8:
		velocity.x = 0.0
		velocity.z = 0.0
		return 0.0
	var dir := to_target.normalized()
	velocity.x = dir.x * speed
	velocity.z = dir.z * speed
	rotation.y = lerp_angle(rotation.y, atan2(dir.x, dir.z), 7.0 * _delta)
	return speed

func take_damage(amount: float) -> void:
	if state == AIState.DEAD:
		return
	health -= amount
	var player := GameManager.player
	if player != null:
		_last_known = player.global_position
		if health > 18.0:
			_enter(AIState.CHASE)
		else:
			_enter(AIState.RETREAT)
	if health <= 0.0:
		die()

func die() -> void:
	state = AIState.DEAD
	collision_layer = 0
	rotation.x = -PI * 0.5
	global_position.y += 0.3
	set_physics_process(false)
	MissionManager.on_enemy_killed(enemy_tag)
	if GameManager.hud != null:
		GameManager.hud.call("push_notification", display_name + " defeated")
	var timer := get_tree().create_timer(12.0)
	timer.timeout.connect(queue_free)
