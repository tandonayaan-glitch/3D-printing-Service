/* Fake server. Nothing here talks to a printer or a network. */
const now = () => Date.now() / 1000;
const caps = Object.fromEntries(['telemetry', 'temperature_control', 'fan_control', 'light_control', 'speed_control', 'print_control',
  'xyz_movement', 'extruder', 'filament_change', 'calibration', 'print_options', 'console_gcode', 'print_start', 'file_upload',
  'file_storage', 'camera'].map((k) => [k, { available: true, reason: null }]));

const t = {
  updated_at: now(), firmware: '01.09.00.00', gcode_state: 'RUNNING', busy: true, stage: 'Printing', job_name: 'Planter_pot_demo',
  progress: 37, prepare_percent: 100, layer: 74, total_layers: 200, remaining_min: 96, nozzle_temp: 219.8, nozzle_target: 220,
  bed_temp: 60, bed_target: 60, part_fan: 100, hotend_fan: 100, speed_level: 2, speed_name: 'Standard', speed_percent: 100,
  light_on: true, nozzle_diameter: 0.4, nozzle_type: 'stainless_steel', sdcard: true, wifi_signal: '-48dBm',
  homed: { x: true, y: true, z: true }, developer_mode: true, active_tray: 254, skipped_objects: [] as number[], errors: [] as never[],
  trays: [...([['PLA', '#E63946'], ['PLA', '#1D4ED8'], ['PLA', '#FFD60A'], ['PETG', '#F8FAFC']] as const).map(([material, color], id) => (
    { id, label: `AMS 1 slot ${id + 1}`, material: material as string, name: null, color: color as string, nozzle_min: 190, nozzle_max: 240 })),
  { id: 254, label: 'External spool', material: 'PLA', name: null, color: '#2BA84A', nozzle_min: 190, nozzle_max: 240 }],
};
let plateClear = false;
let queuePaused = false;
const history: { id: number; ts: number; action: string; status: string }[] = [];

const plate = (name: string, seconds: number, grams: number) => ({
  index: 1, print_seconds: seconds, weight_g: grams, layers: 200, layer_height: 0.2, nozzle_diameter: 0.4, bed_type: 'Textured PEI Plate',
  printer_model: 'Bambu Lab A1', thumbnail: null, warnings: [], errors: [], objects: [1, 2, 3].map((n) => ({ id: n, name: `${name} ${n}` })),
  filaments: [{ id: 1, material: 'PLA', color: '#E63946', used_g: grams * 0.7 }, { id: 2, material: 'PLA', color: '#1D4ED8', used_g: grams * 0.3 }], max_z: 30,
});
const toolpath = () => {
  const tools: Record<string, number[]> = { '0': [], '1': [] };
  for (let layer = 1; layer <= 120; layer++) {
    [32 + 6 * Math.sin(layer / 22), 18 + 4 * Math.cos(layer / 15)].forEach((r, tool) => {
      for (let a = 0; a < 40; a++) {
        const at = (k: number) => [128 + r * Math.cos((k / 40) * 6.2832), 128 + r * Math.sin((k / 40) * 6.2832), layer * 0.25];
        tools[tool].push(...at(a), ...at(a + 1));
      }
    });
  }
  return { tools, layers: 120, layer_step: 1, segments: 9600 };
};
const file = (id: number, name: string, seconds: number, grams: number, ok: number) => ({
  id, name: `${name}.gcode.3mf`, size: 2_400_000, folder_id: null, uploaded_at: now() - id * 86400, meta: { plates: [plate(name, seconds, grams)] },
  printed_ok: ok, printed_failed: id === 3 ? 1 : 0, print_count: ok, simulated_ok: 0, simulated_failed: 0,
});
const files = [file(1, 'Planter pot', 9200, 64, 6), file(2, 'Cable clip', 1500, 4.2, 22), file(3, 'Phone stand', 5400, 31, 3)];
const item = (id: number, f: (typeof files)[number], copies: number | null, completed: number, state: string) => ({
  id, file_id: f.id, plate: 1, file_name: f.name, copies, completed, failed: 0, remaining: copies === null ? null : copies - completed,
  state, priority: 0, print_seconds: f.meta.plates[0].print_seconds, weight_g: f.meta.plates[0].weight_g, has_thumbnail: false,
});
const queue = [item(1, files[0], 4, 1, 'active'), item(2, files[1], 10, 0, 'pending'), item(3, files[2], null, 2, 'pending')].map((job) => ({ ...job, simulated: 1 }));
const prints = Array.from({ length: 8 }, (_, i) => ({
  id: 20 - i, file_id: files[i % 3].id, name: files[i % 3].name, state: i === 5 ? 'failed' : 'success', source: 'studio', simulated: 0,
  started_at: now() - (i + 1) * 40000, duration_s: files[i % 3].meta.plates[0].print_seconds, filament_g: files[i % 3].meta.plates[0].weight_g, error: null, plate: 1,
}));
const temps = () => Array.from({ length: 120 }, (_, i) => {
  const k = Math.min(1, i / 30);
  return { ts: now() - (120 - i) * 15, nozzle: 24 + 196 * k + Math.sin(i) * 0.4, nozzle_target: 220, bed: 24 + 36 * Math.min(1, i / 40), bed_target: 60, fan: i > 40 ? 100 : 0 };
});

