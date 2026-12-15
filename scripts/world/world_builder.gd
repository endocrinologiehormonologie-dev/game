class_name WorldBuilder
extends Node3D

signal build_progress(step: String)

var rng := RandomNumberGenerator.new()
var city_lights: Array = []
var _building_shader: Shader
var _terrain_mesh: ArrayMesh

func _init() -> void:
	rng.seed = 20240613
	_building_shader = load("res://shaders/building.gdshader")

func build() -> void:
	_apply_graphics_preset()
	Settings.setting_changed.connect(func(key: String, _v: Variant) -> void:
		if key == "graphics_preset":
			_apply_graphics_preset())
	_build_environment()
	_build_terrain()
	_build_water()
	_build_roads()
	_build_bridges()
	_build_city_gate()
	_build_city()
	_build_harbor()
	_build_old_town()
	_build_village()
	_build_forest_and_props()
	_build_quarry_bunker()
	_build_relay()
	_build_zones()
	_build_collectibles()
	_build_ambient_audio()
	build_progress.emit("world_ready")

func height(x: float, z: float) -> float:
	return TerrainGen.height_at(x, z)

func _ground_pos(x: float, z: float, lift: float = 0.0) -> Vector3:
	return Vector3(x, height(x, z) + lift, z)

func _apply_graphics_preset() -> void:
	var preset: String = Settings.graphics_preset
	get_viewport().msaa_3d = Viewport.MSAA_DISABLED if preset == "LOW" else (Viewport.MSAA_2X if preset == "MEDIUM" else Viewport.MSAA_4X)
	if get_viewport() != null:
		get_viewport().scaling_3d_scale = 0.85 if preset == "LOW" else 1.0

func _build_environment() -> void:
	var env := Environment.new()
	env.background_mode = Environment.BG_SKY
	var sky := Sky.new()
	var sky_mat := ProceduralSkyMaterial.new()
	sky_mat.sun_angle_max = 40.0
	sky.sky_material = sky_mat
	env.sky = sky
	env.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	env.tonemap_mode = Environment.TONE_MAPPER_ACES
	env.tonemap_exposure = 1.05
	env.glow_enabled = true
	env.glow_intensity = 0.5
	env.glow_bloom = 0.05
	env.ssao_enabled = true
	env.ssao_radius = 1.5
	env.ssr_enabled = Settings.graphics_preset == "ULTRA"
	env.volumetric_fog_enabled = true
	env.volumetric_fog_density = 0.006
	env.volumetric_fog_albedo = Color(0.75, 0.8, 0.9)
	env.volumetric_fog_emission = Color(0.15, 0.18, 0.25)
	env.volumetric_fog_emission_energy = 0.05
	env.adjustment_enabled = true
	env.adjustment_contrast = 1.04
	env.adjustment_saturation = 1.08
	var we := WorldEnvironment.new()
	we.name = "WorldEnv"
	we.environment = env
	add_child(we)

	var sun := DirectionalLight3D.new()
	sun.name = "Sun"
	sun.rotation_degrees = Vector3(-45, 30, 0)
	sun.light_energy = 1.3
	sun.shadow_enabled = Settings.graphics_preset != "LOW"
	sun.directional_shadow_max_distance = 220.0
	sun.shadow_bias = 0.04
	add_child(sun)

	var moon := DirectionalLight3D.new()
	moon.name = "Moon"
	moon.light_color = Color(0.55, 0.65, 0.9)
	moon.light_energy = 0.0
	moon.shadow_enabled = false
	add_child(moon)

	var lightning := DirectionalLight3D.new()
	lightning.name = "Lightning"
	lightning.light_color = Color(0.8, 0.85, 1.0)
	lightning.light_energy = 0.0
	lightning.shadow_enabled = false
	lightning.rotation_degrees = Vector3(-35, 100, 0)
	add_child(lightning)

	var rain := GPUParticles3D.new()
	rain.name = "Rain"
	rain.emitting = false
	rain.amount = 1200
	rain.lifetime = 1.4
	var pmat := ParticleProcessMaterial.new()
	pmat.emission_shape = ParticleProcessMaterial.EMISSION_SHAPE_BOX
	pmat.emission_box_extents = Vector3(28, 1, 28)
	pmat.direction = Vector3(0, -1, 0)
	pmat.spread = 3.0
	pmat.initial_velocity_min = 16.0
	pmat.initial_velocity_max = 26.0
	pmat.gravity = Vector3(0, -3, 0)
	pmat.scale_min = 0.5
	pmat.scale_max = 1.0
	rain.process_material = pmat
	var quad := QuadMesh.new()
	quad.size = Vector2(0.06, 0.9)
	var rmat := StandardMaterial3D.new()
	rmat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	rmat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	rmat.albedo_color = Color(0.7, 0.8, 0.95, 0.35)
	rmat.billboard_mode = BaseMaterial3D.BILLBOARD_PARTICLES
	quad.material = rmat
	rain.draw_pass_1 = quad
	rain.position = Vector3(0, 14, 0)
	add_child(rain)

	TimeSystem.register_world(sun, moon, we, city_lights)

func _build_terrain() -> void:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var grid := TerrainGen.GRID
	var cell := TerrainGen.CELL
	var half := TerrainGen.SIZE * 0.5
	for iz in range(grid - 1):
		for ix in range(grid - 1):
			var x0 := -half + ix * cell
			var z0 := -half + iz * cell
			var x1 := x0 + cell
			var z1 := z0 + cell
			var h00 := height(x0, z0)
			var h10 := height(x1, z0)
			var h01 := height(x0, z1)
			var h11 := height(x1, z1)
			_quad(st, Vector3(x0, h00, z0), Vector3(x0, h01, z1), Vector3(x1, h11, z1), Vector3(x1, h10, z0))
	var mesh := st.commit()
	_terrain_mesh = mesh
	var body := StaticBody3D.new()
	body.name = "TerrainBody"
	body.collision_layer = 1
	var cs := CollisionShape3D.new()
	var terrain_shape: ConcavePolygonShape3D = mesh.create_trimesh_shape()
	terrain_shape.backface_collision = true
	cs.shape = terrain_shape
	body.add_child(cs)
	add_child(body)

func _quad(st: SurfaceTool, a: Vector3, b: Vector3, c: Vector3, d: Vector3) -> void:
	var n1 := _tri_normal(a, b, c)
	st.set_normal(n1)
	st.add_vertex(a)
	st.set_normal(n1)
	st.add_vertex(b)
	st.set_normal(n1)
	st.add_vertex(c)
	var n2 := _tri_normal(a, c, d)
	st.set_normal(n2)
	st.add_vertex(a)
	st.set_normal(n2)
	st.add_vertex(c)
	st.set_normal(n2)
	st.add_vertex(d)

func _tri_normal(a: Vector3, b: Vector3, c: Vector3) -> Vector3:
	return (b - a).cross(c - a).normalized()

func _build_water() -> void:
	var plane := PlaneMesh.new()
	plane.size = Vector2(TerrainGen.SIZE + 400, TerrainGen.SIZE + 400)
	var mi := MeshInstance3D.new()
	mi.mesh = plane
	plane.material = load("res://shaders/water.gdshader")
	mi.name = "Sea"
	mi.position = Vector3(0, TerrainGen.SEA_LEVEL, 0)
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(mi)

