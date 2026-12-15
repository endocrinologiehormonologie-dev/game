class_name WorldData
extends RefCounted

const STATIC_MARKERS := {
	"zone_city_gate": Vector3(-262, 0, 240),
	"zone_mountain_relay": Vector3(-70, 0, -430),
	"obj_harbor_office": Vector3(-110, 0, 352),
	"obj_radio_area": Vector3(340, 0, -60),
	"obj_raider_camp": Vector3(219, 0, 114),
	"obj_camp_chest": Vector3(221, 0, 112),
	"obj_archive_door": Vector3(201, 0, 154),
	"obj_archive_shelf": Vector3(204, 0, 152),
	"obj_generator_1": Vector3(-62, 0, 348),
	"obj_generator_2": Vector3(-32, 0, 348),
	"obj_generator_3": Vector3(-2, 0, 348),
	"obj_antenna_console": Vector3(-66, 0, -426),
}

const LANDMARKS := [
	{"name": "Aurora City", "pos": Vector2(-170, 240)},
	{"name": "City Gate", "pos": Vector2(-262, 240)},
	{"name": "Harbor", "pos": Vector2(-30, 370)},
	{"name": "Lighthouse", "pos": Vector2(95, 400)},
	{"name": "Old Town", "pos": Vector2(215, 140)},
	{"name": "Abandoned Village", "pos": Vector2(340, -60)},
	{"name": "Quarry Bunker", "pos": Vector2(40, -300)},
	{"name": "Mountain Relay", "pos": Vector2(-70, -430)},
	{"name": "Forest", "pos": Vector2(-350, -50)},
	{"name": "Radio Parts", "pos": Vector2(336, -68)},
]

static func marker_position(marker_id: String) -> Vector3:
	match marker_id:
		"npc_mara":
			return Vector3(-265, 0, 233)
		"npc_merchant":
			return Vector3(227, 0, 158)
		"obj_nearest_vehicle":
			var best: Node3D = null
			var best_d := 1e9
			var player: Node3D = _get_player()
			if player == null:
				return Vector3.INF
			for v in get_vehicles():
				var d: float = (v as Node3D).global_position.distance_to(player.global_position)
				if d < best_d:
					best_d = d
					best = v
			return best.global_position if best != null else Vector3.INF
	if STATIC_MARKERS.has(marker_id):
		var p: Vector3 = STATIC_MARKERS[marker_id]
		p.y = TerrainGen.height_at(p.x, p.z) + 1.0
		return p
	return Vector3.INF

static func _get_player() -> Node3D:
	var loop := Engine.get_main_loop()
	if loop == null:
		return null
	var gm: Node = (loop as SceneTree).root.get_node_or_null("GameManager")
	if gm == null:
		return null
	return gm.player

static func get_vehicles() -> Array:
	var loop := Engine.get_main_loop()
	if loop == null:
		return []
	return (loop as SceneTree).get_nodes_in_group("vehicles")
