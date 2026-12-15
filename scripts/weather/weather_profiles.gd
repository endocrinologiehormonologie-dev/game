class_name WeatherProfiles
extends RefCounted

const STATES := ["CLEAR", "CLOUDY", "RAIN", "HEAVY_RAIN", "FOG", "STORM"]

const PROFILE := {
	"CLEAR": {"cloud": 0.15, "fog": 0.004, "rain": 0.0, "wind": -22.0, "sun_mul": 1.0},
	"CLOUDY": {"cloud": 0.6, "fog": 0.008, "rain": 0.0, "wind": -18.0, "sun_mul": 0.72},
	"RAIN": {"cloud": 0.8, "fog": 0.016, "rain": 0.5, "wind": -14.0, "sun_mul": 0.5},
	"HEAVY_RAIN": {"cloud": 0.95, "fog": 0.024, "rain": 1.0, "wind": -10.0, "sun_mul": 0.34},
	"FOG": {"cloud": 0.5, "fog": 0.055, "rain": 0.0, "wind": -24.0, "sun_mul": 0.55},
	"STORM": {"cloud": 1.0, "fog": 0.03, "rain": 1.0, "wind": -6.0, "sun_mul": 0.25},
}

static func validate() -> bool:
	if PROFILE.size() != STATES.size():
		return false
	for s in STATES:
		if not PROFILE.has(s):
			return false
		var p: Dictionary = PROFILE[s]
		for key in ["cloud", "fog", "rain", "wind", "sun_mul"]:
			if not p.has(key):
				return false
	return true