func _build_roads() -> void:
	var asphalt := StandardMaterial3D.new()
	asphalt.albedo_color = Color(0.16, 0.16, 0.17)
	asphalt.roughness = 0.92
	var paint := StandardMaterial3D.new()
	paint.albedo_color = Color(0.85, 0.83, 0.7)
	paint.roughness = 0.8
	for road in TerrainGen.roads():
		var pts: PackedVector2Array = road["points"]
		var w: float = road["width"]
		var st := SurfaceTool.new()
		st.begin(Mesh.PRIMITIVE_TRIANGLES)
		var pst := SurfaceTool.new()
		pst.begin(Mesh.PRIMITIVE_TRIANGLES)
		for i in range(pts.size() - 1):
			var a := pts[i]
			var b := pts[i + 1]
			var seg := b - a
			var steps := maxi(2, int(seg.length() / 3.0))
			var dir := seg.normalized()
			var side := Vector2(-dir.y, dir.x)
			for s in range(steps):
				var t0 := float(s) / float(steps)
				var t1 := float(s + 1) / float(steps)
				var p0 := a + seg * t0
				var p1 := a + seg * t1
				var y0 := height(p0.x, p0.y) + 0.07
				var y1 := height(p1.x, p1.y) + 0.07
				var l0 := p0 + side * w * 0.5
				var r0 := p0 - side * w * 0.5
				var l1 := p1 + side * w * 0.5
				var r1 := p1 - side * w * 0.5
				_road_quad(st, l0, r0, r1, l1, y0, y1)
				if s % 2 == 0:
					var pl0 := p0 + side * 0.18
					var pr0 := p0 - side * 0.18
					var pl1 := p1 + side * 0.18
					var pr1 := p1 - side * 0.18
					_road_quad(pst, pl0, pr0, pr1, pl1, y0 + 0.01, y1 + 0.01)
		var mesh := st.commit()
		var mi := MeshInstance3D.new()
		mi.mesh = mesh
		mi.material_override = asphalt
		mi.name = "Road_" + str(road.get("name", "road"))
		add_child(mi)
		var pmesh := pst.commit()
		if pmesh.get_surface_count() > 0:
			var pmi := MeshInstance3D.new()
			pmi.mesh = pmesh
			pmi.material_override = paint
			pmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
			add_child(pmi)

func _road_quad(st: SurfaceTool, a: Vector2, b: Vector2, c: Vector2, d: Vector2, ya: float, yb: float) -> void:
	var v0 := Vector3(a.x, ya, a.y)
	var v1 := Vector3(b.x, ya, b.y)
	var v2 := Vector3(c.x, yb, c.y)
	var v3 := Vector3(d.x, yb, d.y)
	st.set_normal(Vector3.UP)
	st.add_vertex(v0)
	st.add_vertex(v1)
	st.add_vertex(v2)
	st.set_normal(Vector3.UP)
	st.add_vertex(v0)
	st.add_vertex(v2)
	st.add_vertex(v3)

func _build_bridges() -> void:
	var concrete := StandardMaterial3D.new()
	concrete.albedo_color = Color(0.55, 0.54, 0.52)
	concrete.roughness = 0.85
	var railing := StandardMaterial3D.new()
	railing.albedo_color = Color(0.35, 0.38, 0.4)
	railing.metallic = 0.6
	railing.roughness = 0.4
	for i in range(TerrainGen.bridges().size()):
		var b: Dictionary = TerrainGen.bridges()[i]
		var c: Vector2 = b["center"]
		var ang := deg_to_rad(b["angle"])
		var length: float = b["length"]
		var width: float = b["width"]
		var dir := Vector3(cos(ang), 0, sin(ang))
		var side := Vector3(-dir.z, 0, dir.x)
		var e0 := c - Vector2(dir.x, dir.z) * (length * 0.5 - 2.0)
		var e1 := c + Vector2(dir.x, dir.z) * (length * 0.5 - 2.0)
		var deck_y: float = maxf(height(e0.x, e0.y), height(e1.x, e1.y)) + 1.4
		var mid := Vector3(c.x, deck_y, c.y)
		var body := StaticBody3D.new()
		body.collision_layer = 1
		body.name = "Bridge%d" % i
		var deck := CollisionShape3D.new()
		var deck_shape := BoxShape3D.new()
		deck_shape.size = Vector3(length, 0.8, width)
		deck.shape = deck_shape
		deck.position = mid
		body.add_child(deck)
		var deck_vis := MeshInstance3D.new()
		var deck_mesh := BoxMesh.new()
		deck_mesh.size = Vector3(length, 0.8, width)
		deck_vis.mesh = deck_mesh
		deck_vis.material_override = concrete
		deck_vis.position = mid - Vector3(0, 0.4, 0)
		body.add_child(deck_vis)
		for s in [-1.0, 1.0]:
			var rail := MeshInstance3D.new()
			var rail_mesh := BoxMesh.new()
			rail_mesh.size = Vector3(length, 1.1, 0.25)
			rail.mesh = rail_mesh
			rail.material_override = railing
			rail.position = mid + side * (width * 0.5) + Vector3(0, 0.55, 0)
			rail.rotation.y = -ang
			body.add_child(rail)
			var rail_col := CollisionShape3D.new()
			var rail_shape := BoxShape3D.new()
			rail_shape.size = Vector3(length, 1.1, 0.25)
			rail_col.shape = rail_shape
			rail_col.position = rail.position
			rail_col.rotation.y = -ang
			body.add_child(rail_col)
		for p in range(2):
			var px: float = c.x - dir.x * length * 0.5 + dir.x * length * float(p)
			var pz: float = c.y - dir.z * length * 0.5 + dir.z * length * float(p)
			var ground_y := height(px, pz)
			if ground_y < deck_y - 2.0:
				var pillar := MeshInstance3D.new()
				var pil_mesh := BoxMesh.new()
				var ph := deck_y - ground_y
				pil_mesh.size = Vector3(1.4, ph, 1.4)
				pillar.mesh = pil_mesh
				pillar.material_override = concrete
				pillar.position = Vector3(px, ground_y + ph * 0.5, pz)
				body.add_child(pillar)
		add_child(body)

func _box(parent: Node, size: Vector3, pos: Vector3, mat: Material, rot_y: float = 0.0, collide: bool = true, name: String = "") -> Node3D:
	var mi := MeshInstance3D.new()
	var bm := BoxMesh.new()
	bm.size = size
	mi.mesh = bm
	mi.material_override = mat
	mi.position = pos
	if rot_y != 0.0:
		mi.rotation.y = rot_y
	if name != "":
		mi.name = name
	parent.add_child(mi)
	if collide:
		var body := StaticBody3D.new()
		body.collision_layer = 1
		var cs := CollisionShape3D.new()
		var shape := BoxShape3D.new()
		shape.size = size
		cs.shape = shape
		body.position = pos
		if rot_y != 0.0:
			body.rotation.y = rot_y
		body.add_child(cs)
		parent.add_child(body)
	return mi

func _building_material(wall: Color, floors: int, columns: int, window_chance: float = 0.55) -> ShaderMaterial:
	var mat := ShaderMaterial.new()
	mat.shader = _building_shader
	mat.set_shader_parameter("wall_color", wall)
	mat.set_shader_parameter("floors", float(floors))
	mat.set_shader_parameter("columns", float(columns))
	mat.set_shader_parameter("window_chance", window_chance)
	return mat

