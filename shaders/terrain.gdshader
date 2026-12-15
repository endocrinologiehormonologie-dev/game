shader_type spatial;
render_mode cull_back;

global uniform float night_factor;
global uniform float wetness;

varying vec3 world_pos;
varying vec3 world_normal;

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
	world_normal = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
}

void fragment() {
	float h = world_pos.y;
	float slope = 1.0 - world_normal.y;
	float detail = vnoise(world_pos.xz * 0.35) * 0.5 + vnoise(world_pos.xz * 1.7) * 0.5;

	vec3 sand = vec3(0.78, 0.70, 0.52);
	vec3 grass = mix(vec3(0.24, 0.38, 0.16), vec3(0.32, 0.46, 0.19), detail);
	vec3 rock = mix(vec3(0.36, 0.34, 0.32), vec3(0.5, 0.48, 0.45), detail);
	vec3 snow = vec3(0.92, 0.94, 0.97);
	vec3 dirt = vec3(0.42, 0.33, 0.22);

	vec3 col = grass;
	float beach = 1.0 - smoothstep(1.6, 4.2, h + detail * 1.5);
	col = mix(col, sand, beach);
	float rocky = smoothstep(0.28, 0.55, slope);
	col = mix(col, rock, rocky);
	float high = smoothstep(58.0, 82.0, h);
	col = mix(col, snow, high * smoothstep(0.15, 0.05, slope));
	float dirt_patch = smoothstep(0.55, 0.75, vnoise(world_pos.xz * 0.05));
	col = mix(col, dirt, dirt_patch * 0.4 * (1.0 - beach));

	float dark = 1.0 - wetness * 0.35;
	ALBEDO = col * dark;
	ROUGHNESS = mix(0.95, 0.55, wetness);
	SPECULAR = 0.3;
}
