class_name Menus
extends CanvasLayer

signal new_game_requested
signal continue_requested
signal load_slot_requested(slot: int)

var main_panel: Control
var pause_panel: Control
var settings_panel: Control
var saves_panel: Control
var inventory_panel: Control
var journal_panel: Control
var map_panel: Control
var game_over_panel: Control
var _settings_parent: Control

func _ready() -> void:
	layer = 10
	process_mode = Node.PROCESS_MODE_ALWAYS
	var theme := ThemeBuilder.build_theme()
	var root := Control.new()
	root.name = "MenusRoot"
	root.set_anchors_preset(Control.PRESET_FULL_RECT)
	root.theme = theme
	add_child(root)

	main_panel = _fullscreen_panel(root, "Main")
	var title := Label.new()
	title.text = "PROJECT HORIZON"
	title.add_theme_font_size_override("font_size", 52)
	title.add_theme_color_override("font_color", ThemeBuilder.ACCENT)
	title.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	var subtitle := Label.new()
	subtitle.text = "THE LOST WORLD"
	subtitle.add_theme_font_size_override("font_size", 24)
	subtitle.add_theme_color_override("font_color", ThemeBuilder.MUTED)
	subtitle.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	var vbox := VBoxContainer.new()
	vbox.set_anchors_preset(Control.PRESET_CENTER)
	vbox.position = Vector2(-140, -180)
	vbox.size = Vector2(280, 420)
	vbox.add_theme_constant_override("separation", 12)
	vbox.add_child(title)
	vbox.add_child(subtitle)
	vbox.add_child(_spacer(16))
	_menu_button(vbox, "New Game", func() -> void: new_game_requested.emit())
	_menu_button(vbox, "Continue", func() -> void: continue_requested.emit())
	_menu_button(vbox, "Load Game", func() -> void: _show_saves(false))
	_menu_button(vbox, "Settings", func() -> void: _show_settings(main_panel))
	_menu_button(vbox, "Exit", func() -> void: GameManager.quit_game())
	main_panel.add_child(vbox)
	var hint := Label.new()
	hint.text = "Aurora Bay awaits. WASD move · E interact · TAB map"
	hint.set_anchors_preset(Control.PRESET_CENTER_BOTTOM)
	hint.position = Vector2(-300, -60)
	hint.size = Vector2(600, 30)
	hint.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	hint.add_theme_color_override("font_color", ThemeBuilder.MUTED)
	main_panel.add_child(hint)

	pause_panel = _fullscreen_panel(root, "Pause")
	var pv := VBoxContainer.new()
	pv.set_anchors_preset(Control.PRESET_CENTER)
	pv.position = Vector2(-140, -190)
	pv.size = Vector2(280, 420)
	pv.add_theme_constant_override("separation", 10)
	var ptitle := Label.new()
	ptitle.text = "PAUSED"
	ptitle.add_theme_font_size_override("font_size", 34)
	ptitle.add_theme_color_override("font_color", ThemeBuilder.ACCENT)
	pv.add_child(ptitle)
	_menu_button(pv, "Resume", func() -> void: GameManager.set_state(GameManager.State.PLAYING))
	_menu_button(pv, "Inventory", func() -> void: _show_inventory())
	_menu_button(pv, "Map", func() -> void: _show_map())
	_menu_button(pv, "Missions", func() -> void: _show_journal())
	_menu_button(pv, "Save Game", func() -> void: _show_saves(true))
	_menu_button(pv, "Load Game", func() -> void: _show_saves(false))
	_menu_button(pv, "Settings", func() -> void: _show_settings(pause_panel))
	_menu_button(pv, "Main Menu", func() -> void:
		GameManager.autosave()
		GameManager.set_state(GameManager.State.MAIN_MENU))
	pause_panel.add_child(pv)

	game_over_panel = _fullscreen_panel(root, "GameOver")
	var gov := VBoxContainer.new()
	gov.set_anchors_preset(Control.PRESET_CENTER)
	gov.position = Vector2(-150, -120)
	gov.size = Vector2(300, 240)
	var gotitle := Label.new()
	gotitle.text = "YOU DIED"
	gotitle.add_theme_font_size_override("font_size", 44)
	gotitle.add_theme_color_override("font_color", Color(0.85, 0.2, 0.15))
	gotitle.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	gov.add_child(gotitle)
	_menu_button(gov, "Respawn at the beach", func() -> void:
		GameManager.respawn())
	_menu_button(gov, "Load last save", func() -> void:
		if not GameManager.continue_game():
			GameManager.respawn())
	game_over_panel.add_child(gov)

	settings_panel = _fullscreen_panel(root, "Settings")
	_settings_parent = settings_panel
	settings_panel.visible = false

	saves_panel = _fullscreen_panel(root, "Saves")
	saves_panel.visible = false
	inventory_panel = _fullscreen_panel(root, "Inventory")
	inventory_panel.visible = false
	journal_panel = _fullscreen_panel(root, "Journal")
	journal_panel.visible = false
	map_panel = _fullscreen_panel(root, "Map")
	map_panel.visible = false

	GameManager.state_changed.connect(_on_state_changed)

