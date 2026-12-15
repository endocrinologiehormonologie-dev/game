extends Node

signal item_added(id: String, count: int)
signal item_removed(id: String, count: int)
signal inventory_changed

var data := InventoryData.new()

func add(id: String, count: int = 1) -> bool:
	var ok := data.add(id, count)
	if ok:
		item_added.emit(id, count)
		inventory_changed.emit()
	return ok

func remove(id: String, count: int = 1) -> bool:
	var ok := data.remove(id, count)
	if ok:
		item_removed.emit(id, count)
		inventory_changed.emit()
	return ok

func has_item(id: String, n: int = 1) -> bool:
	return data.has(id, n)

func count(id: String) -> int:
	return data.count(id)

func use_item(id: String) -> bool:
	if not data.use(id):
		return false
	inventory_changed.emit()
	item_removed.emit(id, 1)
	return true

func to_state() -> Array:
	return data.to_array()

func from_state(arr: Array) -> void:
	data.from_array(arr)
	inventory_changed.emit()

func reset() -> void:
	data = InventoryData.new()
	inventory_changed.emit()
