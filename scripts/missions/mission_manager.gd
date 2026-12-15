extends Node

signal objective_changed(mission_id: String, text: String, marker_pos: Variant)
signal mission_started(mission_id: String, title: String)
signal mission_completed(mission_id: String, title: String)
signal mission_failed(mission_id: String, reason: String)
signal side_mission_updated(id: String)

var current_main_index: int = 0
var main_step_index: int = 0
var main_active: bool = false
var main_finished: bool = false
var side_progress: Dictionary = {}
var side_completed: Dictionary = {}
var kill_counts: Dictionary = {}
var collect_checkpoint: Dictionary = {}

func reset() -> void:
	current_main_index = 0
	main_step_index = 0
	main_active = false
	main_finished = false
	side_progress = {}
	side_completed = {}
	kill_counts = {}
	collect_checkpoint = {}

func current_main() -> Dictionary:
	if main_finished or current_main_index >= MissionDefs.MAIN.size():
		return {}
	return MissionDefs.MAIN[current_main_index]

func current_step() -> Dictionary:
	var m := current_main()
	if m.is_empty() or main_step_index >= (m["steps"] as Array).size():
		return {}
	return m["steps"][main_step_index]

func objective_text() -> String:
	if main_finished:
		return "Region secured. Explore freely."
	var s := current_step()
	return s.get("text", "") if not s.is_empty() else ""

func start_main() -> bool:
	if main_active or main_finished:
		return false
	main_active = true
	current_main_index = 0
	main_step_index = 0
	var m := current_main()
	mission_started.emit(m["id"], m["title"])
	_emit_objective()
	return true

func _emit_objective() -> void:
	var m := current_main()
	if m.is_empty():
		objective_changed.emit("", "Region secured. Explore freely.", null)
		return
	var s := current_step()
	if not s.is_empty() and s["type"] == "collect":
		var have := InventorySystem.count(s["target"])
		s = s.duplicate()
		s["text"] = s["text"].replace("(0/%d)" % s.get("count", 1), "(%d/%d)" % [have, s.get("count", 1)])
	objective_changed.emit(m["id"], s.get("text", ""), s.get("marker", ""))

func mark_step_complete() -> void:
	var m := current_main()
	if m.is_empty():
		return
	main_step_index += 1
	if main_step_index >= (m["steps"] as Array).size():
		main_completed()
	else:
		_emit_objective()

func main_completed() -> void:
	var m := current_main()
	main_finished = true
	main_active = false
	mission_completed.emit(m["id"], m["title"])
	objective_changed.emit("", "Region secured. Explore freely.", null)

func begin_next_mission() -> bool:
	if not main_finished:
		return false
	if current_main_index >= MissionDefs.MAIN.size() - 1:
		return false
	current_main_index += 1
	main_step_index = 0
	main_finished = false
	main_active = true
	var m := current_main()
	mission_started.emit(m["id"], m["title"])
	_emit_objective()
	return true

func on_zone_entered(zone_id: String) -> void:
	var s := current_step()
	if not main_active or s.is_empty():
		return
	if s["type"] == "goto" and s["target"] == zone_id:
		mark_step_complete()

func on_interacted(target_id: String) -> void:
	if not main_active:
		return
	var s := current_step()
	if not s.is_empty() and s["type"] == "interact" and s["target"] == target_id:
		mark_step_complete()
	_check_side_interact(target_id)

func on_npc_talked(npc_id: String) -> void:
	if not main_active:
		return
	var s := current_step()
	if not s.is_empty() and s["type"] == "talk" and s["target"] == npc_id:
		mark_step_complete()

func on_item_added(id: String, _count: int) -> void:
	if not main_active:
		return
	var s := current_step()
	if not s.is_empty() and s["type"] == "collect" and s["target"] == id:
		var need: int = s.get("count", 1)
		if InventorySystem.count(id) >= need:
			mark_step_complete()
		else:
			_emit_objective()
	_check_side_collect(id)

func on_enemy_killed(tag: String) -> void:
	kill_counts[tag] = kill_counts.get(tag, 0) + 1
	if not main_active:
		return
	var s := current_step()
	if not s.is_empty() and s["type"] == "defeat" and s["target"] == tag:
		if kill_counts.get(tag, 0) >= s.get("count", 1):
			mark_step_complete()
		else:
			_emit_objective()

func on_vehicle_entered(_vehicle_id: String) -> void:
	if not main_active:
		return
	var s := current_step()
	if not s.is_empty() and s["type"] == "drive_to" and main_step_index > 0:
		return
	if not s.is_empty() and (s["type"] == "interact" and s["target"] == "any_vehicle"):
		mark_step_complete()

func on_vehicle_drove_into_zone(zone_id: String) -> void:
	if not main_active:
		return
	var s := current_step()
	if not s.is_empty() and s["type"] == "drive_to" and s["target"] == zone_id:
		mark_step_complete()

func start_side(id: String) -> bool:
	if side_completed.has(id) or side_progress.has(id):
		return false
	for m: Dictionary in MissionDefs.SIDE:
		if m["id"] == id:
			side_progress[id] = {"step": 0}
			mission_started.emit(id, m["title"])
			return true
	return false

func side_step(id: String) -> Dictionary:
	var p: Dictionary = side_progress.get(id, {})
	if p.is_empty():
		return {}
	for m: Dictionary in MissionDefs.SIDE:
		if m["id"] == id:
			var steps: Array = m["steps"]
			var idx: int = p["step"]
			if idx < steps.size():
				return steps[idx]
	return {}

func _side_advance(id: String) -> void:
	var p: Dictionary = side_progress[id]
	p["step"] += 1
	for m: Dictionary in MissionDefs.SIDE:
		if m["id"] == id and p["step"] >= (m["steps"] as Array).size():
			side_progress.erase(id)
			side_completed[id] = true
			mission_completed.emit(id, m["title"])
			return
	side_mission_updated.emit(id)

func _check_side_collect(id: String) -> void:
	for sid: String in side_progress.keys():
		var s := side_step(sid)
		if s.is_empty():
			continue
		if s["type"] == "collect" and s["target"] == id and InventorySystem.count(id) >= s.get("count", 1):
			_side_advance(sid)

func _check_side_interact(target_id: String) -> void:
	for sid: String in side_progress.keys():
		var s := side_step(sid)
		if s.is_empty():
			continue
		if s["type"] == "interact" and s["target"] == target_id:
			_side_advance(sid)

func offer_side_missions() -> void:
	if current_main_index >= 1 and not side_progress.has("S1") and not side_completed.has("S1"):
		start_side("S1")
	if current_main_index >= 1 and not side_progress.has("S2") and not side_completed.has("S2"):
		start_side("S2")

func to_state() -> Dictionary:
	return {
		"main_index": current_main_index,
		"main_step": main_step_index,
		"main_active": main_active,
		"main_finished": main_finished,
		"side_progress": side_progress.duplicate(true),
		"side_completed": side_completed.duplicate(true),
		"kill_counts": kill_counts.duplicate(true),
	}

func from_state(state: Dictionary) -> void:
	reset()
	if state.is_empty():
		return
	current_main_index = int(state.get("main_index", 0))
	main_step_index = int(state.get("main_step", 0))
	main_active = bool(state.get("main_active", false))
	main_finished = bool(state.get("main_finished", false))
	side_progress = state.get("side_progress", {}).duplicate(true)
	side_completed = state.get("side_completed", {}).duplicate(true)
	kill_counts = state.get("kill_counts", {}).duplicate(true)
