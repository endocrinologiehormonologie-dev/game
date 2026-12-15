class_name NpcCharacter
extends CharacterBody3D

const GRAVITY := 12.0

var npc_id: String = ""
var display_name: String = "Villager"
var wander_route: PackedVector3Array = PackedVector3Array()
var dialogue_lines: Array = []
var is_story_npc: bool = false
var _route_index: int = 0
var _pause_timer: float = 0.0
var _parts: Dictionary
var _speed: float = 1.6
var _player_ref: WeakRef

static func create(id: String, dname: String, route: PackedVector3Array, lines: Array, colors: Dictionary = {}) -> NpcCharacter:
	var npc := NpcCharacter.new()
	npc.npc_id = id
	npc.display_name = dname
	npc.wander_route = route
	npc.dialogue_lines = lines
	npc.is_story_npc = route.is_empty()
	npc.name = "NPC_" + id
	npc.collision_layer = 8
	npc.collision_mask = 1 | 2
	npc._parts = Mannequin.build(colors)
	var root: Node3D = npc._parts["root"]
	npc.add_child(root)
	npc._player_ref = weakref(null)
	return npc

func _ready() -> void:
	add_to_group("npcs")
	var cs := CollisionShape3D.new()
	var capsule := CapsuleShape3D.new()
	capsule.radius = 0.32
	capsule.height = 1.6
	cs.shape = capsule
	cs.position.y = 0.85
	add_child(cs)
	var nameplate := Label3D.new()
	nameplate.text = display_name
	nameplate.font_size = 34
	nameplate.pixel_size = 0.005
	nameplate.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	nameplate.position.y = 2.15
	nameplate.modulate = Color(0.95, 0.9, 0.7) if is_story_npc else Color(0.85, 0.85, 0.85)
	add_child(nameplate)

func _physics_process(delta: float) -> void:
	if not is_on_floor():
		velocity.y -= GRAVITY * delta
	var player := GameManager.player
	var speed := 0.0
	if player != null:
		var to_player := player.global_position - global_position
		to_player.y = 0.0
		var dist := to_player.length()
		if dist < 4.0 and dist > 0.5:
			rotation.y = lerp_angle(rotation.y, atan2(to_player.x, to_player.z), 4.0 * delta)
			_pause_timer = 1.0
	if not wander_route.is_empty() and GameManager.state == GameManager.State.PLAYING:
		if _pause_timer > 0.0:
			_pause_timer -= delta
		else:
			var target := wander_route[_route_index]
			var to_target := target - global_position
			to_target.y = 0.0
			if to_target.length() < 1.2:
				_route_index = (_route_index + 1) % wander_route.size()
				if randf() < 0.25:
					_pause_timer = randf_range(2.0, 6.0)
			else:
				var dir := to_target.normalized()
				velocity.x = dir.x * _speed
				velocity.z = dir.z * _speed
				speed = _speed
				rotation.y = lerp_angle(rotation.y, atan2(dir.x, dir.z), 6.0 * delta)
	velocity.x = move_toward(velocity.x, 0.0, 2.0 * delta) if speed == 0.0 else velocity.x
	velocity.z = move_toward(velocity.z, 0.0, 2.0 * delta) if speed == 0.0 else velocity.z
	move_and_slide()
	Mannequin.animate(_parts, speed, delta, false, false)

func start_dialogue() -> void:
	if dialogue_lines.is_empty() or GameManager.hud == null:
		return
	MissionManager.on_npc_talked(npc_id)
	GameManager.hud.call("start_dialogue", display_name, dialogue_lines, npc_id)

func interact() -> void:
	start_dialogue()
