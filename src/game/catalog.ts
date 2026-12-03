export const AURAS = [
    { name: "Eternal",   chance: 2000000, color: 0xFFF7C7, hex: "#FFF7C7", style: 'genesis',  speed: 0.62, cutscene: 'ascendant' },
    { name: "Parallax",  chance: 1250000, color: 0x8BE9FD, hex: "#8BE9FD", style: 'nebula',   speed: 0.58, cutscene: 'ascendant' },
    { name: "Aurora",    chance: 800000,  color: 0x7DFFB2, hex: "#7DFFB2", style: 'eclipse',  speed: 0.53, cutscene: 'ascendant' },
    { name: "Genesis",   chance: 500000,  color: 0xE8F4FF, hex: "#E8F4FF", style: 'genesis',  speed: 0.55, cutscene: 'genesis'  },
    { name: "Prism",     chance: 400000,  color: 0xFFB7FF, hex: "#FFB7FF", style: 'omega',    speed: 0.47, cutscene: 'ascendant' },
    { name: "Nebula",    chance: 300000,  color: 0xFF3399, hex: "#FF3399", style: 'nebula',   speed: 0.48, cutscene: 'nebula'   },
    { name: "Eclipse",   chance: 250000,  color: 0x9933FF, hex: "#9933FF", style: 'eclipse',  speed: 0.44, cutscene: 'eclipse'  },
    { name: "Omega",     chance: 100000,  color: 0xFF0000, hex: "#FF0000", style: 'omega',    speed: 0.30, cutscene: 'omega'     },
    { name: "Supernova", chance: 50000,   color: 0xFF8800, hex: "#FF8800", style: 'supernova', speed: 0.26, cutscene: 'supernova' },
    { name: "Void",      chance: 25000,   color: 0xAA44FF, hex: "#AA44FF", style: 'divine',   speed: 0.22, cutscene: 'void'      },
    { name: "Galactic",  chance: 10000,   color: 0x8A2BE2, hex: "#8A2BE2", style: 'divine',   speed: 0.18, cutscene: 'classic'   },
    { name: "Celestial", chance: 7500,    color: 0x00FFFF, hex: "#00FFFF", style: 'divine',   speed: 0.15, cutscene: 'classic'   },
    { name: "Divine",    chance: 5000,    color: 0xFFFFFF, hex: "#FFFFFF", style: 'divine',   speed: 0.12, cutscene: 'classic'   },
    { name: "Immortal",  chance: 2500,    color: 0xFF4500, hex: "#FF4500", style: 'complex',  speed: 0.10, cutscene: 'ascendant', cutsceneChance: true },
    { name: "Emberveil", chance: 1800,   color: 0xFF7043, hex: "#FF7043", style: 'complex',  speed: 0.095, cutscene: 'ascendant', cutsceneChance: true },
    { name: "Mythic",    chance: 1000,    color: 0xFF00FF, hex: "#FF00FF", style: 'complex',  speed: 0.08, cutscene: 'ascendant', cutsceneChance: true },
    { name: "Legendary", chance: 500,     color: 0xFFD700, hex: "#FFD700", style: 'diamond',  speed: 0.06 },
    { name: "Tar",       chance: 160,     color: 0x4B3869, hex: "#4B3869", style: 'basic',    speed: 0.045 },
    { name: "Epic",      chance: 100,     color: 0x800080, hex: "#800080", style: 'diamond',  speed: 0.05 },
    { name: "Flutter",   chance: 80,      color: 0xF7A8FF, hex: "#F7A8FF", style: 'ring',     speed: 0.038 },
    { name: "Moss",      chance: 40,      color: 0x72D572, hex: "#72D572", style: 'basic',    speed: 0.028 },
    { name: "Rare",      chance: 25,      color: 0x00BFFF, hex: "#00BFFF", style: 'ring',     speed: 0.03 },
    { name: "Drift",     chance: 20,      color: 0xA9D6FF, hex: "#A9D6FF", style: 'ring',     speed: 0.022 },
    { name: "Glimmer",   chance: 12,      color: 0xFFE6A3, hex: "#FFE6A3", style: 'basic',    speed: 0.016 },
    { name: "Good",      chance: 10,      color: 0xFFFF00, hex: "#FFFF00", style: 'basic',    speed: 0.01 },
    { name: "Basic",     chance: 1,       color: 0xFFFFFF, hex: "#ffffff", style: 'none',     speed: 0    }
];

export const CRAFTABLES = {
    moonCharm:   { name: 'Moon Charm',   color: '#9c8cff', cost: [['Good', 8], ['Rare', 1]], effect: 'luck' },
    tideCompass: { name: 'Tide Compass', color: '#56d8ff', cost: [['Rare', 4], ['Epic', 1]], effect: 'speed' },
    emberSigil:  { name: 'Ember Sigil',  color: '#ff7043', cost: [['Epic', 2], ['Legendary', 1]], effect: 'grand25' },
    voidLantern: { name: 'Void Lantern', color: '#bf7bff', cost: [['Divine', 1], ['Rare', 5]], effect: 'grand100' },
    prismCore:   { name: 'Prism Core',   color: '#ffb7ff', cost: [['Mythic', 1], ['Legendary', 2]], effect: 'grand500' }
};

export const GLOVES = {
    breeze: { name: 'Breeze Gloves', color: '#9fdfff', luck: 1, speed: 1.18, cost: [['Basic', 10], ['Good', 2]] },
    tar: { name: 'Tar Gloves', color: '#9b78c8', luck: 1.35, speed: 0.92, cost: [['Good', 10], ['Rare', 2]] },
    astral: { name: 'Astral Gloves', color: '#f6d5ff', luck: 1.8, speed: 1.25, cost: [['Epic', 2], ['Legendary', 1]] }
};