const at = { x: 128, y: 128, z: 100 };
const behaviour = { realistic: false, random_faults: false };

function get(path: string): unknown {
  const route = path.split('?')[0];
  if (route.endsWith('/toolpath')) return toolpath();
  const one = files.find((f) => route === `/files/${f.id}`);
  if (one) return { ...one, history: [] };
  const table: Record<string, () => unknown> = {
    '/sim': () => ({ active: true, online: true, powered: true, gateway_down: false, speed: 60, state: t.gcode_state, can_resume_on_screen: false, ...behaviour }),
    '/filament/materials': () => ['PLA', 'PLA-CF', 'PETG', 'TPU', 'ABS', 'ASA', 'PC', 'PA', 'PVA'].map((name) => ({ name, nozzle_min: 190, nozzle_max: 260 })),
    '/auth/state': () => ({ configured: true, authenticated: true, username: 'demo', csrf: 'demo', needs_setup_token: false }),
    '/auth/attempts': () => ({ devices: [], recent: [] }),
    '/auth/sessions': () => [{ created_at: now() - 3600, last_seen: now(), current: true }],
    '/queue': () => ({ paused: queuePaused, reason: queuePaused ? 'Paused by you' : null, plate_clear: plateClear, items: queue, active: 1, next: 1,
      remaining_seconds: 2 * 9180 + 10 * 1500 + (t.remaining_min ?? 0) * 60, remaining_grams: 234, has_unlimited: true, estimate_incomplete: false, clear_failed: false }),
    '/files': () => ({ files, folders: [] }), '/history': () => prints, '/temperatures': temps, '/presets': () => [],
    '/events': () => [{ id: 2, ts: now() - 900, kind: 'print', level: 'info', message: 'Sent Planter pot to the printer' }],
    '/motion/history': () => ({ busy_seconds: 0, items: history, position: { ...at } }),
    '/motion/eject/history': () => [{ ts: now() - 5400, action: 'Dry run of tall bed clear for 82 mm', status: 'acked' }],
    '/motion/eject': () => ({ allowed: false, dry_run_done: false, simulated: true, last_print: { name: 'Planter pot.gcode.3mf', height: 82, area: { x_from: 98, x_to: 158, y_to: 158 } } }),
    '/nozzles': () => ({ reported: { diameter: 0.4, material: 'stainless_steel' }, items: [{ id: 1, diameter: 0.4, material: 'stainless_steel', label: 'Stock', installed_at: now() - 4e6, active: 1, print_seconds: 410000, filament_g: 1850, notes: '' }] }),
    '/spools': () => [{ id: 1, name: 'PLA Green', material: 'PLA', color: '#2ba84a', total_g: 1000, used_g: 420, cost: null, active: 1, notes: '' }],
    '/maintenance': () => ({ print_hours: 114, items: [{ id: 1, task: 'Wash build plate with dish soap', interval_prints: 10, prints_since: 11, interval_hours: null, interval_days: 14, hours_since: 31, days_since: 9, notes: '', due: true }, { id: 2, task: 'Grease Z lead screws', interval_prints: null, prints_since: 48, interval_hours: 300, interval_days: 90, hours_since: 114, days_since: 40, notes: 'Bambu: every 3 months.', due: false }] }),
    '/analytics': () => ({ totals: { total: 48, success: 44, failed: 3, cancelled: 1, unknown: 0, hours: 114.5, grams: 1850, success_rate: 93.6, average_hours: 2.4, longest_hours: 9.5 },
      weekdays: [7, 5, 8, 6, 9, 4, 9], problems: [{ name: 'Phone stand.gcode.3mf', state: 'failed', error: 'Demo: print failed', started_at: now() - 90000 }],
      weekly: [['W49', 18], ['W50', 31], ['W51', 26], ['W52', 39]].map(([period, hours]) => ({ period, hours, success: 11, failed: 1 })),
      monthly: [['2026-10', 36], ['2026-11', 51], ['2026-12', 67]].map(([period, hours]) => ({ period, hours, success: 15, failed: 1 })),
      top: [{ name: 'Cable clip', count: 22 }, { name: 'Planter pot', count: 6 }, { name: 'Phone stand', count: 3 }] }),
    '/recovery': () => ({ state: 'PRINTING', active: true, resume_in: null, events: [], settings: { auto_reconnect: true, auto_resume: false, approved_codes: [], max_attempts: 2, retry_delay_s: 60, recovery_window_min: 60, notify: true },
      session: { attempts: 0, result: null, interrupted_at: null, interruption: null, record: { name: t.job_name, state: 'printing' }, last: { progress: t.progress, layer: t.layer, total_layers: t.total_layers, nozzle_target: 220, bed_target: 60, at: now() } } }),
    '/console/state': () => ({ enabled: false }), '/console/commands': () => [],
    '/gateways': () => ({ items: [], selected: null, labels: {}, direct_configured: true }),
    '/printer/config': () => ({ configured: true, simulator: true, host: '', serial: '', verify_tls: true, has_access_code: false }),
    '/printer/diagnostics': () => ({ connected: true, error: null, firmware: t.firmware, developer_mode: true, wifi_signal: t.wifi_signal, sdcard: true, last_report: now(), camera_error: null, modules: [], log: [{ ts: now(), message: 'Demo data' }] }),
  };
  return table[route]?.();
}

