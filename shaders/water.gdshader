shader_type spatial;
render_mode blend_mix, cull_back, depth_draw_opaque;

global uniform float night_factor;
global uniform float wetness;

uniform vec4 shallow_color: source_color = vec4(0.15, 0.45, 0.5, 0.85);
uniform vec4 deep_color: source_color = vec4(0.02, 0.14, 0.24, 0.96);
uniform float wave_height = 0.22;

varying vec3 world_pos;

float hash21(vec2 p) {
	p = fract(p * vec2(233.34, 851.73));
	p += dot(p, p + 23.45);
	return fract(p.x * p.y);
}

float vnoise(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	vec2 u = f * f * (3.0 - 2.0 * f);
	float a = hash21(i);
	float b = hash21(i + vec2(1.0, 0.0));
	float c = hash21(i + vec2(0.0, 1.0));
	float d = hash21(i + vec2(1.0, 1.0));
	return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

void vertex() {
	world_pos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	float t = TIME * 0.7;
	float w = sin(world_pos.x * 0.12 + t) * 0.6 + sin(world_pos.z * 0.09 - t * 1.3) * 0.4;
	w += vnoise(world_pos.xz * 0.06 + vec2(t * 0.15, 0.0)) * 1.2 - 0.6;
	VERTEX.y += w * wave_height;
	vec3 n = NORMAL;
	n = normalize(vec3(n.x - cos(world_pos.x * 0.12 + t) * 0.08, n.y, n.z + cos(world_pos.z * 0.09 - t * 1.3) * 0.06));
	NORMAL = n;
}

void fragment() {
	float t = TIME * 0.5;
	float ripple = vnoise(world_pos.xz * 0.9 + vec2(t, t * 0.7));
	float fres = pow(1.0 - clamp(dot(normalize(NORMAL), VIEW), 0.0, 1.0), 3.0);
	vec3 col = mix(deep_color.rgb, shallow_color.rgb, ripple * 0.35 + 0.3);
	col = mix(col, vec3(0.75, 0.85, 0.95), fres * 0.7);
	col += (1.0 - night_factor) * 0.08;
	ALBEDO = col;
	ALPHA = mix(deep_color.a, 0.75, fres);
	ROUGHNESS = mix(0.12, 0.05, fres);
	METALLIC = 0.1;
	SPECULAR = 0.65;
}
