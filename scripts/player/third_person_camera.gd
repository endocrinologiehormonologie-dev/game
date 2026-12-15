class_name ThirdPersonCamera
extends Node3D

var yaw: float = 0.0
var pitch: float = -0.15
var arm: SpringArm3D
var camera: Camera3D
var _look_invert: bool = false

func _ready() -> void:
	arm = SpringArm3D.new()
	arm.spring_length = 4.5
	arm.collision_mask = 1
	arm.margin = 0.25
	arm.position = Vector3(0, 1.6, 0)
	add_child(arm)
	camera = Camera3D.new()
	camera.fov = Settings.fov
	camera.near = 0.15
	camera.far = 900.0
	arm.add_child(camera)
	Settings.setting_changed.connect(func(key: String, value: Variant) -> void:
		if key == "fov":
			camera.fov = value
		elif key == "invert_y":
			_look_invert = value)
	_look_invert = Settings.invert_y

func attach_camera() -> void:
	camera.current = true

func _unhandled_input(event: InputEvent) -> void:
	if GameManager.state != GameManager.State.PLAYING:
		return
	if event is InputEventMouseMotion and Input.mouse_mode == Input.MOUSE_MODE_CAPTURED:
		var sens: float = Settings.mouse_sensitivity * 0.0022
		yaw -= event.relative.x * sens
		pitch -= (event.relative.y * sens) * (-1.0 if _look_invert else 1.0)
		pitch = clampf(pitch, -1.2, 0.9)
		rotation.y = yaw
		arm.rotation.x = pitch

func follow(player: Node3D, delta: float) -> void:
	global_position = global_position.lerp(player.global_position, minf(1.0, 14.0 * delta))

func snap_to(player: Node3D) -> void:
	global_position = player.global_position

func get_camera() -> Camera3D:
	return camera
