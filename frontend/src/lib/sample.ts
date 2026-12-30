import type { Telemetry } from './types';

/** Made-up readings used only to show the dashboard layout while no printer is connected.
 *  They are always labelled as sample data and never enable a control. */
export const SAMPLE: Telemetry = {
  updated_at: null, firmware: null, gcode_state: 'RUNNING', busy: true, stage: 'Printing', job_name: 'Sample_vase',
  progress: 62, prepare_percent: 100, layer: 93, total_layers: 150, remaining_min: 18,
  nozzle_temp: 219.6, nozzle_target: 220, bed_temp: 60, bed_target: 60, part_fan: 100, hotend_fan: 100,
  speed_level: 2, speed_name: 'Standard', speed_percent: 100, light_on: true, nozzle_diameter: 0.4, nozzle_type: 'stainless_steel',
  sdcard: true, wifi_signal: null, homed: null, developer_mode: null, active_tray: 0, skipped_objects: [], errors: [],
  trays: ['#E63946', '#1D4ED8', '#FFD60A', '#F8FAFC'].map((color, id) => ({ id, label: `AMS 1 slot ${id + 1}`, material: 'PLA', name: null, color, nozzle_min: 190, nozzle_max: 240 })),
};

export const sampleTrend = (target: number, start: number) =>
  Array.from({ length: 40 }, (_, i) => Math.round((start + (target - start) * Math.min(1, i / 14) + Math.sin(i) * 0.6) * 10) / 10);
