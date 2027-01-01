import {
  Activity, BarChart3, Box, Cable, History, LayoutDashboard, Library, ListOrdered, Move3d, Palette, Settings, ShieldCheck,
  SlidersHorizontal, Terminal, Upload, Wrench, CircleDot, Layers3, Video, BookOpen, type LucideIcon,
} from 'lucide-react';

export interface NavItem { path: string; label: string; icon: LucideIcon; words?: string }
export const NAV: [string, NavItem[]][] = [
  ['Overview', [
    { path: '/', label: 'Dashboard', icon: LayoutDashboard, words: 'home status' },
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
  ['Prepare', [
    { path: '/colour', label: 'Colour Studio', icon: Palette, words: 'paint ams preview 3mf stl' },
    { path: '/library', label: 'Library', icon: Library, words: 'files models' },
    { path: '/upload', label: 'Upload', icon: Upload, words: 'prepare add file' },
    { path: '/queue', label: 'Queue', icon: ListOrdered },
  ]],
  ['Insights', [
    { path: '/history', label: 'History', icon: History },
    { path: '/analytics', label: 'Analytics', icon: BarChart3, words: 'statistics' },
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
