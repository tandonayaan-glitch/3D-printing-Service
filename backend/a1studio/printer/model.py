"""Bambu Lab A1 facts. Sources are listed in RESEARCH.md."""

MODEL_NAME = "Bambu Lab A1"
MODEL_ID = "N2S"            # printer_model_id written into sliced files
SERIAL_PREFIX = "039"
BUILD_VOLUME = {"x": 256.0, "y": 256.0, "z": 256.0}
NOZZLE_MAX = 300
BED_MAX = 100
NOZZLE_DIAMETERS = (0.2, 0.4, 0.6, 0.8)
NOZZLE_MATERIALS = ("stainless_steel", "hardened_steel")
SPEED_LEVELS = {1: ("Silent", 50), 2: ("Standard", 100), 3: ("Sport", 124), 4: ("Ludicrous", 166)}

# push_status "stg_cur" values (from ha-bambulab / Bambu Studio)
STAGES = {
    0: "Printing", 1: "Bed levelling", 2: "Heatbed preheating", 3: "Vibration compensation",
    4: "Changing filament", 5: "Paused (M400)", 6: "Paused: filament runout", 7: "Heating hotend",
    8: "Calibrating extrusion", 11: "Identifying build plate", 13: "Homing",
    14: "Cleaning nozzle", 16: "Paused by user", 17: "Paused: front cover", 19: "Flow calibration",
    20: "Paused: nozzle temperature fault", 21: "Paused: bed temperature fault",
    22: "Unloading filament", 23: "Paused: skipped step", 24: "Loading filament",
    25: "Motor noise calibration", 26: "Paused: AMS lost", 27: "Paused: hotend fan speed low",
    30: "Paused by G-code", 34: "Paused: first layer error", 35: "Paused: nozzle clog",
}
