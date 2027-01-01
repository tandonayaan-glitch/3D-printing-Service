/** One-tap values for the filaments an A1 normally prints: Bambu Studio's usual settings. */
export const BED_PRESETS = [[0, 'Off'], [35, 'TPU'], [65, 'PLA'], [70, 'PETG']] as const;
export const NOZZLE_PRESETS = [[0, 'Off'], [220, 'PLA'], [230, 'TPU'], [255, 'PETG']] as const;
export const FAN_PRESETS = [[0, 'Off'], [40, 'PETG'], [100, 'PLA']] as const;
/** The same percentages as the printer's own speed modes. */
export const SPEED_PRESETS = [[50, 'Silent'], [100, 'Standard'], [124, 'Sport'], [166, 'Ludicrous']] as const;