func _fullscreen_panel(root: Control, pname: String) -> Control:
	var panel := Control.new()
	panel.name = pname + "Panel"
	panel.set_anchors_preset(Control.PRESET_FULL_RECT)
	panel.visible = false
	var bg := ColorRect.new()
	bg.name = "BGColor"
	bg.set_anchors_preset(Control.PRESET_FULL_RECT)
	bg.color = Color(0.02, 0.04, 0.06, 0.82)
	panel.add_child(bg)
	root.add_child(panel)
	return panel

func _spacer(h: float) -> Control:
	var c := Control.new()
	c.custom_minimum_size = Vector2(0, h)
	return c

func _menu_button(parent: Container, text: String, action: Callable) -> Button:
	var b := Button.new()
	b.text = text
	b.pressed.connect(func() -> void:
		AudioManager.click()
		action.call())
	b.mouse_entered.connect(AudioManager.hover)
	parent.add_child(b)
	return b

func _close_all() -> void:
	for panel: Control in [main_panel, pause_panel, settings_panel, saves_panel, inventory_panel, journal_panel, map_panel, game_over_panel]:
		panel.visible = false

func _on_state_changed(new_state: int) -> void:
	_close_all()
	match new_state:
		GameManager.State.MAIN_MENU:
			main_panel.visible = true
			Input.set_mouse_mode(Input.MOUSE_MODE_VISIBLE)
		GameManager.State.PLAYING:
			Input.set_mouse_mode(Input.MOUSE_MODE_CAPTURED)
		GameManager.State.PAUSED:
			pause_panel.visible = true
			Input.set_mouse_mode(Input.MOUSE_MODE_VISIBLE)
		GameManager.State.INVENTORY:
			_show_inventory()
		GameManager.State.MAP_SCREEN:
			_show_map()
		GameManager.State.JOURNAL:
			_show_journal()
		GameManager.State.GAME_OVER:
			game_over_panel.visible = true
			Input.set_mouse_mode(Input.MOUSE_MODE_VISIBLE)
		_:
			pass

