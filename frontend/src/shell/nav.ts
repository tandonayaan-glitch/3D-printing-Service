import {
  Activity, CalendarDays, Coins, Eraser, Camera, Crosshair, RefreshCw, Wifi, ListChecks, Gauge, BarChart3, Box, Cable, History, LayoutDashboard, Library, ListOrdered, Move3d, Palette, Settings, ShieldCheck,
  SlidersHorizontal, Smartphone, Terminal, Upload, Wrench, CircleDot, Layers3, Video, BookOpen, type LucideIcon,
} from 'lucide-react';

export interface NavItem { path: string; label: string; icon: LucideIcon; words?: string }
export const NAV: [string, NavItem[]][] = [
  ['Overview', [
    { path: '/', label: 'Dashboard', icon: LayoutDashboard, words: 'home status' },
    { path: '/screen', label: 'Printer screen', icon: Smartphone, words: 'touchscreen settings' },
    { path: '/monitoring', label: 'Monitoring', icon: Activity, words: 'camera temperature chart' },
    { path: '/live', label: 'Live view', icon: Video, words: '3d camera watch' },
  ]],
  ['Printer', [
    { path: '/control', label: 'Controls', icon: SlidersHorizontal, words: 'temperature fan light speed calibration' },
    { path: '/movement', label: 'Motion', icon: Move3d, words: 'xyz jog home' },
    { path: '/ams', label: 'AMS lite', icon: Layers3, words: 'colour slot spool load unload filament' },
    { path: '/filament', label: 'Filament', icon: Box, words: 'extruder load unload spool' },
    { path: '/nozzles', label: 'Nozzles', icon: CircleDot },
  ]],
  ['Printer settings', [
    { path: '/ams-options', label: 'AMS options', icon: RefreshCw, words: 'auto refill retry spool insert startup remaining' },
    { path: '/options', label: 'Print options', icon: ListChecks, words: 'sound recovery tangle clumping' },
    { path: '/calibration', label: 'Calibration', icon: Crosshair, words: 'bed level vibration motor noise' },
    { path: '/camera', label: 'Camera settings', icon: Camera, words: 'timelapse recording' },
    { path: '/network', label: 'Wi-Fi & device', icon: Wifi, words: 'network ip serial firmware sd card' },
    { path: '/readings', label: 'All readings', icon: Gauge, words: 'details sensors capabilities everything' },
  ]],
  ['Prepare', [
    { path: '/colour', label: 'Colour Studio', icon: Palette, words: 'paint ams preview 3mf stl' },
    { path: '/library', label: 'Library', icon: Library, words: 'files models' },
    { path: '/upload', label: 'Upload', icon: Upload, words: 'prepare add file' },
    { path: '/queue', label: 'Queue', icon: ListOrdered },
  ]],
  ['Insights', [
    { path: '/history', label: 'History', icon: History },
    { path: '/analytics', label: 'Analytics', icon: BarChart3, words: 'statistics' },
    { path: '/calendar', label: 'Print calendar', icon: CalendarDays, words: 'month days' },
    { path: '/costs', label: 'Print costs', icon: Coins, words: 'price money filament' },
    { path: '/clears', label: 'Bed clear history', icon: Eraser, words: 'eject sweep dry run' },
    { path: '/recovery', label: 'Recovery', icon: ShieldCheck, words: 'interrupted power resume' },
    { path: '/maintenance', label: 'Maintenance', icon: Wrench },
  ]],
  ['System', [
    { path: '/connectivity', label: 'Connectivity', icon: Cable, words: 'gateway pair esp32 termux raspberry' },
    { path: '/setup', label: 'Setup guide', icon: BookOpen, words: 'raspberry pi termux android install help' },
    { path: '/console', label: 'Console', icon: Terminal, words: 'gcode mqtt' },
    { path: '/settings', label: 'Settings', icon: Settings, words: 'account password theme printer' },
  ]],
];
export const ITEMS = NAV.flatMap(([, items]) => items);
/** Each part of the app has its own colour, used by the menu and its pages. */
export const HUES: Record<string, string> = { Overview: '#6366f1', Printer: '#f97316', 'Printer settings': '#8b5cf6', Prepare: '#ec4899', Insights: '#10b981', System: '#0ea5e9' };
export const hueOf = (path: string) => HUES[NAV.find(([, items]) => items.some((i) => i.path === path))?.[0] ?? 'Overview'];
