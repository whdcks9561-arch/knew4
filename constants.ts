
export const CANVAS_WIDTH = 400;
export const CANVAS_HEIGHT = 600;

export const GRAVITY = 0.5;
export const JUMP_STRENGTH = -14; 
export const MOVE_SPEED = 5;
export const FRICTION = 0.8;

export const PLAYER_SIZE = 40;
export const PLATFORM_WIDTH = 85; 
export const PLATFORM_HEIGHT = 15;
export const PLATFORM_GAP_MIN = 60; 
export const PLATFORM_GAP_MAX = 110;

// Power-Up Configuration
export const POWERUP_SIZE = 20;
export const POWERUP_DURATION = 10000; // 10 seconds for timed abilities
export const POWERUP_SPAWN_CHANCE = 0.1; // 10% chance per platform

// Background Logo URL
export const BACKGROUND_LOGO_URL = '';

// Background Music URL
export const BACKGROUND_MUSIC_URL = 'https://commondatastorage.googleapis.com/codeskulptor-demos/pyman_assets/ateapill.ogg';

export const COLORS = {
  yellowBody: '#FCD34D', // tailwind amber-300
  yellowDark: '#D97706', // tailwind amber-600
  blueBody: '#5EEAD4',   // tailwind teal-300
  blueDark: '#0D9488',   // tailwind teal-600
  lightning: '#FFFFFF',
  text: '#1F2937',
  platform: '#94A3B8',   // tailwind slate-400
  bg: '#0F172A',         // tailwind slate-900
  
  // PowerUp Colors
  shield: '#60A5FA',     // Blue-400
  doubleJump: '#A78BFA', // Violet-400
  multiplier: '#FBBF24', // Amber-400
  giant: '#10B981',      // Emerald-500
  booster: '#EF4444'     // Red-500
};
