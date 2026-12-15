class_name Collectible
extends Area3D

var item_id: String = "relic"
var spawn_index: int = -1
var collected: bool = false
var _visual: Node3D
var _label: Label3D

func setup(id: String, index: int, visual: Node3D, label_text: String) -> void:
	item_id = id
	spawn_index = index
	add_to_group("collectible")
	_visual = visual
	add_child(visual)
	_label = Label3D.new()
	_label.text = label_text
	_label.font_size = 28
	_label.pixel_size = 0.005
	_label.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	_label.position.y = 0.9
	_label.modulate = Color(1.0, 0.9, 0.55)
	visual.add_child(_label)
	collision_layer = 0
	collision_mask = 2
	var shape := CollisionShape3D.new()
	var sphere := SphereShape3D.new()
	sphere.radius = 1.6
	shape.shape = sphere
	add_child(shape)
	body_entered.connect(_on_body)

func _process(delta: float) -> void:
	if _visual != null and not collected:
		_visual.rotate_y(delta * 1.4)
		_visual.position.y = 0.55 + sin(Time.get_ticks_msec() / 1000.0 * 2.0 + float(spawn_index)) * 0.08

func _on_body(body: Node3D) -> void:
	if collected or body != GameManager.player:
		return
	collected = true
	InventorySystem.add(item_id, 1)
	AudioManager.play_ui("pickup", -4.0)
	visible = false
	set_deferred("monitoring", false)
	var label: String = InventorySystem.data.item_name(item_id)
	GameManager.hud.call("push_notification", "Collected: " + label)

func restore(collected_ids: Array) -> void:
	var key := str(item_id) + "@" + str(spawn_index)
	if key in collected_ids:
		collected = true
		visible = false
		set_deferred("monitoring", false)

func reset_state() -> void:
	collected = false
	visible = true
	set_deferred("monitoring", true)
