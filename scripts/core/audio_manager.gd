extends Node

signal notification(text: String)

const BUS_MASTER := "Master"
const BUS_MUSIC := "Music"
const BUS_SFX := "SFX"
const BUS_AMBIENT := "Ambient"

var _streams: Dictionary = {}
var _music_player: AudioStreamPlayer
var _music_current: String = ""
var _music_fade_target: String = ""
var _music_fade: float = 0.0
var _ui_player: AudioStreamPlayer
var _ambient_nodes: Dictionary = {}

func _enter_tree() -> void:
	process_mode = Node.PROCESS_MODE_ALWAYS
	_make_buses()
	_load_streams()
	_music_player = AudioStreamPlayer.new()
	_music_player.bus = BUS_MUSIC
	_music_player.finished.connect(_music_player.play)
	add_child(_music_player)
	_ui_player = AudioStreamPlayer.new()
	_ui_player.bus = BUS_SFX
	add_child(_ui_player)
	apply_volumes()

func _make_buses() -> void:
	for bus_name: String in [BUS_MUSIC, BUS_SFX, BUS_AMBIENT]:
		if AudioServer.get_bus_index(bus_name) == -1:
			var idx := AudioServer.bus_count
			AudioServer.add_bus(idx)
			AudioServer.set_bus_name(idx, bus_name)
			AudioServer.set_bus_send(idx, BUS_MASTER)

func _load_streams() -> void:
	const NAMES := ["amb_wind", "amb_waves", "amb_birds", "amb_cave", "rain_light", "rain_heavy",
		"thunder_01", "thunder_02", "footstep_grass", "footstep_concrete", "engine_car",
		"engine_offroad", "engine_moto", "ui_click", "ui_hover", "pickup", "mission_complete",
		"mission_failed", "music_menu", "music_explore", "music_tension"]
	for n in NAMES:
		var s: AudioStream = load("res://assets/audio/%s.wav" % n)
		if s != null:
			_streams[n] = s

func stream(name: String) -> AudioStream:
	return _streams.get(name)

func play_ui(name: String, volume_db: float = 0.0) -> void:
	var s: AudioStream = _streams.get(name)
	if s == null or _ui_player == null:
		return
	_ui_player.stream = s
	_ui_player.volume_db = volume_db
	_ui_player.play()

func click() -> void:
	play_ui("ui_click", -6.0)

func hover() -> void:
	play_ui("ui_hover", -12.0)

func play_music(name: String) -> void:
	if name == _music_current:
		return
	_music_current = name
	var s: AudioStream = _streams.get(name)
	if s == null:
		_music_player.stop()
		return
	_music_player.stream = s
	_music_player.volume_db = -60.0
	_music_player.play()
	_music_fade = 1.0

func stop_music() -> void:
	_music_current = ""
	_music_player.stop()

func _process(delta: float) -> void:
	if _music_fade > 0.0 and _music_player.playing:
		_music_fade = maxf(0.0, _music_fade - delta / 1.5)
		_music_player.volume_db = lerpf(0.0, -60.0, _music_fade)

func apply_volumes() -> void:
	var master_idx := AudioServer.get_bus_index(BUS_MASTER)
	AudioServer.set_bus_volume_db(master_idx, linear_to_db(clampf(Settings.master_volume, 0.0001, 1.0)))
	AudioServer.set_bus_mute(master_idx, Settings.master_volume <= 0.001)
	var music_idx := AudioServer.get_bus_index(BUS_MUSIC)
	AudioServer.set_bus_volume_db(music_idx, linear_to_db(clampf(Settings.music_volume, 0.0001, 1.0)))
	var sfx_idx := AudioServer.get_bus_index(BUS_SFX)
	AudioServer.set_bus_volume_db(sfx_idx, linear_to_db(clampf(Settings.sfx_volume, 0.0001, 1.0)))

func start_ambient(key: String, stream_name: String, volume_db: float = 0.0, spatial_parent: Node3D = null) -> Node:
	stop_ambient(key)
	var p := AudioStreamPlayer.new()
	var s: AudioStream = _streams.get(stream_name)
	if s == null:
		return null
	p.stream = s
	p.finished.connect(p.play)
	if spatial_parent != null:
		var p3d := AudioStreamPlayer3D.new()
		p3d.stream = s
		p3d.unit_size = 60.0
		p3d.volume_db = volume_db
		p3d.finished.connect(p3d.play)
		spatial_parent.add_child(p3d)
		p3d.play()
		_ambient_nodes[key] = p3d
		return p3d
	p.bus = BUS_AMBIENT
	p.volume_db = volume_db
	add_child(p)
	p.play()
	_ambient_nodes[key] = p
	return p

func stop_ambient(key: String) -> void:
	if _ambient_nodes.has(key):
		var n: Node = _ambient_nodes[key]
		n.queue_free()
		_ambient_nodes.erase(key)
