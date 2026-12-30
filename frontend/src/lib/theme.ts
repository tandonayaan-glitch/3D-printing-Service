export const ACCENTS: [string, string][] = [['iris', '#5457d6'], ['blue', '#2563eb'], ['emerald', '#059669'], ['pink', '#db2777'], ['orange', '#ea580c']];

const read = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
export const write = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* not persisted */ } };
export const stored = read;

export function setAccent(name: string) {
  document.documentElement.dataset.accent = name;
  write('accent', name);
}
export function toggleTheme() {
  const dark = !document.documentElement.classList.contains('dark');
  document.documentElement.classList.toggle('dark', dark);
  write('theme', dark ? 'dark' : 'light');
}
export function initTheme() {
  const theme = read('theme');
  document.documentElement.classList.toggle('dark', theme ? theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.accent = read('accent') ?? 'iris';
}
