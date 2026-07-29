// Shared game registry — metadata used by both the screen menu and the controllers.
// Each game ships two modules: /screen/games/<id>.js and /play/games/<id>.js
export const GAMES = [
  {
    id: 'thumb-sprint',
    title: 'Thumb Sprint',
    tagline: 'Tap left–right–left to sprint. First past the line wins.',
    emoji: '🏃',
    color: '#f472b6',
    minPlayers: 1,
    controller: 'sprint',
  },
  {
    id: 'combo-clash',
    title: 'Combo Clash',
    tagline: 'Punch, kick & combo. 1v1 or fight the CPU. Last one standing wins.',
    emoji: '🥊',
    color: '#ef4444',
    minPlayers: 1,
    controller: 'fighter',
  },
  {
    id: 'tap-battle',
    title: 'Tap Battle',
    tagline: 'Mash the button. First to the finish wins.',
    emoji: '⚡',
    color: '#fb923c',
    minPlayers: 1,
    controller: 'button',
  },
  {
    id: 'quiz-rush',
    title: 'Quiz Rush',
    tagline: 'Answer fast, answer right. Speed = points.',
    emoji: '🧠',
    color: '#a3e635',
    minPlayers: 1,
    controller: 'choices',
  },
  {
    id: 'orbit-rush',
    title: 'Orbit Rush',
    tagline: 'Steer your ship and grab the most stars.',
    emoji: '🚀',
    color: '#fbbf24',
    minPlayers: 1,
    controller: 'joystick',
  },
  {
    id: 'sling-storm',
    title: 'Sling Storm',
    tagline: 'Stretch the slingshot, aim the arc & burst balloons. Beat the CPU — most pops wins.',
    emoji: '🎯',
    color: '#34d399',
    minPlayers: 1,
    controller: 'sling',
  },
  {
    id: 'cricket',
    title: 'Cricket Clash',
    tagline: 'Bat or bowl in a floodlit 3D stadium. 1v1 or take on the CPU — most runs wins.',
    emoji: '🏏',
    color: '#22d3ee',
    minPlayers: 1,
    controller: 'cricket',
  },
];

export const GAME_BY_ID = Object.fromEntries(GAMES.map(g => [g.id, g]));