func _show_settings(return_panel: Control) -> void:
	_close_all()
	settings_panel.visible = true
	for child in settings_panel.get_children():
		if child is Control and child.name != "BGColor":
			child.queue_free()
	var box := VBoxContainer.new()
	box.set_anchors_preset(Control.PRESET_CENTER)
	box.position = Vector2(-260, -240)
	box.size = Vector2(520, 500)
	box.add_theme_constant_override("separation", 8)
	var stitle := Label.new()
	stitle.text = "SETTINGS"
	stitle.add_theme_font_size_override("font_size", 30)
	stitle.add_theme_color_override("font_color", ThemeBuilder.ACCENT)
	box.add_child(stitle)

	var preset_row := HBoxContainer.new()
	preset_row.add_child(_label("Graphics preset:  "))
	for preset in ["LOW", "MEDIUM", "ULTRA"]:
		var pb := Button.new()
		pb.text = preset
		pb.toggle_mode = true
		pb.button_pressed = Settings.graphics_preset == preset
		pb.pressed.connect(func() -> void:
			Settings.set_setting("graphics_preset", preset)
			_show_settings(return_panel))
		preset_row.add_child(pb)
	box.add_child(preset_row)
	var preset_note := Label.new()
	preset_note.text = "ULTRA enables volumetric fog, SSR and 4x MSAA. LOW favors frame rate."
	preset_note.add_theme_color_override("font_color", ThemeBuilder.MUTED)
	box.add_child(preset_note)

	_slider(box, "Mouse sensitivity", 0.05, 1.0, Settings.mouse_sensitivity, func(v: float) -> void:
		Settings.set_setting("mouse_sensitivity", v))
	_slider(box, "Field of view", 60.0, 100.0, Settings.fov, func(v: float) -> void:
		Settings.set_setting("fov", v))
	_slider(box, "Master volume", 0.0, 1.0, Settings.master_volume, func(v: float) -> void:
		Settings.set_setting("master_volume", v)
		AudioManager.apply_volumes())
	_slider(box, "Music volume", 0.0, 1.0, Settings.music_volume, func(v: float) -> void:
		Settings.set_setting("music_volume", v)
		AudioManager.apply_volumes())
	_slider(box, "SFX volume", 0.0, 1.0, Settings.sfx_volume, func(v: float) -> void:
		Settings.set_setting("sfx_volume", v)
		AudioManager.apply_volumes())
	var fps_check := CheckBox.new()
	fps_check.text = "Show FPS counter"
	fps_check.button_pressed = Settings.show_fps
	fps_check.toggled.connect(func(on: bool) -> void: Settings.set_setting("show_fps", on))
	box.add_child(fps_check)
	var inv_check := CheckBox.new()
	inv_check.text = "Invert mouse Y"
	inv_check.button_pressed = Settings.invert_y
	inv_check.toggled.connect(func(on: bool) -> void: Settings.set_setting("invert_y", on))
	box.add_child(inv_check)
	var back := Button.new()
	back.text = "Back"
	back.pressed.connect(func() -> void:
		AudioManager.click()
		_close_all()
		return_panel.visible = true)
	box.add_child(back)
	settings_panel.add_child(box)

func _label(text: String) -> Label:
	var l := Label.new()
	l.text = text
	return l

func _slider(parent: Container, label_text: String, minv: float, maxv: float, value: float, on_change: Callable) -> void:
	var row := HBoxContainer.new()
	var lbl := _label(label_text)
	lbl.custom_minimum_size = Vector2(200, 0)
	row.add_child(lbl)
	var slider := HSlider.new()
	slider.min_value = minv
	slider.max_value = maxv
	slider.step = (maxv - minv) / 100.0
	slider.value = value
	slider.custom_minimum_size = Vector2(240, 20)
	slider.value_changed.connect(on_change)
	row.add_child(slider)
	parent.add_child(row)

