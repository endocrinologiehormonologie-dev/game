class_name MissionDefs
extends RefCounted

const OBJECTIVE_TYPES := ["goto", "collect", "interact", "talk", "defeat", "drive_to"]

const MAIN := [
	{
		"id": "M1", "title": "Landfall",
		"intro": "The tide dragged you onto Aurora Bay. Whatever the Surge was, the city ahead is the only sign of life.",
		"outro": "Mara stares at the harbor office. 'If the Surge left records, they are in there. Rest. Tomorrow we dig.'",
		"steps": [
			{"type": "goto", "target": "zone_city_gate", "text": "Reach the city gate ahead", "marker": "zone_city_gate"},
			{"type": "talk", "target": "mara", "text": "Talk to Mara at the gate", "marker": "npc_mara"},
			{"type": "interact", "target": "harbor_office", "text": "Search the harbor office", "marker": "obj_harbor_office"},
		],
	},
	{
		"id": "M2", "title": "Signal in the Static",
		"intro": "Mara's radio is dead. The abandoned village east of the city had a repair shop — and nobody left to mind it.",
		"outro": "The radio crackles alive. A looping voice: '...Horizon relay... mountain... still transmitting...'",
		"steps": [
			{"type": "collect", "target": "radio_part", "count": 3, "text": "Collect radio parts in the abandoned village (0/3)", "marker": "obj_radio_area"},
			{"type": "talk", "target": "mara", "text": "Bring the parts to Mara", "marker": "npc_mara"},
		],
	},
	{
		"id": "M3", "title": "Lights of Aurora",
		"intro": "The harbor generators died with the grid. Power means lights, lights mean safety, and safety means people.",
		"outro": "One by one the harbor floods with light. Somewhere across the bay, someone answers with a flashlight.",
		"steps": [
			{"type": "interact", "target": "generator_1", "text": "Restart harbor generator 1", "marker": "obj_generator_1"},
			{"type": "interact", "target": "generator_2", "text": "Restart harbor generator 2", "marker": "obj_generator_2"},
			{"type": "interact", "target": "generator_3", "text": "Restart harbor generator 3", "marker": "obj_generator_3"},
		],
	},
	{
		"id": "M4", "title": "The Old Town Archive",
		"intro": "Raiders hold the old town hill. Their camp sits on top of the town archive — and the Horizon Project ledger is inside.",
		"outro": "The ledger lists sixty names and one word repeated on every page: HORIZON.",
		"steps": [
			{"type": "defeat", "target": "raider", "count": 4, "text": "Drive raiders out of the old town (0/4)", "marker": "obj_raider_camp"},
			{"type": "collect", "target": "archive_key", "count": 1, "text": "Take the archive key from the camp chest", "marker": "obj_camp_chest"},
			{"type": "interact", "target": "archive_door", "text": "Open the archive beneath the bell tower", "marker": "obj_archive_door"},
			{"type": "collect", "target": "the_ledger", "count": 1, "text": "Recover the Horizon ledger", "marker": "obj_archive_shelf"},
		],
	},
	{
		"id": "M5", "title": "Horizon",
		"intro": "The relay on the mountain is still transmitting. Take a vehicle, follow the north road, and find out who is still up there.",
		"outro": "The antenna array turns toward the sea. On the horizon, a ship. On the radio, a human voice: 'Aurora Bay, do you copy?'",
		"steps": [
			{"type": "interact", "target": "any_vehicle", "text": "Get into any vehicle", "marker": "obj_nearest_vehicle"},
			{"type": "drive_to", "target": "zone_mountain_relay", "text": "Drive the north road to the mountain relay", "marker": "zone_mountain_relay"},
			{"type": "interact", "target": "antenna_console", "text": "Activate the relay antenna", "marker": "obj_antenna_console"},
		],
	},
]

const SIDE := [
	{
		"id": "S1", "title": "Relic Hunter",
		"intro": "Old-world relics are scattered across Aurora Bay. Ten of them would buy a new life.",
		"outro": "Ten relics recovered. The old world is worth remembering.",
		"steps": [
			{"type": "collect", "target": "relic", "count": 10, "text": "Collect relics across the region (0/10)", "marker": ""},
		],
	},
	{
		"id": "S2", "title": "The Courier",
		"intro": "Mara hands you a sealed package. 'Old town merchant. She will know what it means.'",
		"outro": "The merchant reads one line, burns the page, and smiles. 'Tell Mara: we are even.'",
		"steps": [
			{"type": "collect", "target": "courier_package", "count": 1, "text": "Take the package from Mara", "marker": "npc_mara"},
			{"type": "interact", "target": "merchant", "text": "Deliver the package to the merchant in the old town", "marker": "npc_merchant"},
		],
	},
]

static func validate() -> Array:
	var errors: Array = []
	var ids := {}
	for m: Dictionary in MAIN + SIDE:
		if ids.has(m["id"]):
			errors.append("duplicate mission id %s" % m["id"])
		ids[m["id"]] = true
		if not m.has("steps") or (m["steps"] as Array).is_empty():
			errors.append("mission %s has no steps" % m["id"])
		for s: Dictionary in m.get("steps", []):
			if not OBJECTIVE_TYPES.has(s.get("type", "")):
				errors.append("mission %s invalid objective type %s" % [m["id"], s.get("type")])
			if s.get("type") == "collect" and not s.has("count"):
				errors.append("mission %s collect objective missing count" % m["id"])
	return errors
