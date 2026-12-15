class_name Hud
extends CanvasLayer

var health_bar: ProgressBar
var stamina_bar: ProgressBar
var objective_label: Label
var mission_title_label: Label
var prompt_label: Label
var vehicle_label: Label
var fps_label: Label
var notifications: VBoxContainer
var dialogue_panel: PanelContainer
var dialogue_speaker: Label
var dialogue_text: RichTextLabel
var dialogue_hint: Label
var damage_flash: ColorRect
var minimap: Control
var _notification_queue: Array = []
var _dialogue_lines: Array = []
var _dialogue_index: int = 0
var _dialogue_npc: String = ""
var _dialogue_done: Callable = Callable()
var _flash_time: float = 0.0

func _ready() -> void:
	layer = 5
	var theme := ThemeBuilder.build_theme()
	var root := Control.new()
	root.name = "HudRoot"
	root.set_anchors_preset(Control.PRESET_FULL_RECT)
	root.theme = theme
	root.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(root)

	var bars := VBoxContainer.new()
	bars.set_anchors_preset(Control.PRESET_BOTTOM_LEFT)
	bars.position = Vector2(24, -110)
	bars.size = Vector2(280, 90)
	bars.mouse_filter = Control.MOUSE_FILTER_IGNORE
	root.add_child(bars)
	health_bar = ProgressBar.new()
	health_bar.max_value = 100.0
	health_bar.value = 100.0
	health_bar.show_percentage = false
	health_bar.custom_minimum_size = Vector2(280, 16)
	health_bar.mouse_filter = Control.MOUSE_FILTER_IGNORE
	bars.add_child(health_bar)
	stamina_bar = ProgressBar.new()
	stamina_bar.max_value = 100.0
	stamina_bar.value = 100.0
	stamina_bar.show_percentage = false
	stamina_bar.custom_minimum_size = Vector2(220, 9)
	stamina_bar.mouse_filter = Control.MOUSE_FILTER_IGNORE
	bars.add_child(stamina_bar)

	minimap = MiniMap.new()
	minimap.name = "MiniMap"
	minimap.set_anchors_preset(Control.PRESET_TOP_RIGHT)
	minimap.position = Vector2(-260, 20)
	minimap.size = Vector2(220, 220)
	minimap.mouse_filter = Control.MOUSE_FILTER_IGNORE
	root.add_child(minimap)

	var top_left := VBoxContainer.new()
	top_left.set_anchors_preset(Control.PRESET_TOP_LEFT)
	top_left.position = Vector2(24, 20)
	top_left.mouse_filter = Control.MOUSE_FILTER_IGNORE
	root.add_child(top_left)
	mission_title_label = Label.new()
	mission_title_label.text = ""
	mission_title_label.add_theme_color_override("font_color", ThemeBuilder.ACCENT)
	top_left.add_child(mission_title_label)
	objective_label = Label.new()
	objective_label.text = ""
	objective_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	objective_label.custom_minimum_size = Vector2(420, 0)
	top_left.add_child(objective_label)

	prompt_label = Label.new()
	prompt_label.set_anchors_preset(Control.PRESET_CENTER_BOTTOM)
	prompt_label.position = Vector2(-200, -180)
	prompt_label.size = Vector2(400, 30)
	prompt_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	prompt_label.add_theme_color_override("font_color", Color(1.0, 0.95, 0.75))
	prompt_label.mouse_filter = Control.MOUSE_FILTER_IGNORE
	root.add_child(prompt_label)

	vehicle_label = Label.new()
	vehicle_label.set_anchors_preset(Control.PRESET_BOTTOM_RIGHT)
	vehicle_label.position = Vector2(-340, -60)
	vehicle_label.size = Vector2(300, 30)
	vehicle_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	vehicle_label.mouse_filter = Control.MOUSE_FILTER_IGNORE
	root.add_child(vehicle_label)

	fps_label = Label.new()
	fps_label.set_anchors_preset(Control.PRESET_TOP_RIGHT)
	fps_label.position = Vector2(-120, 250)
	fps_label.mouse_filter = Control.MOUSE_FILTER_IGNORE
	root.add_child(fps_label)

	notifications = VBoxContainer.new()
	notifications.set_anchors_preset(Control.PRESET_CENTER_TOP)
	notifications.position = Vector2(-260, 70)
	notifications.size = Vector2(520, 200)
	notifications.alignment = BoxContainer.ALIGNMENT_BEGIN
	notifications.mouse_filter = Control.MOUSE_FILTER_IGNORE
	root.add_child(notifications)

	damage_flash = ColorRect.new()
	damage_flash.set_anchors_preset(Control.PRESET_FULL_RECT)
	damage_flash.color = Color(0.8, 0.05, 0.05, 0.0)
	damage_flash.mouse_filter = Control.MOUSE_FILTER_IGNORE
	root.add_child(damage_flash)

	dialogue_panel = PanelContainer.new()
	dialogue_panel.set_anchors_preset(Control.PRESET_CENTER_BOTTOM)
	dialogue_panel.position = Vector2(-420, -240)
	dialogue_panel.size = Vector2(840, 170)
	dialogue_panel.visible = false
	root.add_child(dialogue_panel)
	var dv := VBoxContainer.new()
	dialogue_panel.add_child(dv)
	dialogue_speaker = Label.new()
	dialogue_speaker.add_theme_color_override("font_color", ThemeBuilder.ACCENT)
	dv.add_child(dialogue_speaker)
	dialogue_text = RichTextLabel.new()
	dialogue_text.fit_content = true
	dialogue_text.custom_minimum_size = Vector2(800, 70)
	dialogue_text.bbcode_enabled = true
	dv.add_child(dialogue_text)
	dialogue_hint = Label.new()
	dialogue_hint.text = "[E] Continue"
	dialogue_hint.add_theme_color_override("font_color", ThemeBuilder.MUTED)
	dv.add_child(dialogue_hint)

	MissionManager.objective_changed.connect(_on_objective_changed)
	MissionManager.mission_started.connect(func(id: String, title: String) -> void:
		mission_title_label.text = title
		push_notification("New mission: " + title))
	MissionManager.mission_completed.connect(func(_id: String, title: String) -> void:
		AudioManager.play_ui("mission_complete")
		push_notification("Mission complete: " + title))
	set_process(true)

