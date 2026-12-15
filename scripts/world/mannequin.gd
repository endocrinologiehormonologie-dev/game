class_name Mannequin
extends RefCounted

static func build(colors: Dictionary = {}) -> Dictionary:
	var skin: Color = colors.get("skin", Color(0.87, 0.68, 0.55))
	var shirt: Color = colors.get("shirt", Color(0.3, 0.42, 0.55))
	var pants: Color = colors.get("pants", Color(0.2, 0.22, 0.28))
	var root := Node3D.new()
	root.name = "Mannequin"
	var skin_mat := StandardMaterial3D.new()
	skin_mat.albedo_color = skin
	skin_mat.roughness = 0.8
	var shirt_mat := StandardMaterial3D.new()
	shirt_mat.albedo_color = shirt
	shirt_mat.roughness = 0.85
	var pants_mat := StandardMaterial3D.new()
	pants_mat.albedo_color = pants
	pants_mat.roughness = 0.9

	var torso := MeshInstance3D.new()
	var torso_mesh := CapsuleMesh.new()
	torso_mesh.radius = 0.22
	torso_mesh.height = 0.75
	torso.mesh = torso_mesh
	torso.material_override = shirt_mat
	torso.position = Vector3(0, 1.15, 0)
	root.add_child(torso)

	var head := MeshInstance3D.new()
	var head_mesh := SphereMesh.new()
	head_mesh.radius = 0.14
	head_mesh.height = 0.28
	head.mesh = head_mesh
	head.material_override = skin_mat
	head.position = Vector3(0, 1.72, 0)
	root.add_child(head)

	var hips := Node3D.new()
	hips.name = "Hips"
	hips.position = Vector3(0, 0.95, 0)
	root.add_child(hips)

	var left_leg := _limb(pants_mat, Vector3(0.13, 0, 0), 0.9)
	var right_leg := _limb(pants_mat, Vector3(-0.13, 0, 0), 0.9)
	hips.add_child(left_leg)
	hips.add_child(right_leg)

	var shoulders := Node3D.new()
	shoulders.name = "Shoulders"
	shoulders.position = Vector3(0, 1.45, 0)
	root.add_child(shoulders)
	var left_arm := _limb(shirt_mat, Vector3(0.3, 0, 0), 0.75)
	var right_arm := _limb(shirt_mat, Vector3(-0.3, 0, 0), 0.75)
	shoulders.add_child(left_arm)
	shoulders.add_child(right_arm)

	return {"root": root, "hips": hips, "shoulders": shoulders,
		"left_leg": left_leg, "right_leg": right_leg,
		"left_arm": left_arm, "right_arm": right_arm, "head": head}

static func _limb(mat: StandardMaterial3D, offset: Vector3, length: float) -> Node3D:
	var pivot := Node3D.new()
	pivot.position = offset
	var upper := MeshInstance3D.new()
	var mesh := CapsuleMesh.new()
	mesh.radius = 0.07
	mesh.height = length
	upper.mesh = mesh
	upper.material_override = mat
	upper.position = Vector3(0, -length * 0.5, 0)
	pivot.add_child(upper)
	return pivot

static func animate(parts: Dictionary, speed: float, delta: float, crouching: bool = false, airborne: bool = false) -> void:
	var phase: float = parts.get("_phase", 0.0)
	if speed > 0.3:
		phase += delta * clampf(speed * 1.6, 2.0, 12.0)
	parts["_phase"] = phase
	var swing := sin(phase) * clampf(speed * 0.09, 0.0, 0.85)
	var swing2 := sin(phase + PI) * clampf(speed * 0.09, 0.0, 0.85)
	if airborne:
		(parts["left_leg"] as Node3D).rotation.x = -0.5
		(parts["right_leg"] as Node3D).rotation.x = 0.3
		(parts["left_arm"] as Node3D).rotation.x = -0.9
		(parts["right_arm"] as Node3D).rotation.x = -0.9
	elif crouching:
		(parts["left_leg"] as Node3D).rotation.x = 0.7
		(parts["right_leg"] as Node3D).rotation.x = 0.7
		(parts["root"] as Node3D).scale.y = 0.72
		(parts["hips"] as Node3D).position.y = 0.95
	else:
		(parts["root"] as Node3D).scale.y = 1.0
		(parts["left_leg"] as Node3D).rotation.x = swing
		(parts["right_leg"] as Node3D).rotation.x = swing2
		(parts["left_arm"] as Node3D).rotation.x = swing2 * 0.8
		(parts["right_arm"] as Node3D).rotation.x = swing * 0.8
