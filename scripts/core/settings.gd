extends Node

signal setting_changed(key: String, value: Variant)

const ACTIONS := {
	"move_forward": [KEY_W],
	"move_back": [KEY_S],
	"move_left": [KEY_A],
	"move_right": [KEY_D],
	"jump": [KEY_SPACE],
	"sprint": [KEY_SHIFT],
	"crouch": [KEY_CTRL],
	"interact": [KEY_E],
	"flashlight": [KEY_F],
	"toggle_map": [KEY_TAB],
	"toggle_inventory": [KEY_I],
	"toggle_journal": [KEY_J],
	"pause": [KEY_ESCAPE],
	"advance_dialogue": [KEY_E, KEY_SPACE, KEY_ENTER],
}

const GAMEPAD_ACTIONS := {
	"move_forward": [JOY_AXIS_LEFT_Y, -1.0],
	"move_back": [JOY_AXIS_LEFT_Y, 1.0],
	"move_left": [JOY_AXIS_LEFT_X, -1.0],
	"move_right": [JOY_AXIS_LEFT_X, 1.0],
	"jump": [JOY_BUTTON_A],
	"sprint": [JOY_BUTTON_LEFT_STICK],
	"crouch": [JOY_BUTTON_RIGHT_STICK],
	"interact": [JOY_BUTTON_X],
	"flashlight": [JOY_BUTTON_Y],
	"toggle_map": [JOY_BUTTON_DPAD_UP],
	"toggle_inventory": [JOY_BUTTON_DPAD_LEFT],
	"toggle_journal": [JOY_BUTTON_DPAD_RIGHT],
	"pause": [JOY_BUTTON_START],
	"advance_dialogue": [JOY_BUTTON_A],
}

var graphics_preset: String = "MEDIUM"
var mouse_sensitivity: float = 0.25
var fov: float = 75.0
var master_volume: float = 0.9
var music_volume: float = 0.7
var sfx_volume: float = 0.9
var invert_y: bool = false
var show_fps: bool = false
const SAVE_PATH := "user://settings.cfg"

func _enter_tree() -> void:
	_register_input()
	load_settings()

func _register_input() -> void:
	for action: String in ACTIONS:
		if not InputMap.has_action(action):
			InputMap.add_action(action, 0.4)
		for key in ACTIONS[action]:
			var ev := InputEventKey.new()
			ev.physical_keycode = key
			InputMap.action_add_event(action, ev)
	for action: String in GAMEPAD_ACTIONS:
		var spec: Array = GAMEPAD_ACTIONS[action]
		if spec.size() == 2:
			var axis := InputEventJoypadMotion.new()
			axis.axis = spec[0]
			axis.axis_value = spec[1]
			InputMap.action_add_event(action, axis)
		else:
			var btn := InputEventJoypadButton.new()
			btn.button_index = spec[0]
			InputMap.action_add_event(action, btn)

func load_settings() -> void:
	var cfg := ConfigFile.new()
	if cfg.load(SAVE_PATH) != OK:
		return
	graphics_preset = cfg.get_value("video", "preset", graphics_preset)
	mouse_sensitivity = cfg.get_value("controls", "mouse_sensitivity", mouse_sensitivity)
	invert_y = cfg.get_value("controls", "invert_y", invert_y)
	fov = cfg.get_value("video", "fov", fov)
	master_volume = cfg.get_value("audio", "master", master_volume)
	music_volume = cfg.get_value("audio", "music", music_volume)
	sfx_volume = cfg.get_value("audio", "sfx", sfx_volume)
	show_fps = cfg.get_value("video", "show_fps", show_fps)

func save_settings() -> void:
	var cfg := ConfigFile.new()
	cfg.set_value("video", "preset", graphics_preset)
	cfg.set_value("video", "fov", fov)
	cfg.set_value("video", "show_fps", show_fps)
	cfg.set_value("controls", "mouse_sensitivity", mouse_sensitivity)
	cfg.set_value("controls", "invert_y", invert_y)
	cfg.set_value("audio", "master", master_volume)
	cfg.set_value("audio", "music", music_volume)
	cfg.set_value("audio", "sfx", sfx_volume)
	cfg.save(SAVE_PATH)

func set_setting(key: String, value: Variant) -> void:
	match key:
		"graphics_preset": graphics_preset = value
		"mouse_sensitivity": mouse_sensitivity = value
		"fov": fov = value
		"master_volume": master_volume = value
		"music_volume": music_volume = value
		"sfx_volume": sfx_volume = value
		"invert_y": invert_y = value
		"show_fps": show_fps = value
	save_settings()
	setting_changed.emit(key, value)
