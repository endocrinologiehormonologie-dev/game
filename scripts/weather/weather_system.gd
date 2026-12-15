extends Node

signal weather_changed(new_weather: String)

const STATES: Array = WeatherProfiles.STATES
const PROFILE: Dictionary = WeatherProfiles.PROFILE
const TRANSITION_TIME := 12.0

var current_weather: String = "CLEAR"
var target_weather: String = "CLEAR"
var _blend: float = 1.0
var _from_params: Dictionary = PROFILE["CLEAR"]
var _timer: float = 0.0
var _next_duration: float = 240.0
var _thunder_cooldown: float = 0.0

var env: Environment
var rain_particles: GPUParticles3D
var lightning_light: DirectionalLight3D
var wind_audio: AudioStreamPlayer
var rain_audio: AudioStreamPlayer
var _weather_active: bool = false

func _ready() -> void:
	process_mode = Node.PROCESS_MODE_PAUSABLE

func register_world(p_env: Environment, p_rain: GPUParticles3D, p_lightning: DirectionalLight3D) -> void:
	env = p_env
	rain_particles = p_rain
	lightning_light = p_lightning
	wind_audio = AudioManager.start_ambient("wind", "amb_wind", -18.0)
	rain_audio = AudioManager.start_ambient("rain", "rain_light", -60.0)
	_weather_active = true
	_apply(true)

func set_weather(name: String, instant: bool = false) -> bool:
	if not STATES.has(name):
		return false
	if name == current_weather:
		return true
	_from_params = blended_params()
	target_weather = name
	_blend = 0.0 if not instant else 1.0
	if instant:
		current_weather = name
	weather_changed.emit(current_weather)
	_apply(true)
	return true

func force_state(name: String) -> bool:
	return set_weather(name, true)

func blended_params() -> Dictionary:
	var a: Dictionary = _from_params
	var b: Dictionary = PROFILE[target_weather]
	var t := _blend
	var out := {}
	for key in b:
		var av: float = float(a.get(key, 0.0))
		var bv: float = float(b[key])
		if key == "wind":
			out[key] = lerpf(av, bv, t)
		else:
			out[key] = lerpf(av, bv, t)
	return out

func _process(delta: float) -> void:
	if not _weather_active:
		return
	_timer += delta
	if _blend < 1.0:
		_blend = minf(1.0, _blend + delta / TRANSITION_TIME)
		current_weather = target_weather if _blend >= 1.0 else current_weather
		_apply()
	else:
		if _timer >= _next_duration:
			_timer = 0.0
			_next_duration = randf_range(200.0, 420.0)
			var pool: Array = []
			var weights := {"CLEAR": 3.0, "CLOUDY": 3.0, "RAIN": 2.0, "HEAVY_RAIN": 1.0, "FOG": 1.5, "STORM": 0.7}
			for s: String in STATES:
				if s != current_weather:
					pool.append([s, weights[s]])
			var total := 0.0
			for e in pool:
				total += e[1]
			var roll := randf() * total
			for e in pool:
				roll -= e[1]
				if roll <= 0.0:
					set_weather(e[0])
					break
	_thunder_cooldown -= delta
	if current_weather == "STORM" and _thunder_cooldown <= 0.0:
		_strike_lightning()

func _strike_lightning() -> void:
	_thunder_cooldown = randf_range(6.0, 16.0)
	if lightning_light != null:
		lightning_light.light_energy = randf_range(0.7, 1.3)
		var tw := create_tween()
		tw.tween_property(lightning_light, "light_energy", 0.0, randf_range(0.25, 0.6))
	var thunder_name := "thunder_01" if randf() < 0.5 else "thunder_02"
	AudioManager.play_ui(thunder_name, -4.0)

func _apply(force: bool = false) -> void:
	if env == null:
		return
	var p := blended_params()
	env.volumetric_fog_density = p["fog"]
	env.volumetric_fog_enabled = p["fog"] > 0.006 or Settings.graphics_preset == "ULTRA"
	if rain_particles != null:
		var rain: float = p["rain"]
		rain_particles.emitting = rain > 0.05
		(rain_particles.process_material as ParticleProcessMaterial).initial_velocity_max = 22.0 + rain * 10.0
		if rain > 0.7:
			rain_particles.amount = 2400
		elif rain > 0.05:
			rain_particles.amount = 1200
	var wetness := clampf(p["rain"] + (0.25 if p["cloud"] > 0.5 else 0.0), 0.0, 1.0)
	RenderingServer.global_shader_parameter_set("wetness", wetness)
	if wind_audio != null:
		wind_audio.volume_db = p["wind"]
	if rain_audio != null:
		var rain: float = p["rain"]
		rain_audio.volume_db = linear_to_db(clampf(rain, 0.0001, 1.0)) - 26.0
		if rain <= 0.03:
			rain_audio.volume_db = -60.0
		var wanted := "rain_heavy" if rain > 0.7 else "rain_light"
		if rain_audio.stream != AudioManager.stream(wanted):
			rain_audio.stream = AudioManager.stream(wanted)

func to_state() -> Dictionary:
	return {"weather": current_weather}

func from_state(state: Dictionary) -> void:
	var w: String = state.get("weather", "CLEAR")
	if STATES.has(w):
		_from_params = PROFILE[current_weather]
		force_state(w)
