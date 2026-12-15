shader_type spatial;
render_mode cull_back;

global uniform float night_factor;

uniform vec4 wall_color: source_color = vec4(0.72, 0.68, 0.62, 1.0);
uniform vec4 roof_color: source_color = vec4(0.45, 0.3, 0.24, 1.0);
uniform float floors = 4.0;
uniform float columns = 5.0;
uniform float window_chance = 0.55;

varying vec3 local_pos;
varying vec3 local_normal;

float hash21(vec2 p) {
	p = fract(p * vec2(233.34, 851.73));
	p += dot(p, p + 23.45);
	return fract(p.x * p.y);
}

void vertex() {
	local_pos = VERTEX;
	local_normal = NORMAL;
}

void fragment() {
	vec3 n = normalize(local_normal);
	float roof_mask = step(0.7, abs(n.y));
	vec2 uv = vec2(local_pos.x, local_pos.y);
	if (abs(n.x) > 0.7) {
		uv = vec2(local_pos.z, local_pos.y);
	}
	float band_h = 3.0;
	float band_w = 2.4;
	vec2 cell = floor(uv / vec2(band_w, band_h));
	vec2 f = fract(uv / vec2(band_w, band_h));
	float is_window = step(0.18, f.x) * step(f.x, 0.82) * step(0.25, f.y) * step(f.y, 0.85);
	float ground_floor = step(uv.y, 2.8);
	is_window *= 1.0 - ground_floor;
	is_window *= 1.0 - roof_mask;
	float lit = step(1.0 - window_chance, hash21(cell * 7.31 + vec2(3.7, 9.1)));
	float lit_now = lit * night_factor;
	vec3 wall = wall_color.rgb * (0.85 + 0.3 * hash21(cell * 3.1));
	vec3 glass_day = vec3(0.15, 0.22, 0.28);
	vec3 glass_night = vec3(1.0, 0.85, 0.55) * (0.6 + 0.4 * hash21(cell * 11.7));
	vec3 base = mix(wall, mix(glass_day, glass_night, lit_now), is_window);
	ALBEDO = mix(base, roof_color.rgb, roof_mask);
	EMISSION = glass_night * is_window * lit_now * 0.85;
	ROUGHNESS = mix(mix(0.85, 0.25, is_window), 0.9, roof_mask);
}
