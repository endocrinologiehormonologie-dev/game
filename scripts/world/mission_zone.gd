class_name MissionZone
extends Area3D

var zone_id: String = ""
var zone_name: String = ""

func setup(id: String, zname: String, radius: float) -> void:
	zone_id = id
	zone_name = zname
	add_to_group("mission_zone")
	collision_layer = 0
	collision_mask = 2 | 4
	var shape := CollisionShape3D.new()
	var sphere := SphereShape3D.new()
	sphere.radius = radius
	shape.shape = sphere
	add_child(shape)
	body_entered.connect(_on_body)
	var pillar := MeshInstance3D.new()
	var cyl := CylinderMesh.new()
	cyl.top_radius = radius * 0.6
	cyl.bottom_radius = radius * 0.6
	cyl.height = 40.0
	var mat := StandardMaterial3D.new()
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mat.albedo_color = Color(0.4, 0.8, 1.0, 0.10)
	mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mat.cull_mode = BaseMaterial3D.CULL_DISABLED
	cyl.material = mat
	pillar.mesh = cyl
	pillar.position.y = 20.0
	pillar.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(pillar)

func _on_body(body: Node3D) -> void:
	if body == GameManager.player:
		MissionManager.on_zone_entered(zone_id)
		if body.get("current_vehicle") != null:
			MissionManager.on_vehicle_drove_into_zone(zone_id)
		if GameManager.hud != null:
			GameManager.hud.call("push_notification", "Reached: " + zone_name)
