extends Node

signal hour_changed(hour: float)
signal day_changed(day: int)

const DAY_LENGTH_MINUTES := 20.0
const SUN_NOON_ELEVATION := 62.0

var time_of_day: float = 8.5
var day_count: int = 1
var paused: bool = false

var sun: DirectionalLight3D
var moon: DirectionalLight3D
var world_env: WorldEnvironment
var _city_lights: Array = []
var _night_factor: float = 0.0

func _ready() -> void:
	process_mode = Node.PROCESS_MODE_PAUSABLE
	RenderingServer.global_shader_parameter_add("night_factor", RenderingServer.GLOBAL_VAR_TYPE_FLOAT, 0.0)
	RenderingServer.global_shader_parameter_add("wetness", RenderingServer.GLOBAL_VAR_TYPE_FLOAT, 0.0)

func register_world(p_sun: DirectionalLight3D, p_moon: DirectionalLight3D, p_env: WorldEnvironment, city_lights: Array) -> void:
	sun = p_sun
	moon = p_moon
	world_env = p_env
	_city_lights = city_lights

func _process(delta: float) -> void:
	if paused:
		return
	var hours_per_second := 24.0 / (DAY_LENGTH_MINUTES * 60.0)
	var prev := time_of_day
	time_of_day = fmod(time_of_day + delta * hours_per_second, 24.0)
	if time_of_day < prev:
		day_count += 1
		day_changed.emit(day_count)
	hour_changed.emit(time_of_day)
	_update_sky()

func day_fraction() -> float:
	return time_of_day / 24.0

func is_night() -> bool:
	return time_of_day < 6.0 or time_of_day >= 19.5

func sun_elevation() -> float:
	return sin((time_of_day - 6.0) / 12.0 * PI)

func _update_sky() -> void:
	if sun == null:
		return
	var elev := sun_elevation()
	var az := (time_of_day - 12.0) / 24.0 * TAU
	var elev_deg := elev * SUN_NOON_ELEVATION
	sun.rotation = Vector3(deg_to_rad(-elev_deg + 4.0), deg_to_rad(az), 0.0)
	var dayness := clampf(elev * 1.6, 0.0, 1.0)
	var golden := clampf(1.0 - absf(elev) * 3.0, 0.0, 1.0) * clampf(elev * 6.0 + 1.0, 0.0, 1.0)
	sun.light_energy = maxf(0.0, dayness) * 1.35
	sun.light_color = Color(1.0, 0.62 + 0.36 * (1.0 - golden), 0.42 + 0.56 * (1.0 - golden)).lerp(Color(1.0, 0.97, 0.92), dayness * 0.7)
	sun.visible = elev > -0.08
	moon.rotation = Vector3(deg_to_rad(elev * SUN_NOON_ELEVATION + 30.0), deg_to_rad(az + PI), 0.0)
	moon.light_energy = clampf(-elev * 0.45, 0.0, 0.4)
	moon.visible = elev < 0.1
	_night_factor = clampf(-elev * 2.2, 0.0, 1.0)
	RenderingServer.global_shader_parameter_set("night_factor", _night_factor)
	if world_env != null:
		var env: Environment = world_env.environment
		var sky_mat: ProceduralSkyMaterial = env.sky.sky_material
		sky_mat.sky_top_color = Color(0.06, 0.12, 0.28).lerp(Color(0.21, 0.46, 0.75), dayness)
		sky_mat.sky_horizon_color = Color(0.12, 0.14, 0.2).lerp(Color(0.66, 0.75, 0.85), dayness).lerp(Color(0.98, 0.55, 0.25), golden * 0.8)
		sky_mat.ground_bottom_color = Color(0.05, 0.06, 0.08).lerp(Color(0.2, 0.23, 0.25), dayness)
		sky_mat.ground_horizon_color = sky_mat.sky_horizon_color
		sky_mat.sun_angle_max = 30.0
		env.ambient_light_energy = 0.12 + dayness * 0.5 + moon.light_energy * 0.4
		env.ambient_light_color = Color(0.5, 0.6, 0.75).lerp(Color(0.65, 0.75, 0.95), dayness)
		env.ambient_light_sky_contribution = 0.4 + dayness * 0.4
	var lights_on := _night_factor > 0.35
	for light in _city_lights:
		if is_instance_valid(light):
			light.visible = lights_on

func to_state() -> Dictionary:
	return {"time_of_day": time_of_day, "day_count": day_count}

func from_state(state: Dictionary) -> void:
	time_of_day = float(state.get("time_of_day", 8.5))
	day_count = int(state.get("day_count", 1))
	_update_sky()

func advance_hours(h: float) -> void:
	time_of_day = fmod(time_of_day + h, 24.0)
	_update_sky()
