class_name TerrainGen
extends RefCounted

const SIZE := 1024.0
const GRID := 257
const CELL := SIZE / float(GRID - 1)
const SEA_LEVEL := 0.0

const CITY_CENTER := Vector2(-170, 240)
const CITY_RADIUS := 150.0
const HARBOR_CENTER := Vector2(-30, 370)
const HARBOR_RADIUS := 95.0
const OLD_TOWN_CENTER := Vector2(215, 140)
const OLD_TOWN_RADIUS := 105.0
const VILLAGE_CENTER := Vector2(340, -60)
const VILLAGE_RADIUS := 80.0
const QUARRY_CENTER := Vector2(40, -300)
const QUARRY_RADIUS := 72.0
const CITY_GATE := Vector2(-262, 240)
const MOUNTAIN_RELAY := Vector2(-70, -430)
const PLAYER_SPAWN := Vector3(-80, 0, 395)

static func roads() -> Array:
	return [
		{"points": PackedVector2Array([Vector2(-490, 310), Vector2(-380, 295), Vector2(-300, 275), Vector2(-262, 245), Vector2(-190, 235)]), "width": 9.0, "name": "coast_highway_west"},
		{"points": PackedVector2Array([Vector2(-190, 235), Vector2(-60, 265), Vector2(40, 260), Vector2(110, 225), Vector2(168, 210)]), "width": 9.0, "name": "east_boulevard"},
		{"points": PackedVector2Array([Vector2(168, 210), Vector2(200, 170), Vector2(215, 140)]), "width": 8.0, "name": "old_town_hill"},
		{"points": PackedVector2Array([Vector2(-190, 235), Vector2(-175, 160), Vector2(-170, 90), Vector2(-120, 10), Vector2(-60, -90), Vector2(-20, -180), Vector2(10, -250), Vector2(30, -300)]), "width": 9.0, "name": "north_road"},
		{"points": PackedVector2Array([Vector2(30, -300), Vector2(0, -350), Vector2(-40, -400), Vector2(-70, -430)]), "width": 8.0, "name": "relay_climb"},
		{"points": PackedVector2Array([Vector2(-110, 235), Vector2(-115, 300), Vector2(-90, 345), Vector2(-30, 368)]), "width": 8.0, "name": "harbor_spur"},
		{"points": PackedVector2Array([Vector2(-60, 265), Vector2(20, 190), Vector2(90, 90), Vector2(150, 10), Vector2(168, -18)]), "width": 8.0, "name": "east_road"},
		{"points": PackedVector2Array([Vector2(168, -18), Vector2(240, -35), Vector2(300, -50), Vector2(340, -60)]), "width": 8.0, "name": "village_road"},
		{"points": PackedVector2Array([Vector2(-250, 170), Vector2(-250, 290)]), "width": 7.0, "name": "city_ave_1"},
		{"points": PackedVector2Array([Vector2(-170, 160), Vector2(-170, 300)]), "width": 7.0, "name": "city_ave_2"},
		{"points": PackedVector2Array([Vector2(-100, 170), Vector2(-100, 290)]), "width": 7.0, "name": "city_ave_3"},
		{"points": PackedVector2Array([Vector2(-270, 200), Vector2(-90, 200)]), "width": 7.0, "name": "city_st_1"},
		{"points": PackedVector2Array([Vector2(-270, 265), Vector2(-90, 265)]), "width": 7.0, "name": "city_st_2"},
	]

static func river_points() -> PackedVector2Array:
	return PackedVector2Array([Vector2(60, -380), Vector2(100, -260), Vector2(150, -140), Vector2(170, -20), Vector2(150, 80), Vector2(185, 180), Vector2(240, 280), Vector2(290, 360), Vector2(310, 430)])

static func _hash2(x: int, y: int) -> float:
	var n := (x * 374761393 + y * 668265263) & 0x7FFFFFFF
	n = ((n ^ (n >> 13)) * 1274126177) & 0x7FFFFFFF
	return float((n ^ (n >> 16)) & 0x7FFFFFFF) / float(0x7FFFFFFF)

static func _quintic(t: float) -> float:
	return t * t * t * (t * (t * 6.0 - 15.0) + 10.0)

static func _value_noise(x: float, y: float) -> float:
	var xi := floori(x)
	var yi := floori(y)
	var xf := x - float(xi)
	var yf := y - float(yi)
	var u := _quintic(xf)
	var v := _quintic(yf)
	var a := _hash2(xi, yi)
	var b := _hash2(xi + 1, yi)
	var c := _hash2(xi, yi + 1)
	var d := _hash2(xi + 1, yi + 1)
	return lerpf(lerpf(a, b, u), lerpf(c, d, u), v)

static func fbm(x: float, y: float, octaves: int = 4, freq: float = 0.008) -> float:
	var sum := 0.0
	var amp := 1.0
	var norm := 0.0
	var f := freq
	for i in range(octaves):
		sum += _value_noise(x * f + 13.7 * i, y * f - 7.3 * i) * amp
		norm += amp
		amp *= 0.5
		f *= 2.05
	return sum / norm