func _make_building(parent: Node, x: float, z: float, w: float, d: float, h: float, rot: float, wall: Color) -> void:
	var ground := height(x, z)
	var mat := _building_material(wall, maxi(1, int(h / 3.2)), maxi(2, int(w / 2.6)))
	var mesh_i := MeshInstance3D.new()
	var bm := BoxMesh.new()
	bm.size = Vector3(w, h, d)
	mesh_i.mesh = bm
	mesh_i.material_override = mat
	mesh_i.position = Vector3(x, ground + h * 0.5, z)
	mesh_i.rotation.y = rot
	parent.add_child(mesh_i)
	var body := StaticBody3D.new()
	body.collision_layer = 1
	var cs := CollisionShape3D.new()
	var shape := BoxShape3D.new()
	shape.size = Vector3(w, h, d)
	cs.shape = shape
	body.position = Vector3(x, ground + h * 0.5, z)
	body.rotation.y = rot
	body.add_child(cs)
	parent.add_child(body)

func _streetlight(parent: Node, x: float, z: float) -> void:
	var pole_mat := StandardMaterial3D.new()
	pole_mat.albedo_color = Color(0.3, 0.32, 0.34)
	pole_mat.metallic = 0.7
	var ground := height(x, z)
	var pole := _box(parent, Vector3(0.15, 5.2, 0.15), Vector3(x, ground + 2.6, z), pole_mat, 0.0, true)
	pole.name = "StreetPole"
	var lamp := OmniLight3D.new()
	lamp.position = Vector3(x, ground + 5.4, z)
	lamp.omni_range = 14.0
	lamp.light_energy = 2.6
	lamp.light_color = Color(1.0, 0.85, 0.6)
	lamp.shadow_enabled = false
	lamp.visible = false
	parent.add_child(lamp)
	city_lights.append(lamp)

func _build_city_gate() -> void:
	var gate := Node3D.new()
	gate.name = "CityGate"
	add_child(gate)
	var stone := StandardMaterial3D.new()
	stone.albedo_color = Color(0.6, 0.56, 0.5)
	stone.roughness = 0.9
	var gx := TerrainGen.CITY_GATE.x
	var gz := TerrainGen.CITY_GATE.y
	var g := height(gx, gz)
	_box(gate, Vector3(1.6, 9.0, 1.6), Vector3(gx - 6, g + 4.5, gz), stone)
	_box(gate, Vector3(1.6, 9.0, 1.6), Vector3(gx + 6, g + 4.5, gz), stone)
	_box(gate, Vector3(14.5, 1.8, 2.0), Vector3(gx, g + 9.4, gz), stone)
	var label := Label3D.new()
	label.text = "AURORA CITY"
	label.font_size = 96
	label.pixel_size = 0.006
	label.position = Vector3(gx, g + 11.2, gz)
	label.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	label.modulate = Color(0.95, 0.93, 0.85)
	gate.add_child(label)

func _build_city() -> void:
	var city := Node3D.new()
	city.name = "City"
	add_child(city)
	var blocks: Array = [
		[Vector2(-212, 185), 58, 26], [Vector2(-138, 185), 54, 26], [Vector2(-212, 232), 58, 30],
		[Vector2(-138, 232), 54, 30], [Vector2(-212, 282), 58, 24], [Vector2(-138, 282), 54, 24],
		[Vector2(-66, 232), 46, 26],
	]
	var palette: Array = [Color(0.75, 0.7, 0.62), Color(0.68, 0.66, 0.64), Color(0.78, 0.72, 0.58),
		Color(0.62, 0.68, 0.7), Color(0.72, 0.62, 0.55), Color(0.66, 0.7, 0.62)]
	for b in blocks:
		var center: Vector2 = b[0]
		var bw: float = b[1]
		var bd: float = b[2]
		var count := rng.randi_range(2, 3)
		for i in range(count):
			var w := rng.randf_range(bw * 0.3, bw * 0.42)
			var d := rng.randf_range(bd * 0.3, bd * 0.42)
			var h := rng.randf_range(9.0, 26.0)
			var ox := rng.randf_range(-bw * 0.22, bw * 0.22)
			var oz := rng.randf_range(-bd * 0.22, bd * 0.22)
			_make_building(city, center.x + ox, center.y + oz, w, d, h, rng.randf_range(-0.08, 0.08), palette[rng.randi() % palette.size()])
	for ax in [-250.0, -170.0, -100.0]:
		for z in range(180, 300, 26):
			_streetlight(city, ax, float(z))
	_streetlight(city, -212, 200)
	_streetlight(city, -138, 265)
	_streetlight(city, -100, 200)
	var park := _ground_pos(-212, 232)
	var tree_count := 6
	for i in range(tree_count):
		var tx := -212.0 + rng.randf_range(-16, 16)
		var tz := 232.0 + rng.randf_range(-9, 9)
		_place_tree(city, Vector3(tx, height(tx, tz), tz), rng.randf_range(0.8, 1.2), true)

