// Selectable runners for Thumb Sprint — shared by the screen (3D models) and the
// phone controller (picker). `hat` drives a small 3D accessory on the screen side.
export const CHARACTERS = [
  { id: 'sprinter', name: 'Sprinter', emoji: '🏃', color: '#a3e635', accent: '#0a0c08', hat: 'band' },
  { id: 'blaze',    name: 'Blaze',    emoji: '🔥', color: '#fb923c', accent: '#7c2d12', hat: 'spikes' },
  { id: 'volt',     name: 'Volt',     emoji: '⚡', color: '#fde047', accent: '#0a0c08', hat: 'antenna' },
  { id: 'rosa',     name: 'Rosa',     emoji: '🌸', color: '#f472b6', accent: '#831843', hat: 'cap' },
  { id: 'aqua',     name: 'Aqua',     emoji: '💧', color: '#38bdf8', accent: '#0c4a6e', hat: 'halo' },
  { id: 'nova',     name: 'Nova',     emoji: '🌟', color: '#c084fc', accent: '#3b0764', hat: 'horns' },
];

export const CHAR_BY_ID = Object.fromEntries(CHARACTERS.map(c => [c.id, c]));

// Fallback so a runner always has a look even before the player picks one.
export function charFor(id, index = 0) {
  return CHAR_BY_ID[id] || CHARACTERS[index % CHARACTERS.length];
}