func _process(delta: float) -> void:
	var player := GameManager.player
	if player != null:
		health_bar.value = player.get("health")
		stamina_bar.value = player.get("stamina")
		var veh = player.get("current_vehicle")
		vehicle_label.text = veh.call("hud_text") if veh != null else ""
	if _flash_time > 0.0:
		_flash_time = maxf(0.0, _flash_time - delta * 2.0)
		damage_flash.color.a = _flash_time * 0.45
	if Settings.show_fps:
		fps_label.text = "%d FPS" % Engine.get_frames_per_second()
	else:
		fps_label.text = ""

func flash_damage() -> void:
	_flash_time = 1.0

func push_notification(text: String) -> void:
	var label := Label.new()
	label.text = text
	label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	label.custom_minimum_size = Vector2(520, 0)
	label.add_theme_color_override("font_color", Color(0.95, 0.93, 0.8))
	label.add_theme_color_override("font_shadow_color", Color(0, 0, 0, 0.8))
	label.add_theme_constant_override("shadow_offset_y", 1)
	notifications.add_child(label)
	_notification_queue.append(label)
	if _notification_queue.size() > 5:
		var old: Label = _notification_queue.pop_front()
		old.queue_free()
	var timer := get_tree().create_timer(5.0)
	timer.timeout.connect(func() -> void:
		if is_instance_valid(label):
			label.queue_free()
			_notification_queue.erase(label))

func set_interaction_prompt(text: String) -> void:
	prompt_label.text = text

