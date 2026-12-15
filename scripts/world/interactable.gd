class_name Interactable
extends Node3D

signal interacted(interact_id: String)

var interact_id: String = ""
var prompt_text: String = "Interact"
var one_shot: bool = false
var enabled: bool = true
var on_interact: Callable = Callable()

func setup(id: String, prompt: String) -> void:
	interact_id = id
	prompt_text = prompt
	add_to_group("interactable")

func can_interact() -> bool:
	return enabled and not (one_shot and used)

var used: bool = false

func interact() -> void:
	if not can_interact():
		return
	used = true
	if on_interact.is_valid():
		on_interact.call()
	MissionManager.on_interacted(interact_id)
	interacted.emit(interact_id)