/* The few actions that visibly change something; the rest say they are unavailable. */
function post(path: string, body: Record<string, unknown>): boolean {
  if (path === '/control/bed') t.bed_target = t.bed_temp = Number(body.value);
  else if (path === '/control/nozzle') t.nozzle_target = t.nozzle_temp = Number(body.value);
  else if (path === '/control/fan') t.part_fan = Number(body.value);
  else if (path === '/filament/slot') { const tray = t.trays.find((x) => x.id === body.tray_id); if (tray) Object.assign(tray, { material: String(body.material), color: String(body.color) }); }
  else if (path === '/sim/print') Object.assign(t, { gcode_state: 'RUNNING', busy: true, stage: 'Printing', progress: 0, layer: 0 });
  else if (path === '/sim/action' && body.action === 'filament_runout') Object.assign(t, { gcode_state: 'PAUSE', stage: 'Filament runout' });
  else if (path === '/sim/action' && (body.action === 'finish' || body.action === 'fail')) Object.assign(t, { gcode_state: body.action === 'finish' ? 'FINISH' : 'FAILED', busy: false, progress: 100 });
  else if (path === '/control/preheat') { t.nozzle_target = t.nozzle_temp = body.material === 'PLA' ? 220 : body.material === 'TPU' ? 230 : 255; t.bed_target = t.bed_temp = body.material === 'PLA' ? 65 : body.material === 'TPU' ? 35 : 70; }
  else if (path === '/control/cooldown') { t.nozzle_target = t.bed_target = t.part_fan = 0; }
  else if (path === '/sim/options') Object.assign(behaviour, body);
  else if (path === '/filament/change') t.active_tray = body.load ? Number(body.tray_id) : 255;
  else if (['/printer/sync', '/motion/park', '/filament/ams-action', '/filament/read-tag', '/filament/ams-settings', '/control/option'].includes(path)) return true;
  else if (path === '/control/skip-objects') t.skipped_objects = [...t.skipped_objects, ...(body.ids as number[])];
  else if (path === '/control/light') t.light_on = Boolean(body.on);
  else if (path === '/control/speed-level') {
    t.speed_level = Number(body.level);
    [t.speed_name, t.speed_percent] = ([['Silent', 50], ['Standard', 100], ['Sport', 124], ['Ludicrous', 166]] as const)[t.speed_level - 1] as [string, number];
  } else if (['/control/pause', '/control/resume', '/control/stop'].includes(path)) {
    t.gcode_state = path.endsWith('pause') ? 'PAUSE' : path.endsWith('resume') ? 'RUNNING' : 'IDLE';
    t.busy = t.gcode_state !== 'IDLE';
    t.stage = t.gcode_state === 'PAUSE' ? 'Paused by user' : 'Printing';
  } else if (path === '/motion/jog' || path === '/motion/home') {
    if (t.busy) throw new Error('Jogging is disabled during a print. Press Stop print first.');
    if (path.endsWith('jog')) {
      const axis = String(body.axis) as 'x' | 'y' | 'z';
      const to = at[axis] + Number(body.distance);
      if (to < 0 || to > 256) throw new Error(`${axis.toUpperCase()} would leave the printer's travel`);
      at[axis] = Math.round(to * 100) / 100;
    }
    history.unshift({ id: history.length + 1, ts: now(), status: 'demo', action: path.endsWith('home') ? `Home ${body.axes || 'all'}` : `Jog ${String(body.axis).toUpperCase()} ${body.distance} mm` });
  } else if (path === '/motion/home-centre') {
    if (t.busy) throw new Error('Homing is disabled during a print. Press Stop print first.');
    Object.assign(at, { x: 128, y: 128, z: 100 });
  } else if (path === '/motion/eject') {
    if (t.busy) throw new Error('A print is running. Stop it first.');
  } else if (path === '/plate/clear') plateClear = true;
  else if (path === '/queue/pause' || path === '/queue/resume') queuePaused = path.endsWith('pause');
  else return false;
  return true;
}