func _build_harbor() -> void:
	var harbor := Node3D.new()
	harbor.name = "Harbor"
	add_child(harbor)
	var wood := StandardMaterial3D.new()
	wood.albedo_color = Color(0.45, 0.33, 0.22)
	wood.roughness = 0.9
	var metal := StandardMaterial3D.new()
	metal.albedo_color = Color(0.55, 0.4, 0.2)
	metal.metallic = 0.7
	metal.roughness = 0.5
	var container_colors: Array = [Color(0.7, 0.3, 0.2), Color(0.2, 0.45, 0.65), Color(0.75, 0.65, 0.2), Color(0.3, 0.55, 0.3)]
	for di in range(3):
		var dx := -90.0 + di * 42.0
		_box(harbor, Vector3(7, 0.5, 46), Vector3(dx, 1.7, 402), wood, 0.0, true)
		for p in range(4):
			var pz := 384.0 + p * 12.0
			_box(harbor, Vector3(0.5, 4.5, 0.5), Vector3(dx - 3, 0.4, pz), wood, 0.0, false)
			_box(harbor, Vector3(0.5, 4.5, 0.5), Vector3(dx + 3, 0.4, pz), wood, 0.0, false)
		_box(harbor, Vector3(6, 0.3, 8), Vector3(dx, 2.1, 428), wood, 0.0, false)
	for ci in range(6):
		var cx := -55.0 + rng.randf_range(-14, 14)
		var cz := 352.0 + rng.randf_range(-10, 10)
		for stack in range(rng.randi_range(1, 3)):
			var cmat := StandardMaterial3D.new()
			cmat.albedo_color = container_colors[rng.randi() % container_colors.size()]
			cmat.roughness = 0.6
			_box(harbor, Vector3(6, 2.6, 2.6), Vector3(cx, height(cx, cz) + 1.3 + stack * 2.7, cz), cmat, rng.randf_range(-0.05, 0.05), true)
	_make_building(harbor, -130, 355, 24, 14, 8, 0.1, Color(0.6, 0.6, 0.58))
	_make_building(harbor, 20, 350, 26, 16, 9, -0.15, Color(0.58, 0.6, 0.62))
	var crane_base := Vector2(-20, 392)
	var crane_h := height(crane_base.x, crane_base.y)
	_box(harbor, Vector3(2, 14, 2), Vector3(crane_base.x, crane_h + 7, crane_base.y), metal, 0.0, true)
	_box(harbor, Vector3(22, 1.2, 1.6), Vector3(crane_base.x, crane_h + 14, crane_base.y - 6), metal, 0.4, false)
	var office := Node3D.new()
	office.name = "HarborOffice"
	add_child(office)
	var ox := -110.0
	var oz := 352.0
	var og := height(ox, oz)
	_make_building(office, ox, oz, 10, 8, 5.5, 0.0, Color(0.62, 0.55, 0.42))
	var office_interact := Interactable.new()
	office_interact.setup("harbor_office", "Search the harbor office")
	office_interact.position = Vector3(ox, og, oz + 5.2)
	office_interact.on_interact = func() -> void:
		GameManager.hud.call("push_notification", "Dusty ledgers, a dead radio, and a map of the mountain relay.")
	office_interact.add_child(_interact_glow())
	office.add_child(office_interact)
	for gi in range(3):
		var gx := -62.0 + gi * 30.0
		var gz := 348.0
		var gpos := _ground_pos(gx, gz)
		var gen := Interactable.new()
		gen.setup("generator_%d" % (gi + 1), "Restart generator %d" % (gi + 1))
		gen.position = gpos
		var gen_body := _box(gen, Vector3(2.4, 2.0, 1.8), Vector3(0, 1.0, 0), metal, 0.0, true)
		gen_body.name = "GenCore"
		var fan := MeshInstance3D.new()
		var fan_mesh := BoxMesh.new()
		fan_mesh.size = Vector3(1.6, 0.1, 0.3)
		fan.mesh = fan_mesh
		fan.material_override = metal
		fan.position = Vector3(0, 2.3, 0)
		gen.add_child(fan)
		var gen_light := OmniLight3D.new()
		gen_light.light_color = Color(0.5, 1.0, 0.6)
		gen_light.omni_range = 9.0
		gen_light.light_energy = 0.0
		gen_light.position = Vector3(0, 2.6, 0)
		gen.add_child(gen_light)
		gen.on_interact = func() -> void:
			gen_light.light_energy = 2.2
			city_lights.append(gen_light)
			TimeSystem._city_lights = city_lights
			GameManager.hud.call("push_notification", "Generator %d online. The grid hums back to life." % (gi + 1))
			AudioManager.play_ui("pickup", -6.0)
		gen.add_child(_interact_glow())
		harbor.add_child(gen)
	var lighthouse_x := 95.0
	var lighthouse_z := 400.0
	var lbase := height(lighthouse_x, lighthouse_z)
	var tower := CylinderMesh.new()
	tower.top_radius = 1.6
	tower.bottom_radius = 2.6
	tower.height = 20.0
	var tower_mat := StandardMaterial3D.new()
	tower_mat.albedo_color = Color(0.85, 0.82, 0.75)
	var lmi := MeshInstance3D.new()
	lmi.mesh = tower
	lmi.material_override = tower_mat
	lmi.position = Vector3(lighthouse_x, lbase + 10, lighthouse_z)
	add_child(lmi)
	var lbody := StaticBody3D.new()
	lbody.collision_layer = 1
	var lcs := CollisionShape3D.new()
	var lshape := CylinderShape3D.new()
	lshape.radius = 2.4
	lshape.height = 20.0
	lcs.shape = lshape
	lbody.position = lmi.position
	lbody.add_child(lcs)
	add_child(lbody)
	var beacon := OmniLight3D.new()
	beacon.light_color = Color(1.0, 0.95, 0.7)
	beacon.omni_range = 40.0
	beacon.light_energy = 3.0
	beacon.position = Vector3(lighthouse_x, lbase + 21, lighthouse_z)
	beacon.visible = false
	add_child(beacon)
	city_lights.append(beacon)
	var boat := Node3D.new()
	boat.name = "FishingBoat"
	add_child(boat)
	var hull_mat := StandardMaterial3D.new()
	hull_mat.albedo_color = Color(0.75, 0.72, 0.68)
	boat.position = Vector3(-40, 0.4, 430)
	_box(boat, Vector3(5, 2, 12), Vector3(0, 1, 0), hull_mat, 0.0, false)
	_box(boat, Vector3(3, 2, 4), Vector3(0, 2.5, -2), hull_mat, 0.0, false)
	_box(boat, Vector3(0.4, 6, 0.4), Vector3(0, 5, 3), metal, 0.0, false)

func _interact_glow() -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	var mesh := CylinderMesh.new()
	mesh.top_radius = 0.6
	mesh.bottom_radius = 0.6
	mesh.height = 0.1
	var mat := StandardMaterial3D.new()
	mat.albedo_color = Color(1.0, 0.9, 0.4, 0.7)
	mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mesh.material = mat
	mi.mesh = mesh
	mi.position.y = 0.06
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	return mi

func _place_tree(parent: Node, pos: Vector3, scale_f: float, with_collision: bool) -> void:
	var mi := MeshInstance3D.new()
	mi.mesh = _tree_mesh()
	mi.position = pos
	mi.scale = Vector3(scale_f, scale_f * rng.randf_range(0.85, 1.2), scale_f)
	mi.rotation.y = rng.randf() * TAU
	parent.add_child(mi)
	if with_collision:
		var body := StaticBody3D.new()
		body.collision_layer = 1
		var cs := CollisionShape3D.new()
		var shape := CylinderShape3D.new()
		shape.radius = 0.45
		shape.height = 7.0
		cs.shape = shape
		cs.position = Vector3(0, 3.5, 0)
		body.position = pos
		body.add_child(cs)
		parent.add_child(body)

var _cached_tree_mesh: ArrayMesh = null

func _tree_mesh() -> ArrayMesh:
	if _cached_tree_mesh != null:
		return _cached_tree_mesh
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var trunk_mat := StandardMaterial3D.new()
	trunk_mat.albedo_color = Color(0.3, 0.22, 0.14)
	var cyl := CylinderMesh.new()
	cyl.top_radius = 0.22
	cyl.bottom_radius = 0.35
	cyl.height = 3.4
	cyl.radial_segments = 6
	cyl.rings = 1
	_append_mesh(st, cyl, Transform3D(Basis(), Vector3(0, 1.7, 0)), trunk_mat)
	var leaf_mat := StandardMaterial3D.new()
	leaf_mat.albedo_color = Color(0.18, 0.34, 0.13)
	var cone1 := CylinderMesh.new()
	cone1.top_radius = 0.1
	cone1.bottom_radius = 2.1
	cone1.height = 3.2
	cone1.radial_segments = 7
	_append_mesh(st, cone1, Transform3D(Basis(), Vector3(0, 4.2, 0)), leaf_mat)
	var cone2 := CylinderMesh.new()
	cone2.top_radius = 0.05
	cone2.bottom_radius = 1.5
	cone2.height = 2.6
	cone2.radial_segments = 7
	_append_mesh(st, cone2, Transform3D(Basis(), Vector3(0, 6.0, 0)), leaf_mat)
	_cached_tree_mesh = st.commit()
	return _cached_tree_mesh

func _append_mesh(st: SurfaceTool, primitive_mesh: PrimitiveMesh, xform: Transform3D, mat: Material) -> void:
	var arrays: Array = primitive_mesh.get_mesh_arrays()
	var verts: PackedVector3Array = arrays[Mesh.ARRAY_VERTEX]
	var normals: PackedVector3Array = arrays[Mesh.ARRAY_NORMAL]
	var indices: PackedInt32Array = arrays[Mesh.ARRAY_INDEX]
	primitive_mesh.surface_set_material(0, mat)
	for idx in indices:
		st.set_normal((xform.basis * normals[idx]).normalized())
		st.add_vertex(xform * verts[idx])