func _show_saves(saving: bool) -> void:
	_close_all()
	saves_panel.visible = true
	for child in saves_panel.get_children():
		if child is VBoxContainer:
			child.queue_free()
	var box := VBoxContainer.new()
	box.set_anchors_preset(Control.PRESET_CENTER)
	box.position = Vector2(-260, -200)
	box.size = Vector2(520, 420)
	box.add_theme_constant_override("separation", 10)
	var st := Label.new()
	st.text = "SAVE GAME" if saving else "LOAD GAME"
	st.add_theme_font_size_override("font_size", 30)
	st.add_theme_color_override("font_color", ThemeBuilder.ACCENT)
	box.add_child(st)
	for slot in range(1, SaveSystem.SLOT_COUNT + 1):
		var meta := SaveSystem.slot_meta(slot)
		var meta_text: String = "empty" if meta.is_empty() else "Day %s — %s" % [str(meta.get("day", "?")), str(meta.get("saved_at", ""))]
		var b := Button.new()
		b.text = "Slot %d  (%s)" % [slot, meta_text]
		b.disabled = (not saving) and meta.is_empty()
		b.pressed.connect(func() -> void:
			AudioManager.click()
			if saving:
				GameManager.save_game(slot)
				push_save_confirmation(slot)
				_show_saves(true)
			else:
				GameManager.continue_game(slot))
		box.add_child(b)
	if not saving and SaveSystem.slot_meta(SaveSystem.AUTOSAVE_SLOT).has("saved_at"):
		var ab := Button.new()
		var ameta := SaveSystem.slot_meta(SaveSystem.AUTOSAVE_SLOT)
		ab.text = "Autosave  (Day %s — %s)" % [str(ameta.get("day", "?")), str(ameta.get("saved_at", ""))]
		ab.pressed.connect(func() -> void: GameManager.continue_game(SaveSystem.AUTOSAVE_SLOT))
		box.add_child(ab)
	var back := Button.new()
	back.text = "Back"
	back.pressed.connect(func() -> void:
		_close_all()
		pause_panel.visible = GameManager.state == GameManager.State.PAUSED
		main_panel.visible = GameManager.state == GameManager.State.MAIN_MENU)
	box.add_child(back)
	saves_panel.add_child(box)

func push_save_confirmation(slot: int) -> void:
	if GameManager.hud != null:
		GameManager.hud.call("push_notification", "Game saved to slot %d" % slot)

func _show_inventory() -> void:
	_close_all()
	inventory_panel.visible = true
	if GameManager.state == GameManager.State.PLAYING:
		GameManager.set_state(GameManager.State.INVENTORY)
	for child in inventory_panel.get_children():
		if child is VBoxContainer:
			child.queue_free()
	var box := VBoxContainer.new()
	box.set_anchors_preset(Control.PRESET_CENTER)
	box.position = Vector2(-280, -220)
	box.size = Vector2(560, 460)
	var st := Label.new()
	st.text = "INVENTORY"
	st.add_theme_font_size_override("font_size", 30)
	st.add_theme_color_override("font_color", ThemeBuilder.ACCENT)
	box.add_child(st)
	var scroll := ScrollContainer.new()
	scroll.custom_minimum_size = Vector2(540, 320)
	var list := VBoxContainer.new()
	list.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	var items: Array = InventorySystem.to_state()
	if items.is_empty():
		list.add_child(_label("Empty. Explore Aurora Bay to find supplies."))
	for item in items:
		var row := HBoxContainer.new()
		var info := _label("%s  x%d" % [InventorySystem.data.item_name(item["id"]), item["count"]])
		info.custom_minimum_size = Vector2(260, 0)
		row.add_child(info)
		var desc := _label(InventorySystem.data.item_desc(item["id"]))
		desc.add_theme_color_override("font_color", ThemeBuilder.MUTED)
		desc.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		desc.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		row.add_child(desc)
		if InventorySystem.data.ITEM_DEFS.get(item["id"], {}).get("usable", false):
			var use_btn := Button.new()
			use_btn.text = "Use"
			use_btn.pressed.connect(func() -> void:
				if InventorySystem.use_item(item["id"]):
					var player := GameManager.player
					if player != null:
						player.call("heal", 50.0)
					AudioManager.play_ui("pickup", -6.0)
					_show_inventory())
			row.add_child(use_btn)
		list.add_child(row)
	scroll.add_child(list)
	box.add_child(scroll)
	var back := Button.new()
	back.text = "Close [I]"
	back.pressed.connect(_close_submenu)
	box.add_child(back)
	inventory_panel.add_child(box)

