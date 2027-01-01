export interface Tray {
  id: number; label: string; material: string | null; name: string | null; color: string | null;
  nozzle_min: number | null; nozzle_max: number | null;
  /** Percent left on a tagged spool; null when the printer cannot know. */
  remain?: number | null;
}
export interface Telemetry {
  updated_at: number | null; firmware: string | null; gcode_state: string | null; busy: boolean;
  stage: string | null; job_name: string | null; progress: number | null; prepare_percent: number | null;
  layer: number | null; total_layers: number | null; remaining_min: number | null;
  nozzle_temp: number | null; nozzle_target: number | null; bed_temp: number | null; bed_target: number | null;
  part_fan: number | null; hotend_fan: number | null; speed_level: number | null; speed_name: string | null;
  speed_percent: number | null; light_on: boolean | null; nozzle_diameter: number | null;
  nozzle_type: string | null; sdcard: boolean | null; wifi_signal: string | null;
  homed: { x: boolean; y: boolean; z: boolean } | null; developer_mode: boolean | null;
  trays: Tray[]; active_tray: number | null; skipped_objects: number[];
  errors: { code: string; kind: string; url: string | null }[];
}
export type Capabilities = Record<string, { available: boolean; reason: string | null }>;
export interface Status {
  via: { type: 'direct' | 'gateway'; name: string; online?: boolean; hardware?: string | null };
  capabilities: Capabilities;
  configured: boolean; connected: boolean; simulated: boolean; error: string | null;
  connected_since: number | null; telemetry: Telemetry;
}
export interface Live {
  status: Status | null; plate_clear: boolean; motion_busy: number;
  transfer: { name: string; sent: number; total: number } | null;
}
export interface Plate {
  index: number; print_seconds: number | null; weight_g: number | null; layers: number | null;
  layer_height: number | null; nozzle_diameter: number | null; bed_type: string | null; max_z?: number | null;
  printer_model: string | null; thumbnail: string | null; warnings: string[]; errors: string[];
  objects: { id: number; name: string }[];
  filaments: { id: number; material: string | null; color: string | null; used_g: number | null }[];
}
export interface PrintRecord {
  id: number; file_id: number | null; name: string; state: string; source: string; simulated: number; started_at: number;
  duration_s: number | null; filament_g: number | null; error: string | null; plate: number | null;
}
export interface LibraryFile {
  id: number; name: string; size: number; folder_id: number | null; uploaded_at: number;
  meta: { plates: Plate[] }; printed_ok: number; printed_failed: number; print_count: number;
  simulated_ok: number; simulated_failed: number; last_printed?: number | null; history?: PrintRecord[];
}
export interface QueueItem {
  id: number; file_id: number; plate: number; file_name: string; copies: number | null;
  completed: number; failed: number; remaining: number | null; state: string; priority: number;
  print_seconds: number | null; weight_g: number | null; has_thumbnail: boolean; simulated?: number; options?: { auto_next?: boolean };
}
export interface Queue {
  paused: boolean; reason: string | null; plate_clear: boolean; items: QueueItem[];
  active: number | null; next: number | null; remaining_seconds: number; remaining_grams: number;
  has_unlimited: boolean; estimate_incomplete: boolean; clear_failed?: boolean;
}
export interface AppEvent { id: number; ts: number; kind: string; level: string; message: string }