func _build_old_town() -> void:
	var town := Node3D.new()
	town.name = "OldTown"
	add_child(town)
	var cx := TerrainGen.OLD_TOWN_CENTER.x
	var cz := TerrainGen.OLD_TOWN_CENTER.y
	var warm: Array = [Color(0.8, 0.68, 0.52), Color(0.76, 0.6, 0.45), Color(0.7, 0.66, 0.55)]
	for i in range(12):
		var ang := TAU * float(i) / 12.0
		var hx := cx + cos(ang) * 34.0
		var hz := cz + sin(ang) * 34.0
		_make_building(town, hx, hz, rng.randf_range(6, 9), rng.randf_range(6, 9), rng.randf_range(5.5, 8.0), ang + PI * 0.5, warm[i % warm.size()])
	var tower_x := cx
	var tower_z := cz + 6.0
	var tower_g := height(tower_x, tower_z)
	var tower_mat := StandardMaterial3D.new()
	tower_mat.albedo_color = Color(0.72, 0.6, 0.45)
	var tower_body := StaticBody3D.new()
	tower_body.collision_layer = 1
	var tcs := CollisionShape3D.new()
	var tshape := BoxShape3D.new()
	tshape.size = Vector3(7, 22, 7)
	tcs.shape = tshape
	tower_body.position = Vector3(tower_x, tower_g + 11, tower_z)
	tower_body.add_child(tcs)
	add_child(tower_body)
	var tmi := MeshInstance3D.new()
	var tbox := BoxMesh.new()
	tbox.size = Vector3(7, 22, 7)
	tmi.mesh = tbox
	tmi.material_override = tower_mat
	tmi.position = tower_body.position
	add_child(tmi)
	var roof := MeshInstance3D.new()
	var cone := CylinderMesh.new()
	cone.top_radius = 0.4
	cone.bottom_radius = 5.4
	cone.height = 5.0
	roof.mesh = cone
	roof.material_override = StandardMaterial3D.new()
	(roof.material_override as StandardMaterial3D).albedo_color = Color(0.4, 0.25, 0.2)
	roof.position = Vector3(tower_x, tower_g + 24.5, tower_z)
	add_child(roof)
	var bell := OmniLight3D.new()
	bell.light_color = Color(1.0, 0.9, 0.6)
	bell.omni_range = 18.0
	bell.light_energy = 2.0
	bell.position = Vector3(tower_x, tower_g + 20, tower_z)
	bell.visible = false
	add_child(bell)
	city_lights.append(bell)

	var archive := Node3D.new()
	archive.name = "Archive"
	add_child(archive)
	var ax := cx - 14.0
	var az := cz + 14.0
	var ag := height(ax, az)
	var stone := StandardMaterial3D.new()
	stone.albedo_color = Color(0.5, 0.48, 0.44)
	stone.roughness = 0.95
	var door_node := Node3D.new()
	door_node.name = "ArchiveDoor"
	var door_mesh := MeshInstance3D.new()
	var door_box := BoxMesh.new()
	door_box.size = Vector3(0.4, 3.2, 2.6)
	door_mesh.mesh = door_box
	var door_mat := StandardMaterial3D.new()
	door_mat.albedo_color = Color(0.35, 0.25, 0.15)
	door_mat.metallic = 0.4
	door_mesh.material_override = door_mat
	door_node.add_child(door_mesh)
	var door_body := StaticBody3D.new()
	door_body.collision_layer = 1
	var dcs := CollisionShape3D.new()
	var dshape := BoxShape3D.new()
	dshape.size = Vector3(0.4, 3.2, 2.6)
	dcs.shape = dshape
	door_body.add_child(dcs)
	door_node.add_child(door_body)
	door_node.position = Vector3(ax, ag + 1.6, az + 4.0)
	archive.add_child(door_node)
	for wall_def in [[Vector3(0, 1.6, -3.5), Vector3(11, 3.2, 0.5)], [Vector3(-5.5, 1.6, 0), Vector3(0.5, 3.2, 7.5)], [Vector3(5.5, 1.6, 0), Vector3(0.5, 3.2, 7.5)], [Vector3(-2.5, 1.6, 3.5), Vector3(6, 3.2, 0.5)], [Vector3(3.5, 1.6, 3.5), Vector3(4, 3.2, 0.5)]]:
		var wd: Array = wall_def
		_box(archive, wd[1], Vector3(ax, ag, az) + (wd[0] as Vector3), stone, 0.0, true)
	var archive_roof := _box(archive, Vector3(11.5, 0.5, 8), Vector3(ax, ag + 3.4, az), stone, 0.0, false)
	archive_roof.name = "ArchiveRoof"
	var archive_lamp := OmniLight3D.new()
	archive_lamp.omni_range = 8.0
	archive_lamp.light_energy = 0.0
	archive_lamp.light_color = Color(1.0, 0.85, 0.55)
	archive_lamp.position = Vector3(ax, ag + 2.6, az)
	archive.add_child(archive_lamp)
	var door_interact := Interactable.new()
	door_interact.setup("archive_door", "Unlock the archive (requires Archive Key)")
	door_interact.position = Vector3(ax, ag, az + 5.4)
	door_interact.on_interact = func() -> void:
		if not InventorySystem.has_item("archive_key"):
			GameManager.hud.call("push_notification", "Locked tight. The raiders must have the key.")
			door_interact.used = false
			return
		InventorySystem.remove("archive_key")
		door_node.visible = false
		door_body.get_child(0).set_deferred("disabled", true)
		archive_lamp.light_energy = 1.6
		GameManager.hud.call("push_notification", "The archive grinds open. Stale air and paper dust.")
	archive.add_child(door_interact)
	door_interact.add_child(_interact_glow())

	var shelf := Node3D.new()
	shelf.position = Vector3(ax + 3, ag, az - 2)
	archive.add_child(shelf)
	_box(shelf, Vector3(3, 2.4, 0.6), Vector3(0, 1.2, 0), stone, 0.0, false)
	var ledger := Collectible.new()
	ledger.setup("the_ledger", 900, _collectible_visual("the_ledger"), "The Ledger")
	ledger.position = Vector3(ax + 3, ag + 1.6, az - 2)
	add_child(ledger)

	var camp := Node3D.new()
	camp.name = "RaiderCamp"
	add_child(camp)
	var camp_x := cx + 4.0
	var camp_z := cz - 26.0
	var camp_g := height(camp_x, camp_z)
	var fire := MeshInstance3D.new()
	var fire_mesh := CylinderMesh.new()
	fire_mesh.top_radius = 0.7
	fire_mesh.bottom_radius = 1.0
	fire_mesh.height = 0.5
	fire.mesh = fire_mesh
	var fire_mat := StandardMaterial3D.new()
	fire_mat.albedo_color = Color(1.0, 0.45, 0.1)
	fire_mat.emission_enabled = true
	fire_mat.emission = Color(1.0, 0.4, 0.05)
	fire_mat.emission_energy_multiplier = 2.5
	fire.mesh.material = fire_mat
	fire.position = Vector3(camp_x, camp_g + 0.3, camp_z)
	camp.add_child(fire)
	var fire_light := OmniLight3D.new()
	fire_light.light_color = Color(1.0, 0.5, 0.15)
	fire_light.omni_range = 12.0
	fire_light.light_energy = 2.2
	fire_light.position = Vector3(camp_x, camp_g + 1.5, camp_z)
	camp.add_child(fire_light)
	for t in range(3):
		var tangle := TAU * float(t) / 3.0
		var tx := camp_x + cos(tangle) * 5.0
		var tz := camp_z + sin(tangle) * 5.0
		var tent := MeshInstance3D.new()
		var tent_mesh := PrismMesh.new()
		tent_mesh.size = Vector3(3, 2.2, 3)
		tent.mesh = tent_mesh
		var tent_mat := StandardMaterial3D.new()
		tent_mat.albedo_color = Color(0.35, 0.3, 0.25)
		tent.mesh.material = tent_mat
		tent.position = Vector3(tx, height(tx, tz) + 1.1, tz)
		tent.rotation.y = -tangle
		camp.add_child(tent)
		var tcol := StaticBody3D.new()
		tcol.collision_layer = 1
		var tcs2 := CollisionShape3D.new()
		var tshape2 := BoxShape3D.new()
		tshape2.size = Vector3(2.6, 2.0, 2.6)
		tcs2.shape = tshape2
		tcol.position = tent.position - Vector3(0, 0.1, 0)
		camp.add_child(tcol)
	var chest := Interactable.new()
	chest.setup("camp_chest", "Open the raider chest")
	chest.position = Vector3(camp_x + 2.5, height(camp_x + 2.5, camp_z - 2), camp_z - 2)
	_box(chest, Vector3(1.4, 0.9, 0.9), Vector3(0, 0.45, 0), StandardMaterial3D.new(), 0.0, true)
	(chest.get_child(0) as MeshInstance3D).material_override = _wood_mat()
	chest.on_interact = func() -> void:
		InventorySystem.add("archive_key")
		GameManager.hud.call("push_notification", "Found: Archive Key")
	AudioManager.play_ui
	chest.add_child(_interact_glow())
	camp.add_child(chest)
	_make_building(town, cx + 22, cz - 34, 8, 7, 6.0, 0.3, Color(0.55, 0.5, 0.42))

	var merchant := Node3D.new()
	merchant.name = "MerchantStall"
	add_child(merchant)
	var mx := cx + 12.0
	var mz := cz + 18.0
	var mg := height(mx, mz)
	_box(merchant, Vector3(3.4, 0.2, 1.6), Vector3(mx, mg + 1.0, mz), _wood_mat(), 0.4, true)
	_box(merchant, Vector3(0.15, 1.0, 0.15), Vector3(mx - 1.5, mg + 0.5, mz - 0.7), _wood_mat(), 0.4, false)
	_box(merchant, Vector3(0.15, 1.0, 0.15), Vector3(mx + 1.5, mg + 0.5, mz + 0.7), _wood_mat(), 0.4, false)
	_box(merchant, Vector3(4, 0.12, 2.4), Vector3(mx, mg + 2.3, mz), StandardMaterial3D.new(), 0.4, false)