func _show_journal() -> void:
	_close_all()
	journal_panel.visible = true
	if GameManager.state == GameManager.State.PLAYING:
		GameManager.set_state(GameManager.State.JOURNAL)
	for child in journal_panel.get_children():
		if child is VBoxContainer:
			child.queue_free()
	var box := VBoxContainer.new()
	box.set_anchors_preset(Control.PRESET_CENTER)
	box.position = Vector2(-320, -240)
	box.size = Vector2(640, 500)
	var st := Label.new()
	st.text = "MISSIONS"
	st.add_theme_font_size_override("font_size", 30)
	st.add_theme_color_override("font_color", ThemeBuilder.ACCENT)
	box.add_child(st)
	var scroll := ScrollContainer.new()
	scroll.custom_minimum_size = Vector2(620, 360)
	var list := VBoxContainer.new()
	list.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	for i in range(MissionDefs.MAIN.size()):
		var m: Dictionary = MissionDefs.MAIN[i]
		var status := "ACTIVE" if (MissionManager.main_active and i == MissionManager.current_main_index) else ("DONE" if i < MissionManager.current_main_index or MissionManager.main_finished else "LOCKED")
		var color := ThemeBuilder.ACCENT if status == "ACTIVE" else (Color(0.5, 0.85, 0.5) if status == "DONE" else ThemeBuilder.MUTED)
		var l := _label("%s — %s  [%s]" % [m["id"], m["title"], status])
		l.add_theme_color_override("font_color", color)
		list.add_child(l)
		if status == "ACTIVE":
			var obj := _label("   " + MissionManager.objective_text())
			obj.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
			list.add_child(obj)
		var intro := _label("   " + m["intro"])
		intro.add_theme_color_override("font_color", ThemeBuilder.MUTED)
		intro.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		list.add_child(intro)
	list.add_child(_label(""))
	list.add_child(_label("SIDE MISSIONS"))
	for m: Dictionary in MissionDefs.SIDE:
		var status := "DONE" if MissionManager.side_completed.has(m["id"]) else ("ACTIVE" if MissionManager.side_progress.has(m["id"]) else "NOT STARTED")
		var l := _label("%s — %s  [%s]" % [m["id"], m["title"], status])
		l.add_theme_color_override("font_color", ThemeBuilder.ACCENT if status == "ACTIVE" else ThemeBuilder.MUTED)
		list.add_child(l)
	scroll.add_child(list)
	box.add_child(scroll)
	var back := Button.new()
	back.text = "Close [J]"
	back.pressed.connect(_close_submenu)
	box.add_child(back)
	journal_panel.add_child(box)

func _show_map() -> void:
	_close_all()
	map_panel.visible = true
	if GameManager.state == GameManager.State.PLAYING:
		GameManager.set_state(GameManager.State.MAP_SCREEN)
	for child in map_panel.get_children():
		if child is Control and child != map_panel.get_child(0):
			child.queue_free()
	var box := VBoxContainer.new()
	box.set_anchors_preset(Control.PRESET_CENTER)
	box.position = Vector2(-330, -300)
	box.size = Vector2(660, 640)
	var st := Label.new()
	st.text = "AURORA BAY — REGION MAP"
	st.add_theme_font_size_override("font_size", 26)
	st.add_theme_color_override("font_color", ThemeBuilder.ACCENT)
	box.add_child(st)
	var map_view := FullMap.new()
	map_view.custom_minimum_size = Vector2(640, 560)
	box.add_child(map_view)
	var back := Button.new()
	back.text = "Close [TAB]"
	back.pressed.connect(_close_submenu)
	box.add_child(back)
	map_panel.add_child(box)

func _close_submenu() -> void:
	_close_all()
	GameManager.set_state(GameManager.State.PLAYING)

