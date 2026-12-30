"""Generic filament presets the printer knows (ids from Bambu Studio's filament list)."""

# material -> (tray_info_idx, nozzle min C, nozzle max C)
MATERIALS = {
    "PLA": ("GFL99", 190, 240),
    "PLA-CF": ("GFL98", 210, 240),
    "PETG": ("GFG99", 220, 260),
    "PETG-CF": ("GFG98", 240, 270),
    "TPU": ("GFU99", 200, 250),
    "ABS": ("GFB99", 240, 270),
    "ASA": ("GFB98", 240, 270),
    "PC": ("GFC99", 260, 280),
    "PA": ("GFN99", 260, 290),
    "PVA": ("GFS99", 190, 250),
    "HIPS": ("GFS98", 220, 270),
}