func _wood_mat() -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = Color(0.45, 0.33, 0.22)
	m.roughness = 0.9
	return m

func _build_village() -> void:
	var village := Node3D.new()
	village.name = "AbandonedVillage"
	add_child(village)
	var cx := TerrainGen.VILLAGE_CENTER.x
	var cz := TerrainGen.VILLAGE_CENTER.y
	var ruin_mat := StandardMaterial3D.new()
	ruin_mat.albedo_color = Color(0.52, 0.48, 0.42)
	ruin_mat.roughness = 0.98
	for i in range(8):
		var ang := TAU * float(i) / 8.0 + 0.3
		var hx := cx + cos(ang) * rng.randf_range(18, 34)
		var hz := cz + sin(ang) * rng.randf_range(18, 34)
		var hg := height(hx, hz)
		var w := rng.randf_range(5, 8)
		var d := rng.randf_range(5, 8)
		_box(village, Vector3(w, 2.6, 0.4), Vector3(hx, hg + 1.3, hz - d * 0.5), ruin_mat, 0.0, true)
		_box(village, Vector3(w * 0.6, 2.0, 0.4), Vector3(hx + w * 0.2, hg + 1.0, hz + d * 0.5), ruin_mat, 0.0, true)
		_box(village, Vector3(0.4, 2.6, d), Vector3(hx - w * 0.5, hg + 1.3, hz), ruin_mat, 0.0, true)
		_box(village, Vector3(w * 0.3, 4.0, d * 0.3), Vector3(hx + w * 0.4, hg + 2.0, hz - d * 0.4), ruin_mat, 0.0, true)
		for r in range(3):
			var rx := hx + rng.randf_range(-4, 4)
			var rz := hz + rng.randf_range(-4, 4)
			_box(village, Vector3(rng.randf_range(0.5, 1.4), 0.3, rng.randf_range(0.5, 1.4)), Vector3(rx, height(rx, rz) + 0.15, rz), ruin_mat, rng.randf() * TAU, false)
	var sign := Label3D.new()
	sign.text = "VOSKHOD  pop. 214 — EVACUATED"
	sign.font_size = 40
	sign.pixel_size = 0.008
	sign.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	sign.modulate = Color(0.8, 0.75, 0.65)
	var sp := _ground_pos(cx, cz + 42)
	sign.position = sp + Vector3(0, 2.2, 0)
	village.add_child(sign)
	_box(village, Vector3(0.2, 2.2, 0.2), sp, _wood_mat(), 0.0, false)

func _build_forest_and_props() -> void:
	var props := Node3D.new()
	props.name = "Forest"
	add_child(props)
	var placed: Array = []
	var attempts := 0
	var tree_index := 0
	while placed.size() < 1400 and attempts < 6000:
		attempts += 1
		var x: float
		var z: float
		if attempts % 3 == 0:
			x = rng.randf_range(-480, 480)
			z = rng.randf_range(-480, 300)
		else:
			x = rng.randf_range(-520, -180)
			z = rng.randf_range(-220, 180)
		if TerrainGen.is_water(x, z):
			continue
		var info: Dictionary = TerrainGen.road_info(x, z)
		if info["dist"] < info["width"] + 4.0:
			continue
		if Vector2(x, z).distance_to(TerrainGen.CITY_CENTER) < TerrainGen.CITY_RADIUS * 0.8:
			continue
		if Vector2(x, z).distance_to(TerrainGen.OLD_TOWN_CENTER) < 70.0:
			continue
		if Vector2(x, z).distance_to(TerrainGen.VILLAGE_CENTER) < 55.0:
			continue
		if Vector2(x, z).distance_to(TerrainGen.QUARRY_CENTER) < 90.0:
			continue
		if Vector2(x, z).distance_to(TerrainGen.MOUNTAIN_RELAY) < 40.0:
			continue
		if height(x, z) > 62.0:
			continue
		placed.append(Vector3(x, height(x, z), z))
	var trunk_count := 0
	for pos in placed:
		var near_road: bool = TerrainGen.road_info(pos.x, pos.z)["dist"] < 22.0
		var with_collision := near_road and trunk_count < 220
		if with_collision:
			trunk_count += 1
		_place_tree(props, pos, rng.randf_range(0.7, 1.35), with_collision)
		tree_index += 1
	var grass_mesh := _grass_mesh()
	var gm := MultiMesh.new()
	gm.transform_format = MultiMesh.TRANSFORM_3D
	gm.mesh = grass_mesh
	var grass_positions := 0
	var grass_target := 2600
	var gattempts := 0
	while grass_positions < grass_target and gattempts < 12000:
		gattempts += 1
		var x := rng.randf_range(-460, 460)
		var z := rng.randf_range(-380, 360)
		if TerrainGen.surface_kind(x, z) != "grass":
			continue
		gm.set_instance_transform(grass_positions, Transform3D(Basis().rotated(Vector3.UP, rng.randf() * TAU), Vector3(x, height(x, z), z)))
		grass_positions += 1
	gm.instance_count = grass_positions
	var gmi := MultiMeshInstance3D.new()
	gmi.multimesh = gm
	gmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	props.add_child(gmi)
	var rock_mat := StandardMaterial3D.new()
	rock_mat.albedo_color = Color(0.42, 0.42, 0.44)
	rock_mat.roughness = 0.95
	var rm := MultiMesh.new()
	rm.transform_format = MultiMesh.TRANSFORM_3D
	var rock_mesh := SphereMesh.new()
	rock_mesh.radius = 1.0
	rock_mesh.height = 1.6
	rock_mesh.radial_segments = 6
	rock_mesh.rings = 4
	rm.mesh = rock_mesh
	var rock_count := 240
	rm.instance_count = rock_count
	for i in range(rock_count):
		var x := rng.randf_range(-500, 500)
		var z := rng.randf_range(-500, 400)
		var s := rng.randf_range(0.5, 2.6)
		var basis := Basis().rotated(Vector3(rng.randf(), 0, rng.randf()).normalized(), rng.randf() * TAU).scaled(Vector3(s, s * 0.7, s))
		rm.set_instance_transform(i, Transform3D(basis, Vector3(x, height(x, z) + s * 0.2, z)))
	var rmi := MultiMeshInstance3D.new()
	rmi.multimesh = rm
	rmi.material_override = rock_mat
	props.add_child(rmi)