func _unhandled_input(event: InputEvent) -> void:
	if event.is_action_pressed("pause"):
		get_viewport().set_input_as_handled()
		match GameManager.state:
			GameManager.State.PLAYING:
				GameManager.set_state(GameManager.State.PAUSED)
			GameManager.State.PAUSED, GameManager.State.MAP_SCREEN, GameManager.State.INVENTORY, GameManager.State.JOURNAL:
				_close_all()
				GameManager.set_state(GameManager.State.PLAYING)
	elif event.is_action_pressed("toggle_inventory") and GameManager.state in [GameManager.State.PLAYING, GameManager.State.INVENTORY]:
		get_viewport().set_input_as_handled()
		if GameManager.state == GameManager.State.INVENTORY:
			_close_submenu()
		else:
			_show_inventory()
	elif event.is_action_pressed("toggle_map") and GameManager.state in [GameManager.State.PLAYING, GameManager.State.MAP_SCREEN]:
		get_viewport().set_input_as_handled()
		if GameManager.state == GameManager.State.MAP_SCREEN:
			_close_submenu()
		else:
			_show_map()
	elif event.is_action_pressed("toggle_journal") and GameManager.state in [GameManager.State.PLAYING, GameManager.State.JOURNAL]:
		get_viewport().set_input_as_handled()
		if GameManager.state == GameManager.State.JOURNAL:
			_close_submenu()
		else:
			_show_journal()

class FullMap:
	extends Control
	func _draw() -> void:
		var to_map := func(world: Vector2) -> Vector2:
			return Vector2((world.x + 512.0) / 1024.0 * size.x, (world.y + 512.0) / 1024.0 * size.y)
		draw_rect(Rect2(Vector2.ZERO, size), Color(0.08, 0.14, 0.12))
		for x in range(-512, 513, 64):
			draw_line(to_map.call(Vector2(x, -512)), to_map.call(Vector2(x, 512)), Color(1, 1, 1, 0.04))
		for y in range(-512, 513, 64):
			draw_line(to_map.call(Vector2(-512, y)), to_map.call(Vector2(512, y)), Color(1, 1, 1, 0.04))
		draw_rect(Rect2(to_map.call(Vector2(-512, 340)), Vector2(size.x, size.y - to_map.call(Vector2(-512, 340)).y)), Color(0.1, 0.25, 0.4))
		for road in TerrainGen.roads():
			var pts: PackedVector2Array = road["points"]
			for i in range(pts.size() - 1):
				draw_line(to_map.call(pts[i]), to_map.call(pts[i + 1]), Color(0.55, 0.55, 0.5), 2.0)
		var river := TerrainGen.river_points()
		for i in range(river.size() - 1):
			draw_line(to_map.call(river[i]), to_map.call(river[i + 1]), Color(0.2, 0.5, 0.75), 4.0)
		for lm in WorldData.LANDMARKS:
			var p: Vector2 = to_map.call(lm["pos"])
			draw_circle(p, 4.0, ThemeBuilder.ACCENT)
			draw_string(ThemeBuilder.build_theme().default_font, p + Vector2(8, 4), lm["name"], HORIZONTAL_ALIGNMENT_LEFT, -1, 14, Color(0.9, 0.9, 0.85))
		var player := GameManager.player
		if player != null:
			var pp: Vector2 = to_map.call(Vector2(player.global_position.x, player.global_position.z))
			draw_circle(pp, 5.0, Color(0.4, 0.9, 1.0))
		var marker := MissionManager.current_step()
		if not marker.is_empty() and marker.get("marker", "") != "":
			var target := WorldData.marker_position(marker["marker"])
			if target != Vector3.INF:
				var tp: Vector2 = to_map.call(Vector2(target.x, target.z))
				draw_arc(tp, 8.0, 0, TAU, 24, Color(1.0, 0.4, 0.2), 2.5)
	func _process(_delta: float) -> void:
		queue_redraw()