const reply = (data: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } }));
window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
  const path = String(input).replace(/^.*?\/api/, '');
  const unavailable = () => reply({ detail: { code: 'refused', message: 'Not available in this demo (no server or printer behind it).' } }, 409);
  if ((init?.method ?? 'GET') === 'GET') { const data = get(path); return data === undefined ? unavailable() : reply(data); }
  try {
    return post(path, typeof init?.body === 'string' ? JSON.parse(init.body) : {}) ? reply({ ok: true }) : unavailable();
  } catch (error) { return reply({ detail: { code: 'refused', message: (error as Error).message } }, 409); }
};

class DemoSocket {
  onopen?: () => void; onmessage?: (m: { data: string }) => void; onclose?: () => void;
  private timer: ReturnType<typeof setInterval>;
  constructor() {
    const send = () => {
      if (t.gcode_state === 'RUNNING') {
        t.progress = t.progress >= 99 ? 1 : t.progress + 0.25;
        t.layer = Math.round(t.progress * 2);
        t.remaining_min = Math.round((100 - t.progress) * 1.5);
      }
      const telemetry = { ...t, progress: Math.floor(t.progress), updated_at: now() };
      this.onmessage?.({ data: JSON.stringify({ type: 'status', plate_clear: plateClear, motion_busy: 0, transfer: null,
        status: { configured: true, connected: true, simulated: true, error: null, connected_since: now() - 3600, via: { type: 'direct', name: 'Demo data' }, capabilities: caps, telemetry } }) });
    };
    setTimeout(() => { this.onopen?.(); send(); }, 50);
    this.timer = setInterval(send, 1000);
  }
  close() { clearInterval(this.timer); }
}
window.WebSocket = DemoSocket as unknown as typeof WebSocket;
export {};