func _grass_mesh() -> ArrayMesh:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var mat := StandardMaterial3D.new()
	mat.albedo_color = Color(0.32, 0.46, 0.2)
	mat.cull_mode = BaseMaterial3D.CULL_DISABLED
	mat.roughness = 1.0
	var quad_h := 0.55
	for rot in [0.0, PI * 0.5]:
		var c := cos(rot)
		var s := sin(rot)
		var w := 0.28
		var a := Vector3(-w * c, 0, -w * s)
		var b := Vector3(w * c, 0, w * s)
		var n := Vector3(-s, 0, c)
		st.set_normal(n)
		st.add_vertex(a)
		st.set_normal(n)
		st.add_vertex(b)
		st.set_normal(n)
		st.add_vertex(b + Vector3(0, quad_h, 0))
		st.set_normal(n)
		st.add_vertex(a + Vector3(0, quad_h, 0))
		st.set_normal(n)
		st.add_vertex(a)
		st.set_normal(n)
		st.add_vertex(b + Vector3(0, quad_h, 0))
		st.set_normal(n)
		st.add_vertex(a + Vector3(0, quad_h, 0))
	var mesh := st.commit()
	mesh.surface_set_material(0, mat)
	return mesh

func _build_quarry_bunker() -> void:
	var bunker := Node3D.new()
	bunker.name = "QuarryBunker"
	add_child(bunker)
	var cx := TerrainGen.QUARRY_CENTER.x
	var cz := TerrainGen.QUARRY_CENTER.y
	var fg := height(cx, cz)
	var concrete := StandardMaterial3D.new()
	concrete.albedo_color = Color(0.42, 0.44, 0.42)
	concrete.roughness = 0.92
	_box(bunker, Vector3(24, 0.6, 16), Vector3(cx, fg + 0.3, cz), concrete, 0.0, false)
	for wall_def in [[Vector3(0, 2.6, -7.7), Vector3(24, 5, 0.6)], [Vector3(-11.7, 2.6, 0), Vector3(0.6, 5, 16)], [Vector3(11.7, 2.6, 0), Vector3(0.6, 5, 16)], [Vector3(-8, 2.6, 7.7), Vector3(9, 5, 0.6)], [Vector3(8, 2.6, 7.7), Vector3(9, 5, 0.6)]]:
		var wd: Array = wall_def
		_box(bunker, wd[1], Vector3(cx, fg, cz) + (wd[0] as Vector3), concrete, 0.0, true)
	_box(bunker, Vector3(24.5, 0.6, 16.5), Vector3(cx, fg + 5.3, cz), concrete, 0.0, false)
	var interior := OmniLight3D.new()
	interior.light_color = Color(0.6, 0.9, 0.7)
	interior.omni_range = 16.0
	interior.light_energy = 1.4
	interior.position = Vector3(cx, fg + 4.2, cz)
	interior.visible = false
	bunker.add_child(interior)
	city_lights.append(interior)
	for i in range(6):
		var bx := cx + rng.randf_range(-9, 9)
		var bz := cz + rng.randf_range(-5, 5)
		_box(bunker, Vector3(rng.randf_range(1, 2.4), rng.randf_range(1, 2), rng.randf_range(1, 2.4)), Vector3(bx, fg + 0.9, bz), _wood_mat(), rng.randf() * TAU, true)
	var terminal := Interactable.new()
	terminal.setup("bunker_terminal", "Read bunker terminal")
	terminal.position = Vector3(cx + 9, fg, cz - 5)
	_box(terminal, Vector3(1.6, 1.6, 0.8), Vector3(0, 0.8, 0), concrete, 0.0, true)
	var screen := _box(terminal, Vector3(1.2, 0.7, 0.06), Vector3(0, 1.1, 0.42), StandardMaterial3D.new(), 0.0, false)
	var smat := StandardMaterial3D.new()
	smat.albedo_color = Color(0.1, 0.5, 0.3)
	smat.emission_enabled = true
	smat.emission = Color(0.1, 0.8, 0.4)
	smat.emission_energy_multiplier = 1.4
	(screen as MeshInstance3D).material_override = smat
	terminal.on_interact = func() -> void:
		GameManager.hud.call("push_notification", "QUARANTINE ZONE A-7 — 'HORIZON PROTOCOL' — CONTACT CENTRAL RELAY")
	terminal.add_child(_interact_glow())
	bunker.add_child(terminal)
	var cave_audio := AudioStreamPlayer3D.new()
	cave_audio.stream = AudioManager.stream("amb_cave")
	cave_audio.unit_size = 25.0
	cave_audio.volume_db = 4.0
	cave_audio.position = Vector3(cx, fg + 2, cz)
	cave_audio.finished.connect(cave_audio.play)
	bunker.add_child(cave_audio)
	cave_audio.play()