static func road_info(x: float, z: float) -> Dictionary:
	var best_dist := 1e9
	var best_height := 0.0
	var width := 9.0
	for road in roads():
		var pts: PackedVector2Array = road["points"]
		var w: float = road["width"]
		for i in range(pts.size() - 1):
			var a := pts[i]
			var b := pts[i + 1]
			var ab := b - a
			var ap := Vector2(x, z) - a
			var t := clampf(ap.dot(ab) / maxf(ab.length_squared(), 0.0001), 0.0, 1.0)
			var closest := a + ab * t
			var d := Vector2(x, z).distance_to(closest)
			if d < best_dist:
				best_dist = d
				width = w
				best_height = _raw_height(closest.x, closest.y, true)
	return {"dist": best_dist, "width": width, "height": best_height}

static func height_at(x: float, z: float) -> float:
	for bridge in bridges():
		var c: Vector2 = bridge["center"]
		var ang := deg_to_rad(bridge["angle"])
		var rel := Vector2(x, z) - c
		var along := rel.dot(Vector2(cos(ang), sin(ang)))
		var across := rel.dot(Vector2(-sin(ang), cos(ang)))
		if absf(along) < bridge["length"] * 0.5 and absf(across) < bridge["width"] * 0.7:
			return _raw_height(x, z, false)
	var info := road_info(x, z)
	var h := _raw_height(x, z, false)
	var road_width: float = info["width"]
	var influence := clampf((road_width + 8.0 - info["dist"]) / 8.0, 0.0, 1.0)
	if influence > 0.0:
		var road_h: float = info["height"]
		h = lerpf(h, road_h, smoothstep(0.0, 1.0, influence) * 0.92)
	return h

static func _raw_height(x: float, z: float, for_road: bool) -> float:
	var h := 2.0 + fbm(x, z) * 7.0 - 2.0
	var mountain := smoothstep(-160.0, -430.0, z)
	var mdetail := fbm(x * 1.7, z * 1.7, 5, 0.006)
	h += mountain * (58.0 + mdetail * 60.0)
	var ridge := 1.0 - absf(fbm(x * 0.8 + 40.0, z * 0.8, 3, 0.004) * 2.0 - 1.0)
	h += mountain * ridge * 26.0
	var coast := smoothstep(320.0, 420.0, z)
	h = lerpf(h, -9.0, coast)
	h = lerpf(h, 2.6, smoothstep(300.0, 350.0, z) * (1.0 - coast))
	h = _flatten(h, x, z, CITY_CENTER, CITY_RADIUS, 4.0)
	h = _flatten(h, x, z, HARBOR_CENTER, HARBOR_RADIUS, 2.2)
	var old_town_dist := Vector2(x, z).distance_to(OLD_TOWN_CENTER)
	var hill := smoothstep(OLD_TOWN_RADIUS, 0.0, old_town_dist)
	h += hill * 24.0
	h = _flatten(h, x, z, OLD_TOWN_CENTER, 52.0, 31.0)
	h = _flatten(h, x, z, VILLAGE_CENTER, VILLAGE_RADIUS, 14.0)
	var quarry_dist := Vector2(x, z).distance_to(QUARRY_CENTER)
	h = lerpf(h, 7.0, smoothstep(QUARRY_RADIUS, QUARRY_RADIUS * 0.4, quarry_dist))
	if not for_road:
		var river_d := _polyline_distance(Vector2(x, z), river_points())
		if river_d < 22.0:
			var carve := smoothstep(22.0, 5.0, river_d)
			var target_bed := minf(h - 5.0, -1.2)
			h = lerpf(h, target_bed, carve)
	return h

static func bridges() -> Array:
	return [
		{"center": Vector2(168, -18), "angle": 90.0, "length": 40.0, "width": 10.0},
		{"center": Vector2(184, 190), "angle": 40.0, "length": 38.0, "width": 10.0},
	]

static func _flatten(h: float, x: float, z: float, center: Vector2, radius: float, plateau: float) -> float:
	var d := Vector2(x, z).distance_to(center)
	return lerpf(h, plateau, smoothstep(radius, radius * 0.55, d))

static func _polyline_distance(p: Vector2, pts: PackedVector2Array) -> float:
	var best := 1e9
	for i in range(pts.size() - 1):
		var a := pts[i]
		var b := pts[i + 1]
		var ab := b - a
		var t := clampf((p - a).dot(ab) / maxf(ab.length_squared(), 0.0001), 0.0, 1.0)
		best = minf(best, p.distance_to(a + ab * t))
	return best

static func is_water(x: float, z: float) -> bool:
	var h := height_at(x, z)
	if z > 360.0 and h < SEA_LEVEL:
		return true
	var river_d := _polyline_distance(Vector2(x, z), river_points())
	return river_d < 7.0 and h < 2.5 and z < 380.0

static func heights_grid() -> PackedFloat32Array:
	var data := PackedFloat32Array()
	data.resize(GRID * GRID)
	for iz in range(GRID):
		var z := -SIZE * 0.5 + float(iz) * CELL
		for ix in range(GRID):
			var x := -SIZE * 0.5 + float(ix) * CELL
			data[iz * GRID + ix] = height_at(x, z)
	return data

static func surface_kind(x: float, z: float) -> String:
	if is_water(x, z):
		return "water"
	var info := road_info(x, z)
	if info["dist"] < info["width"] * 0.55:
		return "road"
	var h := height_at(x, z)
	if z > 355.0 and h < 3.5:
		return "sand"
	if h > 55.0:
		return "rock"
	var city_d := Vector2(x, z).distance_to(CITY_CENTER)
	if city_d < CITY_RADIUS * 0.9 or Vector2(x, z).distance_to(OLD_TOWN_CENTER) < 60.0:
		return "concrete"
	return "grass"
