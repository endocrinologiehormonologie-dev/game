extends Node

signal game_saved(slot: int)
signal game_loaded(slot: int)
signal load_failed(reason: String)

const SAVE_DIR := "user://saves"
const SLOT_COUNT := 3
const AUTOSAVE_SLOT := 0

func save_slot(slot: int, state: Dictionary) -> bool:
	DirAccess.make_dir_recursive_absolute(SAVE_DIR)
	var path := _slot_path(slot)
	var f := FileAccess.open(path, FileAccess.WRITE)
	if f == null:
		return false
	f.store_string(SaveData.serialize(state))
	f.close()
	var meta := {"slot": slot, "day": state.get("day_count", 1), "time": state.get("time_of_day", 0.0),
		"saved_at": Time.get_datetime_string_from_system(), "missions_done": state.get("missions", {}).size()}
	var mf := FileAccess.open(_meta_path(slot), FileAccess.WRITE)
	if mf:
		mf.store_string(JSON.stringify(meta))
		mf.close()
	game_saved.emit(slot)
	return true

func load_slot(slot: int) -> Dictionary:
	var path := _slot_path(slot)
	if not FileAccess.file_exists(path):
		return {}
	var f := FileAccess.open(path, FileAccess.READ)
	if f == null:
		load_failed.emit("cannot open %s" % path)
		return {}
	var text := f.get_as_text()
	f.close()
	var state := SaveData.deserialize(text)
	if state.is_empty():
		load_failed.emit("corrupted save in slot %d" % slot)
		return {}
	game_loaded.emit(slot)
	return state

func slot_meta(slot: int) -> Dictionary:
	var path := _meta_path(slot)
	if not FileAccess.file_exists(path):
		return {}
	var f := FileAccess.open(path, FileAccess.READ)
	if f == null:
		return {}
	var parsed: Variant = JSON.parse_string(f.get_as_text())
	return parsed if parsed is Dictionary else {}

func has_any_save() -> bool:
	for i in range(1, SLOT_COUNT + 1):
		if FileAccess.file_exists(_slot_path(i)):
			return true
	return FileAccess.file_exists(_slot_path(AUTOSAVE_SLOT))

func _slot_path(slot: int) -> String:
	if slot == AUTOSAVE_SLOT:
		return SAVE_DIR + "/autosave.json"
	return "%s/save_%d.json" % [SAVE_DIR, slot]

func _meta_path(slot: int) -> String:
	return _slot_path(slot) + ".meta"