func _build_relay() -> void:
	var relay := Node3D.new()
	relay.name = "MountainRelay"
	add_child(relay)
	var rx := TerrainGen.MOUNTAIN_RELAY.x
	var rz := TerrainGen.MOUNTAIN_RELAY.y
	var rg := height(rx, rz)
	var metal := StandardMaterial3D.new()
	metal.albedo_color = Color(0.6, 0.62, 0.65)
	metal.metallic = 0.8
	metal.roughness = 0.35
	_box(relay, Vector3(14, 0.8, 14), Vector3(rx, rg + 0.4, rz), metal, 0.0, false)
	var tower_base := Vector3(rx, rg, rz)
	for seg in range(4):
		var sh := 6.0
		var r0 := 2.2 - seg * 0.4
		var r1 := 1.8 - seg * 0.4
		var cyl := CylinderMesh.new()
		cyl.top_radius = r1 * 0.25
		cyl.bottom_radius = r0 * 0.25
		cyl.height = sh
		var mi := MeshInstance3D.new()
		mi.mesh = cyl
		mi.material_override = metal
		mi.position = tower_base + Vector3(0, sh * 0.5 + seg * sh, 0)
		relay.add_child(mi)
	var dish := MeshInstance3D.new()
	var dish_mesh := SphereMesh.new()
	dish_mesh.radius = 1.8
	dish_mesh.height = 0.7
	dish.mesh = dish_mesh
	dish.material_override = metal
	dish.position = tower_base + Vector3(1.6, 16, 0)
	dish.rotation.z = -1.0
	relay.add_child(dish)
	var beacon := OmniLight3D.new()
	beacon.light_color = Color(1.0, 0.2, 0.2)
	beacon.omni_range = 18.0
	beacon.light_energy = 2.0
	beacon.position = tower_base + Vector3(0, 25, 0)
	beacon.visible = false
	relay.add_child(beacon)
	city_lights.append(beacon)
	var tower_col := StaticBody3D.new()
	tower_col.collision_layer = 1
	var twcs := CollisionShape3D.new()
	var twshape := CylinderShape3D.new()
	twshape.radius = 1.2
	twshape.height = 24.0
	twcs.shape = twshape
	tower_col.position = tower_base + Vector3(0, 12, 0)
	tower_col.add_child(twcs)
	relay.add_child(tower_col)
	var console := Interactable.new()
	console.setup("antenna_console", "Activate the relay antenna")
	console.position = Vector3(rx + 4, rg, rz + 4)
	_box(console, Vector3(1.4, 1.5, 0.7), Vector3(0, 0.75, 0), metal, 0.0, true)
	console.on_interact = func() -> void:
		beacon.visible = true
		beacon.light_energy = 3.0
		GameManager.hud.call("push_notification", "RELAY ONLINE — SIGNAL LOCKED — HORIZON RESPONDING")
	AudioManager.play_ui
	console.add_child(_interact_glow())
	relay.add_child(console)
	var hut_mat := StandardMaterial3D.new()
	hut_mat.albedo_color = Color(0.5, 0.48, 0.4)
	for h in range(2):
		var hx := rx - 12.0 + h * 24.0
		var hz := rz + 10.0
		_make_building(relay, hx, hz, 6, 5, 3.5, 0.2, Color(0.55, 0.52, 0.44))

func _build_zones() -> void:
	var gate_zone := MissionZone.new()
	gate_zone.setup("zone_city_gate", "Aurora City Gate", 14.0)
	gate_zone.position = _ground_pos(TerrainGen.CITY_GATE.x, TerrainGen.CITY_GATE.y)
	add_child(gate_zone)
	var relay_zone := MissionZone.new()
	relay_zone.setup("zone_mountain_relay", "Mountain Relay", 26.0)
	relay_zone.position = _ground_pos(TerrainGen.MOUNTAIN_RELAY.x, TerrainGen.MOUNTAIN_RELAY.y)
	add_child(relay_zone)

func _collectible_visual(id: String) -> Node3D:
	var root := Node3D.new()
	var mi := MeshInstance3D.new()
	var mesh: Mesh
	var mat := StandardMaterial3D.new()
	match id:
		"relic":
			mesh = SphereMesh.new()
			(mesh as SphereMesh).radius = 0.28
			(mesh as SphereMesh).height = 0.56
			mat.albedo_color = Color(0.95, 0.8, 0.3)
			mat.metallic = 0.8
			mat.roughness = 0.3
		"radio_part":
			mesh = BoxMesh.new()
			(mesh as BoxMesh).size = Vector3(0.5, 0.3, 0.35)
			mat.albedo_color = Color(0.4, 0.5, 0.6)
			mat.metallic = 0.7
		"the_ledger":
			mesh = BoxMesh.new()
			(mesh as BoxMesh).size = Vector3(0.55, 0.12, 0.75)
			mat.albedo_color = Color(0.55, 0.35, 0.2)
		"courier_package":
			mesh = BoxMesh.new()
			(mesh as BoxMesh).size = Vector3(0.45, 0.35, 0.45)
			mat.albedo_color = Color(0.7, 0.55, 0.3)
		_:
			mesh = BoxMesh.new()
			(mesh as BoxMesh).size = Vector3(0.4, 0.4, 0.4)
			mat.albedo_color = Color(0.9, 0.9, 0.4)
	mi.mesh = mesh
	mi.material_override = mat
	mi.position.y = 0.55
	root.add_child(mi)
	return root

func _build_collectibles() -> void:
	var cx := TerrainGen.CITY_CENTER.x
	var cz := TerrainGen.CITY_CENTER.y
	var spots: Array = [
		Vector2(-80, 380), Vector2(-140, 415), Vector2(20, 440), Vector2(180, 430),
		Vector2(-320, 420), Vector2(-420, 330), Vector2(-460, 240), Vector2(-380, 180),
		Vector2(-300, 60), Vector2(-200, -40), Vector2(-320, -160), Vector2(-440, -60),
		Vector2(320, 220), Vector2(400, 120), Vector2(440, 0), Vector2(380, -160),
		Vector2(280, -260), Vector2(140, -180), Vector2(-60, -140), Vector2(-260, -240),
		Vector2(cx + 40, cz - 30), Vector2(-80, 300), Vector2(-120, 200), Vector2(240, 160),
		Vector2(160, 60), Vector2(60, 200), Vector2(-30, 320), Vector2(430, -320),
		Vector2(-140, -380), Vector2(220, -380),
	]
	for i in range(spots.size()):
		var spot: Vector2 = spots[i]
		var sx: float = spot.x
		var sz: float = spot.y
		if TerrainGen.is_water(sx, sz):
			sz -= 26.0
		var c := Collectible.new()
		var visual := _collectible_visual("relic")
		c.setup("relic", i, visual, "Relic")
		c.position = Vector3(sx, height(sx, sz) + 0.1, sz)
		add_child(c)
	var radio_spots := [Vector2(322, -46), Vector2(356, -72), Vector2(334, -86)]
	for i in range(radio_spots.size()):
		var p: Vector2 = radio_spots[i]
		var c := Collectible.new()
		c.setup("radio_part", 100 + i, _collectible_visual("radio_part"), "Radio Part")
		c.position = Vector3(p.x, height(p.x, p.y) + 0.1, p.y)
		add_child(c)
	var package := Collectible.new()
	package.setup("courier_package", 200, _collectible_visual("courier_package"), "Sealed Package")
	var mp := Vector2(TerrainGen.CITY_GATE.x + 4, TerrainGen.CITY_GATE.y - 4)
	package.position = Vector3(mp.x, height(mp.x, mp.y) + 0.1, mp.y)
	add_child(package)

func _build_ambient_audio() -> void:
	for spot in [Vector3(-80, 2, 410), Vector3(250, 2, 430), Vector3(-300, 2, 400)]:
		var waves := AudioStreamPlayer3D.new()
		waves.stream = AudioManager.stream("amb_waves")
		waves.unit_size = 90.0
		waves.volume_db = 2.0
		waves.position = spot
		waves.finished.connect(waves.play)
		add_child(waves)
		waves.play()
	var birds := AudioStreamPlayer3D.new()
	birds.stream = AudioManager.stream("amb_birds")
	birds.unit_size = 80.0
	birds.position = Vector3(-350, 20, -50)
	birds.finished.connect(birds.play)
	add_child(birds)
	birds.play()

func restore_collectibles(collected_ids: Array) -> void:
	for c in get_tree().get_nodes_in_group("collectible"):
		c.call("restore", collected_ids)

func reset_world_state() -> void:
	for c in get_tree().get_nodes_in_group("collectible"):
		c.call("reset_state")
	city_lights = city_lights.filter(func(l: Node) -> bool: return is_instance_valid(l))

