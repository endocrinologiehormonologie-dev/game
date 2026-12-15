class_name ThemeBuilder
extends RefCounted

const ACCENT := Color(0.95, 0.72, 0.25)
const PANEL_BG := Color(0.06, 0.09, 0.12, 0.92)
const PANEL_BG_SOLID := Color(0.06, 0.09, 0.12)
const TEXT := Color(0.92, 0.94, 0.96)
const MUTED := Color(0.65, 0.7, 0.75)

static func build_theme() -> Theme:
	var theme := Theme.new()
	var font: Font = load("res://assets/fonts/Exo2-Variable.ttf")
	if font != null:
		theme.default_font = font
	theme.default_font_size = 17

	var panel := StyleBoxFlat.new()
	panel.bg_color = PANEL_BG
	panel.border_color = ACCENT * Color(1, 1, 1, 0.35)
	panel.set_border_width_all(1)
	panel.set_corner_radius_all(6)
	panel.set_content_margin_all(14)
	theme.set_stylebox("panel", "PanelContainer", panel)
	theme.set_stylebox("panel", "Panel", panel)

	var btn_normal := StyleBoxFlat.new()
	btn_normal.bg_color = Color(0.12, 0.17, 0.22)
	btn_normal.border_color = Color(0.3, 0.4, 0.5)
	btn_normal.set_border_width_all(1)
	btn_normal.set_corner_radius_all(4)
	btn_normal.content_margin_left = 18
	btn_normal.content_margin_right = 18
	btn_normal.content_margin_top = 8
	btn_normal.content_margin_bottom = 8
	var btn_hover := btn_normal.duplicate()
	btn_hover.bg_color = Color(0.18, 0.26, 0.33)
	btn_hover.border_color = ACCENT
	var btn_pressed := btn_normal.duplicate()
	btn_pressed.bg_color = ACCENT * Color(1, 1, 1, 0.25)
	theme.set_stylebox("normal", "Button", btn_normal)
	theme.set_stylebox("hover", "Button", btn_hover)
	theme.set_stylebox("pressed", "Button", btn_pressed)
	theme.set_stylebox("focus", "Button", btn_hover)
	theme.set_color("font_color", "Button", TEXT)
	theme.set_color("font_hover_color", "Button", Color(1.0, 0.95, 0.8))

	theme.set_color("font_color", "Label", TEXT)
	theme.set_color("font_color", "RichTextLabel", TEXT)

	var progress_bg := StyleBoxFlat.new()
	progress_bg.bg_color = Color(0.1, 0.12, 0.14)
	progress_bg.set_corner_radius_all(3)
	var bar := StyleBoxFlat.new()
	bar.bg_color = ACCENT
	bar.set_corner_radius_all(3)
	theme.set_stylebox("background", "ProgressBar", progress_bg)
	theme.set_stylebox("fill", "ProgressBar", bar)

	var slider_bg := progress_bg.duplicate()
	slider_bg.set_corner_radius_all(2)
	theme.set_stylebox("slider", "HSlider", slider_bg)
	var grabber := StyleBoxFlat.new()
	grabber.bg_color = ACCENT
	grabber.set_corner_radius_all(4)
	theme.set_stylebox("grabber_area", "HSlider", grabber)

	var line := StyleBoxFlat.new()
	line.bg_color = Color(0.08, 0.11, 0.14)
	line.border_color = Color(0.3, 0.4, 0.5)
	line.set_border_width_all(1)
	line.set_content_margin_all(6)
	theme.set_stylebox("normal", "LineEdit", line)
	return theme
