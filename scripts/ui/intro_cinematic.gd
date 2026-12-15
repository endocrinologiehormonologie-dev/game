class_name IntroCinematic
extends CanvasLayer

signal finished

const NARRATION := [
	"Day 214 after the Surge.",
	"The tide carried you into Aurora Bay. The grid is dead, the harbor is silent,",
	"and something called HORIZON is still transmitting from the mountains.",
]

var _camera: Camera3D
var _letterbox_top: ColorRect
var _letterbox_bottom: ColorRect
var _caption: Label
var _skip_label: Label
var _time: float = 0.0
var _total: float = 18.0
var _pivot: Node3D

func _ready() -> void:
	layer = 8
	process_mode = Node.PROCESS_MODE_ALWAYS
	_letterbox_top = ColorRect.new()
	_letterbox_top.color = Color.BLACK
	_letterbox_top.set_anchors_preset(Control.PRESET_TOP_WIDE)
	_letterbox_top.offset_bottom = 90.0
	add_child(_letterbox_top)
	_letterbox_bottom = ColorRect.new()
	_letterbox_bottom.color = Color.BLACK
	_letterbox_bottom.set_anchors_preset(Control.PRESET_BOTTOM_WIDE)
	_letterbox_bottom.offset_top = -90.0
	add_child(_letterbox_bottom)
	_caption = Label.new()
	_caption.set_anchors_preset(Control.PRESET_CENTER_BOTTOM)
	_caption.position = Vector2(-500, -170)
	_caption.size = Vector2(1000, 60)
	_caption.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_caption.add_theme_font_size_override("font_size", 24)
	_caption.add_theme_color_override("font_shadow_color", Color(0, 0, 0, 0.9))
	_caption.add_theme_constant_override("shadow_offset_y", 2)
	add_child(_caption)
	_skip_label = Label.new()
	_skip_label.text = "[SPACE] Skip intro"
	_skip_label.set_anchors_preset(Control.PRESET_BOTTOM_RIGHT)
	_skip_label.position = Vector2(-260, -50)
	_skip_label.size = Vector2(240, 30)
	_skip_label.add_theme_color_override("font_color", Color(1, 1, 1, 0.5))
	add_child(_skip_label)
	_pivot = Node3D.new()
	add_child(_pivot)
	_camera = Camera3D.new()
	_camera.fov = 62.0
	_camera.near = 0.2
	_camera.far = 900.0
	_pivot.add_child(_camera)
	_camera.current = true

func _process(delta: float) -> void:
	if GameManager.state != GameManager.State.INTRO:
		return
	_time += delta
	var t := _time / _total
	if t >= 1.0:
		_finish()
		return
	var start := Vector3(-60, 55, 480)
	var mid := Vector3(-140, 42, 330)
	var end := Vector3(-85, 12, 405)
	var pos: Vector3
	if t < 0.5:
		pos = start.lerp(mid, ease(t * 2.0, -1.4))
	else:
		pos = mid.lerp(end, ease((t - 0.5) * 2.0, -1.2))
	_pivot.position = pos
	_camera.look_at(Vector3(-160, 6, 260), Vector3.UP)
	var seg := int(t * NARRATION.size())
	_caption.text = NARRATION[clampi(seg, 0, NARRATION.size() - 1)]

func _unhandled_input(event: InputEvent) -> void:
	if GameManager.state == GameManager.State.INTRO and (event.is_action_pressed("jump") or event.is_action_pressed("pause") or event.is_action_pressed("advance_dialogue")):
		get_viewport().set_input_as_handled()
		_finish()

func _finish() -> void:
	if GameManager.state != GameManager.State.INTRO:
		return
	_camera.current = false
	_pivot.queue_free()
	letterbox_done()
	finished.emit()

func letterbox_done() -> void:
	_letterbox_top.visible = false
	_letterbox_bottom.visible = false
	_caption.visible = false
	_skip_label.visible = false
