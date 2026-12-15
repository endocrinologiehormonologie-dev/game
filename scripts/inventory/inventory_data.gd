class_name InventoryData
extends RefCounted

const ITEM_DEFS := {
	"radio_part": {"name": "Radio Part", "desc": "Salvaged electronics. Mara needs three.", "stack": true},
	"archive_key": {"name": "Archive Key", "desc": "Heavy brass key from the raider camp.", "stack": false},
	"the_ledger": {"name": "The Ledger", "desc": "Pre-Surge records of the Horizon Project.", "stack": false},
	"relic": {"name": "Old World Relic", "desc": "A fragment of before. Collectors pay well.", "stack": true},
	"medkit": {"name": "Medkit", "desc": "Restores 50 health. Use from inventory.", "stack": true, "usable": true},
	"courier_package": {"name": "Sealed Package", "desc": "Deliver to the old town merchant.", "stack": false},
	"generator_fuse": {"name": "Heavy Fuse", "desc": "Spare fuse for harbor generators.", "stack": true},
}

var items: Array = []

func to_array() -> Array:
	return items.duplicate(true)

func from_array(arr: Array) -> void:
	items = []
	for e in arr:
		if e is Dictionary and e.has("id") and ITEM_DEFS.has(e["id"]):
			items.append({"id": e["id"], "count": maxi(1, int(e["count"]))})

func item_name(id: String) -> String:
	return ITEM_DEFS.get(id, {}).get("name", id.capitalize())

func item_desc(id: String) -> String:
	return ITEM_DEFS.get(id, {}).get("desc", "")

func add(id: String, count: int = 1) -> bool:
	if not ITEM_DEFS.has(id) or count <= 0:
		return false
	if ITEM_DEFS[id].get("stack", true):
		for e in items:
			if e["id"] == id:
				e["count"] += count
				return true
	items.append({"id": id, "count": count})
	return true

func remove(id: String, count: int = 1) -> bool:
	for i in range(items.size()):
		if items[i]["id"] == id:
			if items[i]["count"] < count:
				return false
			items[i]["count"] -= count
			if items[i]["count"] <= 0:
				items.remove_at(i)
			return true
	return false

func count(id: String) -> int:
	for e in items:
		if e["id"] == id:
			return e["count"]
	return 0

func has(id: String, n: int = 1) -> bool:
	return count(id) >= n

func use(id: String) -> bool:
	if not ITEM_DEFS.get(id, {}).get("usable", false):
		return false
	if not has(id):
		return false
	remove(id)
	return true