func _on_objective_changed(_id: String, text: String, _marker: Variant) -> void:
	objective_label.text = "OBJECTIVE: " + text if text != "" else ""

func start_dialogue(speaker: String, lines: Array, npc_id: String, on_done: Callable = Callable()) -> void:
	if lines.is_empty():
		return
	_dialogue_lines = lines
	_dialogue_index = 0
	_dialogue_npc = npc_id
	_dialogue_done = on_done
	dialogue_speaker.text = speaker
	_show_current_line()
	dialogue_panel.visible = true
	GameManager.set_state(GameManager.State.DIALOGUE)

func _show_current_line() -> void:
	var line: Variant = _dialogue_lines[_dialogue_index]
	if line is Dictionary:
		dialogue_text.text = str(line.get("text", ""))
	else:
		dialogue_text.text = str(line)
	dialogue_hint.text = "[E] Continue" if _dialogue_index < _dialogue_lines.size() - 1 else "[E] Close"

func _unhandled_input(event: InputEvent) -> void:
	if GameManager.state != GameManager.State.DIALOGUE:
		return
	if event.is_action_pressed("advance_dialogue") or event.is_action_pressed("interact"):
		get_viewport().set_input_as_handled()
		_dialogue_index += 1
		if _dialogue_index >= _dialogue_lines.size():
			dialogue_panel.visible = false
			GameManager.set_state(GameManager.State.PLAYING)
			if _dialogue_npc == "mara":
				MissionManager.offer_side_missions()
			if _dialogue_done.is_valid():
				_dialogue_done.call()
		else:
			_show_current_line()

func refresh_all() -> void:
	_on_objective_changed("", MissionManager.objective_text(), null)

class MiniMap:
	extends Control
	const RANGE := 130.0
	func _draw() -> void:
		var player := GameManager.player
		if player == null:
			return
		var center := size * 0.5
		var scale_px := (size.x * 0.5 - 10.0) / RANGE
		draw_circle(center, size.x * 0.5 - 4.0, Color(0.05, 0.09, 0.12, 0.85))
		draw_arc(center, size.x * 0.5 - 4.0, 0, TAU, 48, ThemeBuilder.ACCENT * Color(1, 1, 1, 0.5), 1.5)
		var pp := Vector2(player.global_position.x, player.global_position.z)
		for road in TerrainGen.roads():
			var pts: PackedVector2Array = road["points"]
			var prev: Variant = null
			for p in pts:
				var rel := (Vector2(p.x, p.y) - pp) * scale_px
				if rel.length() > size.x * 0.55:
					prev = null
					continue
				var screen := center + rel
				if prev != null:
					draw_line(prev, screen, Color(0.5, 0.52, 0.55, 0.9), 2.5)
				prev = screen
		for marker_def in [["enemies", Color(0.9, 0.25, 0.2)], ["npcs", Color(0.85, 0.85, 0.9)]]:
			for n in get_tree().get_nodes_in_group(marker_def[0]):
				if not (n is Node3D):
					continue
				if marker_def[0] == "enemies" and int(n.get("state")) == 6:
					continue
				var pos: Vector3 = n.global_position
				var rel := (Vector2(pos.x, pos.z) - pp) * scale_px
				if rel.length() > size.x * 0.5 - 8.0:
					continue
				draw_circle(center + rel, 3.0, marker_def[1])
		var marker := MissionManager.current_step()
		if not marker.is_empty() and marker.get("marker", "") != "":
			var target := WorldData.marker_position(marker["marker"])
			if target != Vector3.INF:
				var rel := (Vector2(target.x, target.z) - pp) * scale_px
				rel = rel.limit_length(size.x * 0.5 - 12.0)
				draw_circle(center + rel, 5.0, ThemeBuilder.ACCENT)
		var fwd := Vector2(-sin(player.rotation.y), -cos(player.rotation.y))
		draw_line(center, center + fwd * 12.0, Color(0.4, 0.9, 1.0), 2.5)
	func _process(_delta: float) -> void:
		queue_redraw()
