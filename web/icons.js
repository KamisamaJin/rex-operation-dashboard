const paths = {
  overview:
    '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  hash: '<path d="M10 3 7 21m10-18-3 18M4 9h17M3 15h17"/>',
  layers:
    '<rect x="3" y="4" width="18" height="15" rx="3"/><path d="m10 9 5 3-5 3z"/>',
  megaphone: '<path d="m3 10 17-6v16L3 14zM7 16l1 5h3l-2-5"/>',
  users:
    '<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2m2-15a3 3 0 0 1 0 6m1 3a5 5 0 0 1 3 5"/>',
  database:
    '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v7c0 4 16 4 16 0V5M4 12v7c0 4 16 4 16 0v-7"/>',
  chart: '<path d="M3 3v17h18M7 15l4-5 4 2 5-7"/>',
  pulse: '<path d="M2 13h5l3-8 4 14 3-8h5"/>',
  bookmark: '<path d="M5 4h14v17l-7-5-7 5z"/>',
  calendar:
    '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v5m10-5v5M3 11h18"/>',
  copy: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M15 5V3H3v12h2"/>',
  upload: '<path d="M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5"/>',
  link: '<path d="m10 14 4-4m-6 3-2 2a3 3 0 0 0 4 5l4-4m-4-8 4-4a3 3 0 0 1 5 4l-2 2"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
  globe:
    '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  notes: '<path d="M5 3h14v18H5zM8 8h8m-8 4h8m-8 4h5"/>',
  settings:
    '<path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="3"/><circle cx="15" cy="17" r="3"/>',
  menu: '<path d="M3 6h18M3 12h18M3 18h18"/>',
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>',
  filter: '<path d="M3 4h18l-7 8v7l-4 2v-9z"/>',
  bag: '<path d="M4 8h16l-1 13H5zM8 8V6a4 4 0 0 1 8 0v2"/>',
  close: '<path d="m5 5 14 14m0-14L5 19"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4"/>',
};
export function icon(name) {
  return (
    '<svg aria-hidden="true" class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">' +
    (paths[name] || paths.notes) +
    "</svg>"
  );
}
export const logo =
  '<svg aria-hidden="true" viewBox="0 0 40 40" class="logo"><rect width="40" height="40" rx="12" fill="#742e49"/><g stroke="#fff4f6" fill="none" stroke-width="1.8" stroke-linecap="round"><path d="M8 24c4-7 7-7 12 0 4 6 8 6 12-1M8 18c4-7 7-7 12 0 4 6 8 6 12-1M8 12c4-7 7-7 12 0 4 6 8 6 12-1"/></g></svg>';
