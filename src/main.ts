import * as THREE from "three";
import { AURAS, CRAFTABLES, GLOVES } from "./game/catalog";
import { advanceQuestProgress, createInitialQuestProgress, FIRST_STEPS_TARGETS, isFirstStepsComplete, normalizeQuestProgress } from "./game/quests";
import { renderAuraList } from "./ui/inventory";
import { ablyRoom, playersChannel, getAnonymousClientId, initAblyRealtime } from "./network/ably";

// The legacy game uses many ID-based DOM widgets and CDN-provided Ably globals.
const byId = (id: string): any => document.getElementById(id);
declare const AblyPubSub: any;
declare const AblyChat: any;
declare global {
    interface Window {
        AblyPubSub: any; AblyChat: any; ABLY_TOKEN_ENDPOINT?: string;
        webkitAudioContext?: any; _rollEvent: any;
        toggleFilter: any; deleteItem: any; equipItem: any; useCraftable: any; usePotion: any;
        tradeGrandLuck: any; tradeLuck: any; tradeSpeed: any; craftItem: any; craftGlove: any; equipGlove: any;
    }
}


/** ============================================================
 *  AUDIO ENGINE  (Web Audio API — no external files needed)
 * ============================================================ */
let audioCtx = null;
let musicPlaying = true;
let musicNodes: any = {};

function getAudioCtx() {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    return audioCtx;
}

function playRouletteTick(pitchVariance = 0) {
    const ctx = getAudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.type = 'square';
    osc.frequency.setValueAtTime(1800 + pitchVariance * 600, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(400, ctx.currentTime + 0.04);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.04);
    osc.start(ctx.currentTime);
    osc.stop(ctx.currentTime + 0.05);
}

function playWinChime(aura) {
    const ctx = getAudioCtx();
    const rarityScale = Math.log10(aura.chance + 1) / 4;
    const baseFreq = 300 + rarityScale * 900;
    const numHarmonics = Math.floor(1 + rarityScale * 4);
    for (let h = 0; h < numHarmonics; h++) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.type = h === 0 ? 'sine' : 'triangle';
        osc.frequency.setValueAtTime(baseFreq * (h + 1), ctx.currentTime + h * 0.06);
        osc.frequency.exponentialRampToValueAtTime(baseFreq * (h + 1) * 1.5, ctx.currentTime + h * 0.06 + 0.15);
        gain.gain.setValueAtTime(0.0, ctx.currentTime + h * 0.06);
        gain.gain.linearRampToValueAtTime(0.15 / (h + 1), ctx.currentTime + h * 0.06 + 0.05);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + h * 0.06 + 0.6);
        osc.start(ctx.currentTime + h * 0.06);
        osc.stop(ctx.currentTime + h * 0.06 + 0.7);
    }
}

function playCutsceneFanfare(aura) {
    const ctx = getAudioCtx();
    const freqs = [261.63, 329.63, 392.00, 523.25];
    freqs.forEach((f, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, ctx.currentTime + i * 0.12);
        gain.gain.setValueAtTime(0.0, ctx.currentTime + i * 0.12);
        gain.gain.linearRampToValueAtTime(0.18, ctx.currentTime + i * 0.12 + 0.15);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.12 + 2.0);
        osc.start(ctx.currentTime + i * 0.12);
        osc.stop(ctx.currentTime + i * 0.12 + 2.2);
    });
    const boom = ctx.createOscillator();
    const bGain = ctx.createGain();
    boom.connect(bGain);
    bGain.connect(ctx.destination);
    boom.type = 'sine';
    boom.frequency.setValueAtTime(80, ctx.currentTime);
    boom.frequency.exponentialRampToValueAtTime(30, ctx.currentTime + 0.4);
    bGain.gain.setValueAtTime(0.4, ctx.currentTime);
    bGain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.5);
    boom.start(ctx.currentTime);
    boom.stop(ctx.currentTime + 0.6);
}

/** Void cutscene sound — deep eerie drone with crackling */
function playVoidFanfare() {
    const ctx = getAudioCtx();
    // Deep resonant drone
    [55, 110, 82.5].forEach((f, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.type = i === 0 ? 'sawtooth' : 'sine';
        osc.frequency.setValueAtTime(f, ctx.currentTime + i * 0.3);
        gain.gain.setValueAtTime(0, ctx.currentTime + i * 0.3);
        gain.gain.linearRampToValueAtTime(0.1, ctx.currentTime + i * 0.3 + 0.5);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.3 + 4.5);
        osc.start(ctx.currentTime + i * 0.3);
        osc.stop(ctx.currentTime + i * 0.3 + 5);
    });
    // High ethereal shimmer
    [880, 1320, 1760].forEach((f, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, ctx.currentTime + 0.8 + i * 0.2);
        gain.gain.setValueAtTime(0, ctx.currentTime + 0.8 + i * 0.2);
        gain.gain.linearRampToValueAtTime(0.04, ctx.currentTime + 0.8 + i * 0.2 + 0.1);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.8 + i * 0.2 + 2);
        osc.start(ctx.currentTime + 0.8 + i * 0.2);
        osc.stop(ctx.currentTime + 0.8 + i * 0.2 + 2.5);
    });
}

/** Supernova cutscene sound — explosive burst building to glory */
function playSupernovaFanfare() {
    const ctx = getAudioCtx();
    // Initial white noise explosion
    const bufLen = ctx.sampleRate * 0.3;
    const nBuf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const nd = nBuf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) nd[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / bufLen, 0.5);
    const nSrc = ctx.createBufferSource();
    const nGain = ctx.createGain();
    nSrc.buffer = nBuf;
    nSrc.connect(nGain);
    nGain.connect(ctx.destination);
    nGain.gain.value = 0.5;
    nSrc.start(ctx.currentTime);

    // Rising triumphant horns
    [196, 246.94, 293.66, 392].forEach((f, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(f * 0.5, ctx.currentTime + 0.2 + i * 0.15);
        osc.frequency.linearRampToValueAtTime(f, ctx.currentTime + 0.2 + i * 0.15 + 0.3);
        gain.gain.setValueAtTime(0, ctx.currentTime + 0.2 + i * 0.15);
        gain.gain.linearRampToValueAtTime(0.12, ctx.currentTime + 0.2 + i * 0.15 + 0.3);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.2 + i * 0.15 + 2.5);
        osc.start(ctx.currentTime + 0.2 + i * 0.15);
        osc.stop(ctx.currentTime + 0.2 + i * 0.15 + 3);
    });

    // Sub bass impact
    const sub = ctx.createOscillator();
    const subGain = ctx.createGain();
    sub.connect(subGain);
    subGain.connect(ctx.destination);
    sub.type = 'sine';
    sub.frequency.setValueAtTime(60, ctx.currentTime);
    sub.frequency.exponentialRampToValueAtTime(20, ctx.currentTime + 0.5);
    subGain.gain.setValueAtTime(0.6, ctx.currentTime);
    subGain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.8);
    sub.start(ctx.currentTime);
    sub.stop(ctx.currentTime + 1);
}

/** Omega cutscene sound — reality-shattering climax, all frequencies */
function playOmegaFanfare() {
    const ctx = getAudioCtx();
    // All 7 notes of a major scale simultaneously — overwhelming
    const scale = [261.63, 293.66, 329.63, 349.23, 392.00, 440.00, 493.88, 523.25];
    scale.forEach((f, i) => {
        ['sine', 'triangle', 'square'].forEach((type, j) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.type = type;
            osc.frequency.setValueAtTime(f * (j === 2 ? 2 : 1), ctx.currentTime + i * 0.05);
            gain.gain.setValueAtTime(0, ctx.currentTime + i * 0.05);
            gain.gain.linearRampToValueAtTime(0.03, ctx.currentTime + i * 0.05 + 0.1);
            gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.05 + 3.5);
            osc.start(ctx.currentTime + i * 0.05);
            osc.stop(ctx.currentTime + i * 0.05 + 4);
        });
    });
    // Massive bass hit
    [30, 40, 50].forEach((f, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.type = 'sine';
        osc.frequency.value = f;
        gain.gain.setValueAtTime(0.3, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 1.5);
        osc.start(ctx.currentTime);
        osc.stop(ctx.currentTime + 2);
    });
    // Rapid arpeggiated shimmer
    for (let i = 0; i < 20; i++) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.type = 'sine';
        osc.frequency.value = 1000 + Math.random() * 3000;
        const t = ctx.currentTime + i * 0.07;
        gain.gain.setValueAtTime(0.04, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
        osc.start(t);
        osc.stop(t + 0.2);
    }
}

function playPickup(type) {
    const ctx = getAudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    if (type === 'clover') {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(660, ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(1320, ctx.currentTime + 0.12);
    } else if (type === 'seashell') {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(880, ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(1760, ctx.currentTime + 0.1);
    } else {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(440, ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.08);
        osc.frequency.exponentialRampToValueAtTime(1320, ctx.currentTime + 0.16);
    }
    gain.gain.setValueAtTime(0.18, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.2);
    osc.start(ctx.currentTime);
    osc.stop(ctx.currentTime + 0.25);
}

function playUIClick() {
    const ctx = getAudioCtx();
    const buf = ctx.createBuffer(1, ctx.sampleRate * 0.05, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / data.length, 3);
    }
    const src = ctx.createBufferSource();
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 2000;
    filter.Q.value = 0.5;
    src.buffer = buf;
    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    gain.gain.value = 0.25;
    src.start();
}

let tickIntervalId = null;
function startRouletteTicks(durationMs, speedMult) {
    if (tickIntervalId) clearInterval(tickIntervalId);
    const startTime = performance.now();
    let lastTick = 0;
    function scheduleTick() {
        const elapsed = performance.now() - startTime;
        const progress = Math.min(elapsed / durationMs, 1);
        const eased = 1 - Math.pow(1 - progress, 3);
        const curve = Math.sin(eased * Math.PI);
        const interval = 180 - curve * 140;
        if (elapsed - lastTick >= interval) {
            playRouletteTick(Math.random());
            lastTick = elapsed;
        }
        if (progress < 1) {
            tickIntervalId = setTimeout(scheduleTick, 16);
        }
    }
    tickIntervalId = setTimeout(scheduleTick, 16);
}

function stopRouletteTicks() {
    if (tickIntervalId) { clearTimeout(tickIntervalId); tickIntervalId = null; }
}

function startMusic() {
    const ctx = getAudioCtx();
    musicNodes = {};
    if (!musicPlaying) return;
    const master = ctx.createGain();
    master.gain.value = 0.22;
    master.connect(ctx.destination);
    musicNodes.master = master;
    const convolver = ctx.createConvolver();
    const irLen = ctx.sampleRate * 2.5;
    const irBuf = ctx.createBuffer(2, irLen, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
        const d = irBuf.getChannelData(ch);
        for (let i = 0; i < irLen; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / irLen, 2);
    }
    convolver.buffer = irBuf;
    convolver.connect(master);
    const dry = ctx.createGain();
    dry.gain.value = 0.6;
    dry.connect(master);
    const wet = ctx.createGain();
    wet.gain.value = 0.4;
    wet.connect(convolver);
    const penta = [130.81, 155.56, 174.61, 196.00, 233.08, 261.63, 311.13, 349.23, 392.00, 466.16];
    const bpm = 72;
    const beatDur = 60 / bpm;
    function makePad(freq, startDelay, durSeconds) {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        osc.connect(g); g.connect(dry); g.connect(wet);
        const t0 = ctx.currentTime + startDelay;
        g.gain.setValueAtTime(0, t0);
        g.gain.linearRampToValueAtTime(0.07, t0 + 0.8);
        g.gain.setValueAtTime(0.07, t0 + durSeconds - 0.8);
        g.gain.linearRampToValueAtTime(0, t0 + durSeconds);
        osc.start(t0); osc.stop(t0 + durSeconds + 0.1);
    }
    function makeBass(freq, startDelay) {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.value = freq / 2;
        osc.connect(g); g.connect(dry);
        const t0 = ctx.currentTime + startDelay;
        g.gain.setValueAtTime(0, t0);
        g.gain.linearRampToValueAtTime(0.12, t0 + 0.1);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + beatDur * 1.5);
        osc.start(t0); osc.stop(t0 + beatDur * 2);
    }
    function makePluck(freq, startDelay) {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.value = freq;
        osc.connect(g); g.connect(dry); g.connect(wet);
        const t0 = ctx.currentTime + startDelay;
        g.gain.setValueAtTime(0.10, t0);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + beatDur * 2.5);
        osc.start(t0); osc.stop(t0 + beatDur * 3);
    }
    const bufSize = ctx.sampleRate * 2;
    const noiseBuf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
    const noiseData = noiseBuf.getChannelData(0);
    for (let i = 0; i < bufSize; i++) noiseData[i] = Math.random() * 2 - 1;
    const noiseNode = ctx.createBufferSource();
    noiseNode.buffer = noiseBuf;
    noiseNode.loop = true;
    const noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = 'bandpass';
    noiseFilter.frequency.value = 800;
    noiseFilter.Q.value = 0.3;
    const noiseGain = ctx.createGain();
    noiseGain.gain.value = 0.018;
    noiseNode.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(master);
    noiseNode.start();
    musicNodes.noise = noiseNode;
    const loopBars = 8;
    const loopDur = beatDur * 4 * loopBars;
    function scheduleLoop(offset) {
        makePad(penta[0], offset, beatDur * 8);
        makePad(penta[4], offset + beatDur, beatDur * 6);
        makePad(penta[2], offset + beatDur * 3, beatDur * 6);
        for (let b = 0; b < loopBars * 2; b += 2) {
            const noteIdx = [0, 2, 4, 2][Math.floor(b / 2) % 4];
            makeBass(penta[noteIdx], offset + b * beatDur);
        }
        const melody = [7, 6, 8, 5, 9, 7, 6, 5, 7, 8, 6, 9];
        melody.forEach((noteIdx, i) => {
            makePluck(penta[noteIdx % penta.length], offset + i * beatDur * 2.7);
        });
        if (musicPlaying) {
            musicNodes.loopTimeout = setTimeout(() => scheduleLoop(0), loopDur * 1000 - 200);
        }
    }
    scheduleLoop(0);
    musicNodes.ctx = ctx;
}

function stopMusic() {
    if (musicNodes.noise) { try { musicNodes.noise.stop(); } catch(e){} }
    if (musicNodes.loopTimeout) clearTimeout(musicNodes.loopTimeout);
    if (musicNodes.master) {
        const ctx = getAudioCtx();
        musicNodes.master.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.5);
    }
    musicNodes = {};
}

function toggleMusic() {
    musicPlaying = !musicPlaying;
    byId('music-btn').innerText = `🎵 Music: ${musicPlaying ? 'ON' : 'OFF'}`;
    if (musicPlaying) startMusic();
    else stopMusic();
}

/** ============================================================
 *  SCENE SETUP
 * ============================================================ */
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x070b18);
scene.fog = new THREE.Fog(0x070b18, 38, 190); 

const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
const renderer = new THREE.WebGLRenderer({ antialias: true });
const MAX_RENDER_PIXEL_RATIO = 1.5;
function resizeRenderer() {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_RENDER_PIXEL_RATIO));
    renderer.setSize(window.innerWidth, window.innerHeight);
}
resizeRenderer();
document.body.appendChild(renderer.domElement);

const ambientLight = new THREE.AmbientLight(0x7184b7, 0.28);
scene.add(ambientLight);
const dirLight = new THREE.DirectionalLight(0x9db9ff, 0.32);
dirLight.position.set(20, 40, 20);
scene.add(dirLight);

const terrainHeightMap = {};
const spawnPoints = []; 
const islandRadius = 120; 
const SPAWN_EXCLUSION_ZONES = [
    { x: 55, z: 45, radius: 6 }, { x: -58, z: -45, radius: 6 },
    { x: 70, z: 0, radius: 6.5 }, { x: 0, z: -70, radius: 6.5 },
    { x: 7, z: 15, radius: 2.2 }
];

function buildTerrain() {
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const grass = new THREE.MeshLambertMaterial({ color: 0x183b35, emissive: 0x061511, emissiveIntensity: 0.3 });
    const highGrass = new THREE.MeshLambertMaterial({ color: 0x23524a, emissive: 0x0b201b, emissiveIntensity: 0.32 });
    const sand = new THREE.MeshLambertMaterial({ color: 0x5c5360, emissive: 0x17121e, emissiveIntensity: 0.22 });
    const counts = { grass: 0, highGrass: 0, sand: 0 };
    for (let x = -islandRadius; x <= islandRadius; x++) {
        for (let z = -islandRadius; z <= islandRadius; z++) {
            const dist = Math.sqrt(x * x + z * z);
            if (dist >= islandRadius) continue;

            const edge = Math.max(0, Math.min(1, (islandRadius - dist) / 22));
            const broad = Math.sin(x / 20) * 2.5 + Math.cos(z / 25) * 2.2;
            const detail = Math.sin((x + z) / 8) * 0.9 + Math.cos((x - z) / 11) * 0.75;
            const ridge = Math.sin(x / 38 + Math.cos(z / 31)) * 1.8;
            let y = Math.max(0, Math.floor(1 + edge * (4.5 + broad + detail + ridge)));
            if (dist < 9) y = Math.max(y, 3);
            if (dist > islandRadius - 10) y = Math.min(y, 1);

            terrainHeightMap[`${x},${z}`] = y;
            const isSand = dist > islandRadius - 13 || y <= 1;
            const blockedForSpawn = SPAWN_EXCLUSION_ZONES.some(zone => (x - zone.x) ** 2 + (z - zone.z) ** 2 < zone.radius ** 2);
            if (!blockedForSpawn) spawnPoints.push({ x, y, z, isSand });
            counts[y >= 7 ? 'highGrass' : (isSand ? 'sand' : 'grass')]++;
        }
    }

    const batches = {
        grass: new THREE.InstancedMesh(geo, grass, counts.grass),
        highGrass: new THREE.InstancedMesh(geo, highGrass, counts.highGrass),
        sand: new THREE.InstancedMesh(geo, sand, counts.sand)
    };
    const offsets = { grass: 0, highGrass: 0, sand: 0 };
    const dummy = new THREE.Object3D();
    for (let x = -islandRadius; x <= islandRadius; x++) {
        for (let z = -islandRadius; z <= islandRadius; z++) {
            const y = terrainHeightMap[`${x},${z}`];
            if (y === undefined) continue;
            const dist = Math.sqrt(x * x + z * z);
            const isSand = dist > islandRadius - 13 || y <= 1;
            const kind = y >= 7 ? 'highGrass' : (isSand ? 'sand' : 'grass');
            dummy.position.set(x, (y + 1) / 2 - 0.5, z);
            dummy.scale.set(1, y + 1, 1);
            dummy.updateMatrix();
            batches[kind].setMatrixAt(offsets[kind]++, dummy.matrix);
        }
    }
    Object.values(batches).forEach(batch => {
        batch.instanceMatrix.needsUpdate = true;
        batch.computeBoundingSphere();
        scene.add(batch);
    });
}
buildTerrain();
const landSpawnPoints = spawnPoints.filter(point => !point.isSand);
const beachSpawnPoints = spawnPoints.filter(point => point.isSand);

const water = new THREE.Mesh(
    new THREE.PlaneGeometry(900, 900),
    new THREE.MeshBasicMaterial({ color: 0x101d48, transparent: true, opacity: 0.88 })
);
water.rotation.x = -Math.PI / 2;
water.position.y = -0.2;
scene.add(water);

const playerGroup = new THREE.Group();
const skinMat = new THREE.MeshLambertMaterial({color: 0xffdcb1});
const shirtMat = new THREE.MeshLambertMaterial({color: 0x2980b9});
const pantsMat = new THREE.MeshLambertMaterial({color: 0x2c3e50});
const head = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), skinMat);
head.position.y = 1.35;
playerGroup.add(head);
const torso = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.7, 0.3), shirtMat);
torso.position.y = 0.75;
playerGroup.add(torso);
const leftArmGroup = new THREE.Group();
leftArmGroup.position.set(-0.45, 1.0, 0);
const leftArm = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.6, 0.25), skinMat);
leftArm.position.y = -0.25;
leftArmGroup.add(leftArm);
playerGroup.add(leftArmGroup);
const rightArmGroup = new THREE.Group();
rightArmGroup.position.set(0.45, 1.0, 0);
const rightArm = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.6, 0.25), skinMat);
rightArm.position.y = -0.25;
rightArmGroup.add(rightArm);
playerGroup.add(rightArmGroup);
const leftLegGroup = new THREE.Group();
leftLegGroup.position.set(-0.15, 0.4, 0);
const leftLeg = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.4, 0.25), pantsMat);
leftLeg.position.y = -0.2;
leftLegGroup.add(leftLeg);
playerGroup.add(leftLegGroup);
const rightLegGroup = new THREE.Group();
rightLegGroup.position.set(0.15, 0.4, 0);
const rightLeg = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.4, 0.25), pantsMat);
rightLeg.position.y = -0.2;
rightLegGroup.add(rightLeg);
playerGroup.add(rightLegGroup);
const avatarBones = { leftArm: leftArmGroup, rightArm: rightArmGroup, leftLeg: leftLegGroup, rightLeg: rightLegGroup };
const auraGroup = new THREE.Group();
playerGroup.add(auraGroup);
const auraLight = new THREE.PointLight(0xffffff, 0, 6);
auraLight.position.y = 1;
playerGroup.add(auraLight);
scene.add(playerGroup);
playerGroup.position.set(0, 15, 5);

// Remote player avatars are lightweight copies rendered locally from Ably presence.
const remotePlayers = new Map();
let lastPresenceUpdate = 0;
let lastPublishedPresence: { x: number; y: number; z: number; yaw: number; moving: boolean } | null = null;
const playersOnlineLabel = byId('players-online');
function makeRemoteAvatar(clientId) {
    const group = new THREE.Group();
    const hue = [...clientId].reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) >>> 0, 7) % 360;
    const shirt = new THREE.MeshLambertMaterial({ color: new THREE.Color(`hsl(${hue}, 65%, 52%)`) });
    const skin = new THREE.MeshLambertMaterial({ color: 0xffdcb1 });
    const pants = new THREE.MeshLambertMaterial({ color: 0x2c3e50 });
    const addPart = (geometry, material, x, y, z) => { const mesh = new THREE.Mesh(geometry, material); mesh.position.set(x,y,z); group.add(mesh); return mesh; };
    addPart(new THREE.BoxGeometry(.5,.5,.5), skin, 0,1.35,0);
    addPart(new THREE.BoxGeometry(.6,.7,.3), shirt, 0,.75,0);
    addPart(new THREE.BoxGeometry(.23,.58,.23), skin, -.43,.75,0);
    addPart(new THREE.BoxGeometry(.23,.58,.23), skin, .43,.75,0);
    addPart(new THREE.BoxGeometry(.25,.42,.25), pants, -.15,.19,0);
    addPart(new THREE.BoxGeometry(.25,.42,.25), pants, .15,.19,0);
    const canvas = document.createElement('canvas'); canvas.width = 256; canvas.height = 64;
    const ctx = canvas.getContext('2d'); ctx.fillStyle = 'rgba(0,0,0,.65)'; ctx.roundRect(4,5,248,54,14); ctx.fill();
    ctx.font = 'bold 24px Arial'; ctx.textAlign = 'center'; ctx.fillStyle = '#fff';
    const label = clientId.startsWith('player-') ? `Player ${clientId.slice(-4)}` : clientId;
    ctx.fillText(label.slice(0,18),128,40);
    const texture = new THREE.CanvasTexture(canvas);
    const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map:texture, transparent:true, depthTest:false }));
    tag.position.y = 2.05; tag.scale.set(2.4,.6,1); group.add(tag);
    group.userData.walkParts = group.children.slice(2,6);
    scene.add(group); return group;
}
function updateRemotePlayer(member) {
    if (!member || !member.clientId || member.clientId === getAnonymousClientId()) return;
    const data = member.data || {};
    if (![data.x,data.y,data.z].every(Number.isFinite)) return;
    let avatar = remotePlayers.get(member.clientId);
    if (!avatar) { avatar = makeRemoteAvatar(member.clientId); remotePlayers.set(member.clientId, avatar); }
    const target = new THREE.Vector3(data.x,data.y,data.z);
    avatar.position.lerp(target, .55);
    if (Number.isFinite(data.yaw)) avatar.rotation.y = data.yaw;
    avatar.userData.lastSeen = performance.now();
    avatar.userData.moving = !!data.moving;
    const count = remotePlayers.size + 1;
    if (playersOnlineLabel) playersOnlineLabel.textContent = `🟢 ${count} player${count===1?'':'s'} online`;
}
function removeRemotePlayer(clientId) {
    const avatar = remotePlayers.get(clientId); if (!avatar) return;
    scene.remove(avatar);
    avatar.traverse(obj => { if (obj.geometry) obj.geometry.dispose(); if (obj.material) { if (obj.material.map) obj.material.map.dispose(); obj.material.dispose(); } });
    remotePlayers.delete(clientId);
    if (playersOnlineLabel) { const count=remotePlayers.size+1; playersOnlineLabel.textContent=`🟢 ${count} player${count===1?'':'s'} online`; }
}
function publishPlayerPosition(force=false) {
    if (!playersChannel || !playersChannel.presence || !gameStarted) return;
    const now=performance.now(); if (!force && now-lastPresenceUpdate<100) return;
    const data={x:playerGroup.position.x,y:playerGroup.position.y,z:playerGroup.position.z,yaw:playerGroup.rotation.y,moving:velocity.lengthSq()>.5};
    if (!force && lastPublishedPresence &&
        Math.abs(data.x-lastPublishedPresence.x) < 0.04 &&
        Math.abs(data.y-lastPublishedPresence.y) < 0.04 &&
        Math.abs(data.z-lastPublishedPresence.z) < 0.04 &&
        Math.abs(data.yaw-lastPublishedPresence.yaw) < 0.035 &&
        data.moving === lastPublishedPresence.moving) return;
    lastPresenceUpdate=now;
    lastPublishedPresence={...data};
    playersChannel.presence.update(data).catch(err=>console.warn('Player position sync failed',err));
}


const npcGroup = new THREE.Group();
const npcBody = new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.2, 0.6), new THREE.MeshLambertMaterial({color: 0x8A2BE2}));
npcBody.position.y = 0.6;
const npcHead = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), new THREE.MeshLambertMaterial({color: 0xFFD700}));
npcHead.position.y = 1.45;
npcGroup.add(npcBody);
npcGroup.add(npcHead);
const npcGroundY = terrainHeightMap[`12,4`] || 1;
npcGroup.position.set(12, npcGroundY + 0.5, 4);
scene.add(npcGroup);

const gloveNpcGroup = new THREE.Group();
const gloveNpcBody = new THREE.Mesh(new THREE.BoxGeometry(0.85, 1.3, 0.65), new THREE.MeshLambertMaterial({ color: 0x176b86, emissive: 0x061d2a }));
gloveNpcBody.position.y = 0.65;
const gloveNpcHead = new THREE.Mesh(new THREE.SphereGeometry(0.34, 12, 12), new THREE.MeshLambertMaterial({ color: 0x9fdfff, emissive: 0x163c55 }));
gloveNpcHead.position.y = 1.55;
const gloveNpcOrb = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.06, 8, 24), new THREE.MeshBasicMaterial({ color: 0x7ec8e3, transparent: true, opacity: 0.8 }));
gloveNpcOrb.position.y = 1.1;
gloveNpcOrb.rotation.x = Math.PI / 2;
gloveNpcGroup.add(gloveNpcBody, gloveNpcHead, gloveNpcOrb);
const gloveNpcGroundY = terrainHeightMap[`-12,16`] || 1;
gloveNpcGroup.position.set(-12, gloveNpcGroundY + 0.5, 16);
scene.add(gloveNpcGroup);

/** ============================================================
 *  NIGHT ISLAND DECORATIONS
 * ============================================================ */
const mapDecorations = [];
const solidMapColliders: Array<{ x: number; z: number; radius: number; minY: number; maxY: number }> = [];
const PLAYER_COLLIDER_RADIUS = 0.42;
const PLAYER_COLLIDER_HEIGHT = 1.8;
const decorMaterials = {
    trunk: new THREE.MeshLambertMaterial({ color: 0x241a2b, emissive: 0x08050c }),
    leaf: new THREE.MeshLambertMaterial({ color: 0x183d45, emissive: 0x07151b }),
    rock: new THREE.MeshLambertMaterial({ color: 0x343852, emissive: 0x0b0d1b }),
    crystal: new THREE.MeshBasicMaterial({ color: 0x5b8cff, transparent: true, opacity: 0.68 }),
    ruin: new THREE.MeshLambertMaterial({ color: 0x45405a, emissive: 0x100d1c }),
    gold: new THREE.MeshBasicMaterial({ color: 0xffbf57, transparent: true, opacity: 0.86 }),
    hutWood: new THREE.MeshLambertMaterial({ color: 0x6b493b, emissive: 0x160e0b }),
    hutTrim: new THREE.MeshLambertMaterial({ color: 0xb68155, emissive: 0x21140a }),
    hutRoof: new THREE.MeshLambertMaterial({ color: 0x4d3947, emissive: 0x120c16 }),
    hill: new THREE.MeshLambertMaterial({ color: 0x315547, emissive: 0x0b1b16 }),
    hillTop: new THREE.MeshLambertMaterial({ color: 0x456b50, emissive: 0x10251a }),
    boardFace: new THREE.MeshLambertMaterial({ color: 0x654635, emissive: 0x1d1008 })
};
const structureBoxGeometry = new THREE.BoxGeometry(1, 1, 1);
const hutRoofGeometry = new THREE.ConeGeometry(3.35, 2.2, 4, 1);
const hillGeometry = new THREE.ConeGeometry(5.5, 4.5, 8, 1);
const hillCapGeometry = new THREE.ConeGeometry(3.0, 1.8, 7, 1);
const questBoardGroup = new THREE.Group();

function addDecoration(group, x, z, y) {
    group.position.set(x, y, z);
    group.userData.baseY = y;
    scene.add(group);
    mapDecorations.push(group);
}

function addTree(x, z) {
    const y = terrainHeightMap[`${x},${z}`];
    if (y === undefined) return;
    const tree = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.28, 1.8, 7), decorMaterials.trunk);
    trunk.position.y = 0.9;
    const crown = new THREE.Mesh(new THREE.ConeGeometry(1.15, 2.8, 7), decorMaterials.leaf);
    crown.position.y = 2.45;
    tree.add(trunk, crown);
    addDecoration(tree, x, z, y);
    solidMapColliders.push({ x, z, radius: 0.42, minY: y, maxY: y + 1.8 });
}

function addRock(x, z, scale = 1) {
    const y = terrainHeightMap[`${x},${z}`];
    if (y === undefined) return;
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.7, 0), decorMaterials.rock);
    rock.scale.set(scale * 1.35, scale * 0.75, scale);
    rock.rotation.set(Math.random(), Math.random(), Math.random());
    addDecoration(rock, x, z, y + 0.3 * scale);
    solidMapColliders.push({ x, z, radius: 0.72 * scale, minY: y, maxY: y + 0.9 * scale });
}

function addCrystalCluster(x, z) {
    const y = terrainHeightMap[`${x},${z}`];
    if (y === undefined) return;
    const cluster = new THREE.Group();
    for (let i = 0; i < 3; i++) {
        const shard = new THREE.Mesh(new THREE.OctahedronGeometry(0.35 + i * 0.08), decorMaterials.crystal);
        shard.position.set((i - 1) * 0.35, 0.45 + i * 0.12, (i % 2) * 0.22);
        shard.scale.y = 1.8 + i * 0.3;
        shard.rotation.z = (i - 1) * 0.25;
        cluster.add(shard);
    }
    cluster.userData.crystal = true;
    addDecoration(cluster, x, z, y);
    solidMapColliders.push({ x, z, radius: 0.62, minY: y, maxY: y + 1.55 });
}

function addRuin(x, z) {
    const y = terrainHeightMap[`${x},${z}`];
    if (y === undefined) return;
    const ruin = new THREE.Group();
    for (let i = 0; i < 3; i++) {
        const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.8 + (i % 2) * 0.7, 0.55), decorMaterials.ruin);
        pillar.position.set((i - 1) * 1.2, pillar.geometry.parameters.height / 2, (i === 1 ? 0.25 : -0.15));
        pillar.rotation.y = (i - 1) * 0.12;
        ruin.add(pillar);
        solidMapColliders.push({
            x: x + (i - 1) * 1.2,
            z: z + (i === 1 ? 0.25 : -0.15),
            radius: 0.44,
            minY: y,
            maxY: y + pillar.geometry.parameters.height
        });
    }
    const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 10), decorMaterials.gold);
    lantern.position.y = 2.3;
    ruin.add(lantern);
    ruin.userData.lantern = lantern;
    addDecoration(ruin, x, z, y);
}

function addStructureBox(parent, material, x, y, z, sx, sy, sz, geometry = structureBoxGeometry) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    if (geometry === structureBoxGeometry) mesh.scale.set(sx, sy, sz);
    parent.add(mesh);
    return mesh;
}

function addHut(x, z, roofMaterial = decorMaterials.hutRoof) {
    const groundY = terrainHeightMap[`${x},${z}`];
    if (groundY === undefined) return;
    const hut = new THREE.Group();
    addStructureBox(hut, decorMaterials.hutWood, 0, 0.12, 0, 5, 0.24, 4.6);
    addStructureBox(hut, decorMaterials.hutWood, 0, 1.2, -1.95, 4.5, 2.2, 0.3);
    addStructureBox(hut, decorMaterials.hutWood, -2.1, 1.2, 0, 0.3, 2.2, 3.8);
    addStructureBox(hut, decorMaterials.hutWood, 2.1, 1.2, 0, 0.3, 2.2, 3.8);
    addStructureBox(hut, decorMaterials.hutWood, -1.45, 1.2, 1.85, 1.6, 2.2, 0.3);
    addStructureBox(hut, decorMaterials.hutWood, 1.45, 1.2, 1.85, 1.6, 2.2, 0.3);
    addStructureBox(hut, decorMaterials.hutTrim, 0, 2.05, 1.85, 1.3, 0.5, 0.34);
    addStructureBox(hut, decorMaterials.boardFace, 0, 0.9, 2.05, 1.1, 1.55, 0.12);
    addStructureBox(hut, decorMaterials.hutTrim, 0, 0.2, 2.45, 1.35, 0.35, 0.8);
    const roof = new THREE.Mesh(hutRoofGeometry, roofMaterial);
    roof.position.y = 3.05;
    roof.rotation.y = Math.PI / 4;
    hut.add(roof);
    addStructureBox(hut, decorMaterials.hutTrim, -1.1, 1.35, 0.16, 0.52, 0.48, 0.08);
    addStructureBox(hut, decorMaterials.hutTrim, 1.1, 1.35, 0.16, 0.52, 0.48, 0.08);
    hut.position.set(x, groundY + 0.5, z);
    scene.add(hut);
    solidMapColliders.push(
        { x, z: z - 1.85, radius: 2.0, minY: groundY, maxY: groundY + 3.2 },
        { x: x - 2.1, z, radius: 0.55, minY: groundY, maxY: groundY + 2.5 },
        { x: x + 2.1, z, radius: 0.55, minY: groundY, maxY: groundY + 2.5 },
        { x: x - 1.45, z: z + 1.85, radius: 0.75, minY: groundY, maxY: groundY + 2.5 },
        { x: x + 1.45, z: z + 1.85, radius: 0.75, minY: groundY, maxY: groundY + 2.5 }
    );
}

function addHill(x, z, scale = 1) {
    const groundY = terrainHeightMap[`${x},${z}`];
    if (groundY === undefined) return;
    const hill = new THREE.Group();
    const mound = new THREE.Mesh(hillGeometry, decorMaterials.hill);
    mound.scale.setScalar(scale);
    mound.position.y = 2.25 * scale;
    hill.add(mound);
    const cap = new THREE.Mesh(hillCapGeometry, decorMaterials.hillTop);
    cap.scale.setScalar(scale);
    cap.position.set(0.4 * scale, 4.1 * scale, -0.45 * scale);
    hill.add(cap);
    hill.position.set(x, groundY + 0.5, z);
    scene.add(hill);
    solidMapColliders.push({ x, z, radius: 4.7 * scale, minY: groundY, maxY: groundY + 4.7 * scale });
}

function addQuestBoard() {
    const x = 7, z = 15;
    const groundY = terrainHeightMap[`${x},${z}`];
    if (groundY === undefined) return;
    const signCanvas = document.createElement('canvas');
    signCanvas.width = 512; signCanvas.height = 256;
    const ctx = signCanvas.getContext('2d');
    if (ctx) {
        ctx.fillStyle = '#39271f'; ctx.fillRect(0, 0, 512, 256);
        ctx.strokeStyle = '#e4b965'; ctx.lineWidth = 12; ctx.strokeRect(10, 10, 492, 236);
        ctx.fillStyle = '#ffe08a'; ctx.font = 'bold 70px Georgia'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('QUESTS', 256, 128);
    }
    const signMaterial = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(signCanvas) });
    addStructureBox(questBoardGroup, decorMaterials.hutTrim, -0.95, 1.1, 0, 0.18, 2.2, 0.18);
    addStructureBox(questBoardGroup, decorMaterials.hutTrim, 0.95, 1.1, 0, 0.18, 2.2, 0.18);
    addStructureBox(questBoardGroup, decorMaterials.hutTrim, 0, 2.08, 0, 2.15, 0.18, 0.18);
    addStructureBox(questBoardGroup, signMaterial, 0, 1.32, 0.12, 1.82, 1.25, 0.12);
    addStructureBox(questBoardGroup, decorMaterials.hutTrim, 0, 0.18, 0.5, 2.25, 0.32, 0.95);
    questBoardGroup.position.set(x, groundY + 0.5, z);
    scene.add(questBoardGroup);
    solidMapColliders.push({ x, z, radius: 0.45, minY: groundY, maxY: groundY + 2.2 });
}

function buildMapDecorations() {
    [[-28,-24],[-15,31],[24,25],[39,-12],[-42,8],[-4,-40],[46,20],[9,42]].forEach(([x,z]) => addTree(x,z));
    [[-20,-8],[18,-26],[31,6],[-35,-18],[-38,28],[12,30],[-8,26],[42,-28],[28,38]].forEach(([x,z],i) => addRock(x,z,0.7+(i%3)*0.18));
    [[-24,20],[22,12],[34,30],[-31,-31],[5,-34],[45,4]].forEach(([x,z]) => addCrystalCluster(x,z));
    [[-18,-34],[35,-35],[-43,-5],[42,27]].forEach(([x,z]) => addRuin(x,z));
}
buildMapDecorations();
addHut(55, 45);
addHut(-58, -45, decorMaterials.hutTrim);
addHill(70, 0, 1);
addHill(0, -70, 0.82);
addQuestBoard();

const pickables = [];
function spawnItem(type) {
    const candidates = type === 'clover' ? landSpawnPoints : (type === 'seashell' ? beachSpawnPoints : spawnPoints);
    if (candidates.length === 0) return;
    const pt = candidates[Math.floor(Math.random() * candidates.length)];
    let mesh;
    if (type === 'clover') {
        const group = new THREE.Group();
        const mat = new THREE.MeshLambertMaterial({ color: 0x32CD32, emissive: 0x114411 });
        const geo = new THREE.SphereGeometry(0.25, 8, 8);
        [[0.2,0,0], [-0.2,0,0], [0,0,0.2], [0,0,-0.2]].forEach(p => {
            const leaf = new THREE.Mesh(geo, mat);
            leaf.position.set(...p);
            leaf.scale.set(1, 0.2, 1);
            group.add(leaf);
        });
        const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.5), mat);
        stem.position.y = -0.2;
        group.add(stem);
        mesh = group;
        mesh.position.set(pt.x, pt.y + 0.8, pt.z);
    } else if (type === 'seashell') {
        mesh = new THREE.Mesh(new THREE.DodecahedronGeometry(0.25), new THREE.MeshLambertMaterial({ color: 0xFFC0CB, emissive: 0x331122 }));
        mesh.scale.set(1, 0.6, 1);
        mesh.position.set(pt.x, pt.y + 0.6, pt.z);
    } else if (type === 'potion_luck' || type === 'potion_speed') {
        const isLuck = type === 'potion_luck';
        const group = new THREE.Group();
        const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.2, 0.5, 8), new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: 0.4, roughness: 0.1 }));
        const liquidColor = isLuck ? 0x00FF00 : 0x0000FF;
        const liquid = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.17, 0.4, 8), new THREE.MeshLambertMaterial({ color: liquidColor, emissive: liquidColor, emissiveIntensity: 0.5 }));
        liquid.position.y = -0.04;
        const cork = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.15, 8), new THREE.MeshLambertMaterial({ color: 0x8B4513 }));
        cork.position.y = 0.3;
        group.add(glass); group.add(liquid); group.add(cork);
        mesh = group;
        mesh.position.set(pt.x, pt.y + 0.5, pt.z);
    }
    scene.add(mesh);
    pickables.push({ type, mesh, active: true, respawnTimer: 0, isGolden: false, baseY: mesh.position.y });
}

for (let i = 0; i < 18; i++) spawnItem('clover');
for (let i = 0; i < 14; i++) spawnItem('seashell');
for (let i = 0; i < 3; i++) spawnItem('potion_luck');
for (let i = 0; i < 3; i++) spawnItem('potion_speed');

/** ============================================================
 *  AURA DATA  — 3 new ultra-rare auras added
 * ============================================================ */


let inventory = [];
let activeInventoryTab: 'auras' | 'items' = 'auras';
let potions = { luck: 0, speed: 0, grandLuck: 0 };
let auraFilters = {};
AURAS.forEach(a => auraFilters[a.name] = false);


let craftables = { moonCharm: 0, tideCompass: 0, emberSigil: 0, voidLantern: 0, prismCore: 0 };

let ownedGloves = [];
let equippedGlove = 'none';

let MAX_INV = 15;
let equippedAura = AURAS[AURAS.length - 1];
let isRolling = false;
let autoRoll = false;
let gameStarted = false;
let autoEquipEnabled = true; 

let cloversPickedUp = 0;
let totalRolls = 0;

const rollEvent = new EventTarget();
window._rollEvent = rollEvent;

let buffClover = 1, cloverTimer = 0;
let buffPotionLuck = 1, potionLuckTimer = 0;
let buffSeashell = 1, seashellTimer = 0;
let buffPotionSpeed = 1, potionSpeedTimer = 0;
let adminLuckMult = 1;
let buffGrandLuck = 1;
let globalLuckMult = 1;
let globalLuckExpiresAt = 0;
let lastGlobalLuckIssuedAt = 0;
let lastGlobalLuckEventId = '';
let questProgress = createInitialQuestProgress();

const ROULETTE_ITEM_WIDTH = 150;
const ROLL_DURATION_MS = 1500;
const SAVE_KEY = 'bazs-rng-save-v2';

function getAuraByName(name) {
    return AURAS.find(aura => aura.name === name) || AURAS[AURAS.length - 1];
}

function saveGame() {
    try {
        localStorage.setItem(SAVE_KEY, JSON.stringify({
            inventory: inventory.map(aura => aura.name),
            potions,
            equippedAura: equippedAura.name,
            autoEquipEnabled,
            auraFilters,
            cloversPickedUp,
            totalRolls,
            adminLuckMult,
            craftables,
            ownedGloves,
            equippedGlove,
            questProgress
        }));
    } catch (error) {
        console.warn('Could not save game:', error);
    }
}

function loadGame() {
    try {
        const raw = localStorage.getItem(SAVE_KEY);
        if (!raw) return;
        const data = JSON.parse(raw);
        if (!data || !Array.isArray(data.inventory)) return;

        inventory = data.inventory
            .map(getAuraByName)
            .filter(Boolean)
            .slice(0, MAX_INV);
        potions = {
            luck: Number.isFinite(data.potions?.luck) ? Math.max(0, data.potions.luck) : 0,
            speed: Number.isFinite(data.potions?.speed) ? Math.max(0, data.potions.speed) : 0,
            grandLuck: Number.isFinite(data.potions?.grandLuck) ? Math.max(0, data.potions.grandLuck) : 0
        };
        equippedAura = getAuraByName(data.equippedAura);
        autoEquipEnabled = data.autoEquipEnabled !== false;
        cloversPickedUp = Number.isFinite(data.cloversPickedUp) ? Math.max(0, data.cloversPickedUp) : 0;
        totalRolls = Number.isFinite(data.totalRolls) ? Math.max(0, data.totalRolls) : 0;
        adminLuckMult = Number.isFinite(data.adminLuckMult) ? Math.max(1, Math.min(10000, data.adminLuckMult)) : 1;
        if (data.craftables && typeof data.craftables === 'object') Object.keys(craftables).forEach(k => craftables[k] = Number.isFinite(data.craftables[k]) ? Math.max(0, data.craftables[k]) : 0);
        ownedGloves = Array.isArray(data.ownedGloves) ? data.ownedGloves.filter(k => GLOVES[k]) : [];
        equippedGlove = GLOVES[data.equippedGlove] ? data.equippedGlove : 'none';
        questProgress = normalizeQuestProgress(data.questProgress);
        if (data.auraFilters && typeof data.auraFilters === 'object') {
            AURAS.forEach(aura => {
                auraFilters[aura.name] = data.auraFilters[aura.name] === true;
            });
        }
        checkProgression();
    } catch (error) {
        console.warn('Could not load saved game; starting fresh:', error);
        localStorage.removeItem(SAVE_KEY);
    }
}

const htmlAuraName = byId('aura-name');
const htmlAuraChance = byId('aura-chance');
const htmlAutoStatus = byId('auto-status');
const htmlLuckStatus = byId('luck-status');
const htmlSpeedStatus = byId('speed-status');
const rouletteContainer = byId('roulette-container');
const rouletteStrip = byId('roulette-strip');
const interactionPrompt = byId('interaction-prompt');

/** ============================================================
 *  CUTSCENE SYSTEM
 * ============================================================ */

/** Original expanding-circle cutscene (Galactic/Celestial/Divine) */
function playCutsceneClassic(aura, callback) {
    rouletteContainer.style.display = 'none'; 
    htmlAuraName.style.display = 'none';
    htmlAuraChance.innerText = "";
    const overlay = byId('cutscene-overlay');
    const fill = byId('cutscene-fill');
    overlay.style.display = 'flex';
    overlay.style.opacity = '1';
    fill.style.background = aura.hex;
    fill.style.boxShadow = `0 0 60px ${aura.hex}`;
    fill.style.transform = 'scale(1)';
    fill.style.transition = 'none';
    void fill.offsetWidth;
    playCutsceneFanfare(aura);
    fill.style.transition = 'transform 3.5s cubic-bezier(0.8, 0, 0.2, 1)';
    const fillScale = Math.max(window.innerWidth, window.innerHeight) / 5 * 1.5;
    fill.style.transform = `scale(${fillScale})`; 
    setTimeout(() => {
        overlay.style.transition = 'opacity 0.6s ease';
        overlay.style.opacity = '0';
        callback();
        setTimeout(() => { overlay.style.display = 'none'; }, 600);
    }, 3800);
}

/** Void cutscene — darkness with particle wisps and purple reveal */
function playCutsceneVoid(aura, callback) {
    rouletteContainer.style.display = 'none';
    htmlAuraName.style.display = 'none';
    htmlAuraChance.innerText = "";

    const overlay = byId('cutscene-void');
    const canvas = byId('void-canvas');
    const textEl = byId('void-text');
    overlay.style.display = 'flex';
    overlay.style.opacity = '1';
    textEl.style.opacity = '0';

    const ctx2d = canvas.getContext('2d');
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

    playVoidFanfare();

    // Particle wisps
    const particles = [];
    for (let i = 0; i < 200; i++) {
        particles.push({
            x: Math.random() * canvas.width,
            y: Math.random() * canvas.height,
            vx: (Math.random() - 0.5) * 0.8,
            vy: (Math.random() - 0.5) * 0.8,
            life: Math.random(),
            size: Math.random() * 3 + 1,
            hue: 260 + Math.random() * 60
        });
    }

    let frame = 0;
    let animId;
    function drawVoid() {
        ctx2d.fillStyle = 'rgba(0,0,0,0.12)';
        ctx2d.fillRect(0, 0, canvas.width, canvas.height);
        
        particles.forEach(p => {
            p.x += p.vx;
            p.y += p.vy;
            p.life -= 0.003;
            if (p.life <= 0) {
                p.x = Math.random() * canvas.width;
                p.y = Math.random() * canvas.height;
                p.life = 0.8 + Math.random() * 0.2;
            }
            // Drift towards center slightly
            p.vx += (canvas.width / 2 - p.x) * 0.0001;
            p.vy += (canvas.height / 2 - p.y) * 0.0001;
            
            ctx2d.beginPath();
            ctx2d.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2);
            ctx2d.fillStyle = `hsla(${p.hue}, 100%, 70%, ${p.life * 0.8})`;
            ctx2d.fill();
        });

        // Pulsing central void circle
        const pulse = Math.sin(frame * 0.04) * 0.3 + 0.7;
        const grad = ctx2d.createRadialGradient(canvas.width/2, canvas.height/2, 0, canvas.width/2, canvas.height/2, 200 * pulse);
        grad.addColorStop(0, 'rgba(80, 0, 150, 0.6)');
        grad.addColorStop(0.5, 'rgba(40, 0, 80, 0.3)');
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx2d.beginPath();
        ctx2d.arc(canvas.width/2, canvas.height/2, 200 * pulse, 0, Math.PI * 2);
        ctx2d.fillStyle = grad;
        ctx2d.fill();

        frame++;
        if (frame < 160) animId = requestAnimationFrame(drawVoid);
    }
    drawVoid();

    // Reveal text after 1.5s
    setTimeout(() => { textEl.style.opacity = '1'; }, 1500);

    setTimeout(() => {
        cancelAnimationFrame(animId);
        overlay.style.transition = 'opacity 0.8s ease';
        overlay.style.opacity = '0';
        callback();
        setTimeout(() => {
            overlay.style.display = 'none';
            overlay.style.opacity = '1';
            overlay.style.transition = '';
            textEl.style.opacity = '0';
        }, 800);
    }, 4200);
}

/** Supernova cutscene — explosive shockwave rings + blinding flash */
function playCutsceneSupernova(aura, callback) {
    rouletteContainer.style.display = 'none';
    htmlAuraName.style.display = 'none';
    htmlAuraChance.innerText = "";

    const overlay = byId('cutscene-supernova');
    const canvas = byId('supernova-canvas');
    const textEl = byId('supernova-text');
    overlay.style.display = 'flex';
    overlay.style.opacity = '1';
    textEl.style.opacity = '0';

    const ctx2d = canvas.getContext('2d');
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

    playSupernovaFanfare();

    const cx = canvas.width / 2;
    const cy = canvas.height / 2;

    // Shockwave rings
    const rings = [];
    function spawnRing(delay) {
        setTimeout(() => {
            rings.push({ r: 0, maxR: Math.max(canvas.width, canvas.height) * 0.8, alpha: 1 });
        }, delay);
    }
    spawnRing(0);
    spawnRing(400);
    spawnRing(700);

    // Sparks/embers
    const sparks = [];
    for (let i = 0; i < 300; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = 1 + Math.random() * 5;
        sparks.push({ x: cx, y: cy, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, life: 1, size: Math.random() * 2.5 + 0.5 });
    }

    let frame = 0;
    let animId;
    function drawSupernova() {
        ctx2d.fillStyle = frame < 10 ? `rgba(255,255,255,${(10 - frame) / 10})` : 'rgba(0,0,0,0.15)';
        ctx2d.fillRect(0, 0, canvas.width, canvas.height);

        // Rings
        rings.forEach(ring => {
            ring.r += 12;
            ring.alpha = Math.max(0, 1 - ring.r / ring.maxR);
            ctx2d.beginPath();
            ctx2d.arc(cx, cy, ring.r, 0, Math.PI * 2);
            ctx2d.strokeStyle = `rgba(255,${100 + Math.floor(ring.alpha * 100)},0,${ring.alpha})`;
            ctx2d.lineWidth = 4 * ring.alpha + 1;
            ctx2d.stroke();
        });

        // Central glow
        const intensity = Math.max(0, 1 - frame / 80);
        if (intensity > 0) {
            const grad = ctx2d.createRadialGradient(cx, cy, 0, cx, cy, 300 * (1 + intensity));
            grad.addColorStop(0, `rgba(255,220,100,${intensity * 0.9})`);
            grad.addColorStop(0.4, `rgba(255,100,0,${intensity * 0.6})`);
            grad.addColorStop(1, 'rgba(0,0,0,0)');
            ctx2d.beginPath();
            ctx2d.arc(cx, cy, 300 * (1 + intensity), 0, Math.PI * 2);
            ctx2d.fillStyle = grad;
            ctx2d.fill();
        }

        // Sparks
        sparks.forEach(s => {
            s.x += s.vx;
            s.y += s.vy;
            s.vy += 0.05;
            s.life -= 0.008;
            if (s.life > 0) {
                ctx2d.beginPath();
                ctx2d.arc(s.x, s.y, s.size * s.life, 0, Math.PI * 2);
                ctx2d.fillStyle = `rgba(255,${Math.floor(150 * s.life)},0,${s.life})`;
                ctx2d.fill();
            }
        });

        frame++;
        if (frame < 180) animId = requestAnimationFrame(drawSupernova);
    }
    drawSupernova();

    setTimeout(() => { textEl.style.opacity = '1'; }, 1200);

    setTimeout(() => {
        cancelAnimationFrame(animId);
        overlay.style.transition = 'opacity 0.8s ease';
        overlay.style.opacity = '0';
        callback();
        setTimeout(() => {
            overlay.style.display = 'none';
            overlay.style.opacity = '1';
            overlay.style.transition = '';
            textEl.style.opacity = '0';
        }, 800);
    }, 4500);
}

/** Omega cutscene — reality fractures with prismatic shards */
function playCutsceneOmega(aura, callback) {
    rouletteContainer.style.display = 'none';
    htmlAuraName.style.display = 'none';
    htmlAuraChance.innerText = "";

    const overlay = byId('cutscene-omega');
    const canvas = byId('omega-canvas');
    const textEl = byId('omega-text');
    overlay.style.display = 'flex';
    overlay.style.opacity = '1';
    textEl.style.opacity = '0';

    const ctx2d = canvas.getContext('2d');
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

    playOmegaFanfare();

    const cx = canvas.width / 2;
    const cy = canvas.height / 2;

    // Fracture shards — triangular pieces of shattered reality
    const shards = [];
    const shardCount = 80;
    for (let i = 0; i < shardCount; i++) {
        const angle = (i / shardCount) * Math.PI * 2;
        const dist = 50 + Math.random() * 100;
        const size = 20 + Math.random() * 60;
        shards.push({
            x: cx + Math.cos(angle) * dist,
            y: cy + Math.sin(angle) * dist,
            vx: Math.cos(angle) * (1.5 + Math.random() * 3),
            vy: Math.sin(angle) * (1.5 + Math.random() * 3),
            rot: Math.random() * Math.PI * 2,
            rotV: (Math.random() - 0.5) * 0.12,
            size,
            hue: Math.floor(Math.random() * 360),
            alpha: 1
        });
    }

    // Rainbow spiral lines
    const spiralLines = [];
    for (let i = 0; i < 12; i++) {
        spiralLines.push({
            angle: (i / 12) * Math.PI * 2,
            len: 0,
            hue: (i / 12) * 360,
            speed: 8 + Math.random() * 6
        });
    }

    let frame = 0;
    let animId;
    function drawOmega() {
        // Chromatic background flash
        const flashIntensity = Math.max(0, 1 - frame / 20);
        if (flashIntensity > 0) {
            ctx2d.fillStyle = `rgba(255,255,255,${flashIntensity})`;
            ctx2d.fillRect(0, 0, canvas.width, canvas.height);
        } else {
            ctx2d.fillStyle = 'rgba(0,0,0,0.08)';
            ctx2d.fillRect(0, 0, canvas.width, canvas.height);
        }

        // Spiral lines
        spiralLines.forEach(line => {
            if (line.len < 600) line.len += line.speed;
            const ex = cx + Math.cos(line.angle + frame * 0.02) * line.len;
            const ey = cy + Math.sin(line.angle + frame * 0.02) * line.len;
            ctx2d.beginPath();
            ctx2d.moveTo(cx, cy);
            ctx2d.lineTo(ex, ey);
            ctx2d.strokeStyle = `hsla(${line.hue + frame * 3}, 100%, 65%, ${Math.max(0, 0.7 - frame / 200)})`;
            ctx2d.lineWidth = 2;
            ctx2d.stroke();
        });

        // Shards
        shards.forEach(s => {
            s.x += s.vx;
            s.y += s.vy;
            s.rot += s.rotV;
            s.alpha = Math.max(0, s.alpha - 0.006);
            if (s.alpha <= 0) return;
            ctx2d.save();
            ctx2d.translate(s.x, s.y);
            ctx2d.rotate(s.rot);
            ctx2d.beginPath();
            ctx2d.moveTo(0, -s.size);
            ctx2d.lineTo(s.size * 0.6, s.size * 0.5);
            ctx2d.lineTo(-s.size * 0.6, s.size * 0.5);
            ctx2d.closePath();
            ctx2d.fillStyle = `hsla(${s.hue + frame * 2}, 100%, 65%, ${s.alpha * 0.7})`;
            ctx2d.strokeStyle = `hsla(${s.hue + frame * 2}, 100%, 85%, ${s.alpha})`;
            ctx2d.lineWidth = 1;
            ctx2d.fill();
            ctx2d.stroke();
            ctx2d.restore();
        });

        // Central prismatic vortex
        for (let i = 0; i < 6; i++) {
            const a = (frame * 0.05) + (i / 6) * Math.PI * 2;
            const r = 80 + Math.sin(frame * 0.03 + i) * 40;
            const grad = ctx2d.createRadialGradient(
                cx + Math.cos(a) * r * 0.3, cy + Math.sin(a) * r * 0.3, 0,
                cx, cy, r
            );
            grad.addColorStop(0, `hsla(${(frame * 3 + i * 60) % 360}, 100%, 70%, 0.5)`);
            grad.addColorStop(1, 'rgba(0,0,0,0)');
            ctx2d.beginPath();
            ctx2d.arc(cx, cy, r, 0, Math.PI * 2);
            ctx2d.fillStyle = grad;
            ctx2d.fill();
        }

        frame++;
        if (frame < 200) animId = requestAnimationFrame(drawOmega);
    }
    drawOmega();

    setTimeout(() => { textEl.style.opacity = '1'; }, 1000);

    setTimeout(() => {
        cancelAnimationFrame(animId);
        overlay.style.transition = 'opacity 1s ease';
        overlay.style.opacity = '0';
        callback();
        setTimeout(() => {
            overlay.style.display = 'none';
            overlay.style.opacity = '1';
            overlay.style.transition = '';
            textEl.style.opacity = '0';
        }, 1000);
    }, 5000);
}

/** Aura-colored starburst reveal for the latest ultra-rare aura tiers. */
function playCutsceneAscendant(aura, callback) {
    rouletteContainer.style.display = 'none';
    htmlAuraName.style.display = 'none';
    htmlAuraChance.innerText = '';

    const overlay = byId('cutscene-ascendant');
    const canvas = byId('ascendant-canvas') as HTMLCanvasElement;
    const textEl = byId('ascendant-text');
    const title = textEl.querySelector('h1') as HTMLElement;
    const subtitle = textEl.querySelector('p') as HTMLElement;
    const color = new THREE.Color(aura.color);
    const rgb = `${Math.round(color.r * 255)},${Math.round(color.g * 255)},${Math.round(color.b * 255)}`;
    const resize = () => {
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.round(window.innerWidth * ratio);
        canvas.height = Math.round(window.innerHeight * ratio);
        canvas.style.width = `${window.innerWidth}px`;
        canvas.style.height = `${window.innerHeight}px`;
    };
    resize();
    const ctx = canvas.getContext('2d');
    if (!ctx) { playCutsceneClassic(aura, callback); return; }
    ctx.scale(canvas.width / window.innerWidth, canvas.height / window.innerHeight);
    title.textContent = aura.name;
    title.style.color = aura.hex;
    title.style.textShadow = `0 0 18px ${aura.hex}, 0 0 48px ${aura.hex}, 0 0 100px rgba(${rgb},.75)`;
    subtitle.textContent = `1 in ${aura.chance.toLocaleString()}  ·  ASCENDANT`;
    subtitle.style.color = aura.hex;
    subtitle.style.textShadow = `0 0 18px ${aura.hex}`;
    overlay.style.display = 'flex';
    overlay.style.opacity = '1';
    overlay.style.transition = 'none';
    textEl.style.opacity = '0';
    textEl.style.transform = 'scale(.78)';
    playCutsceneFanfare(aura);

    const cx = window.innerWidth / 2;
    const cy = window.innerHeight / 2;
    const maxRadius = Math.hypot(window.innerWidth, window.innerHeight) * 0.72;
    const particles = Array.from({ length: 190 }, (_, i) => ({
        angle: (i / 190) * Math.PI * 2,
        speed: 2.5 + (i % 11) * 0.62,
        offset: (i * 37) % 150,
        size: 1.2 + (i % 5) * 0.65,
        spin: (i % 2 ? 1 : -1)
    }));
    let frame = 0;
    let animId = 0;
    function drawAscendant() {
        ctx.fillStyle = 'rgba(2,3,10,.22)';
        ctx.fillRect(0, 0, window.innerWidth, window.innerHeight);
        const pulse = 0.75 + Math.sin(frame * 0.055) * 0.18;
        const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, 300 * pulse);
        glow.addColorStop(0, `rgba(${rgb},.8)`);
        glow.addColorStop(.24, `rgba(${rgb},.34)`);
        glow.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = glow;
        ctx.beginPath(); ctx.arc(cx, cy, 300 * pulse, 0, Math.PI * 2); ctx.fill();

        for (let i = 0; i < 4; i++) {
            const radius = ((frame * (5 + i * 1.7) + i * maxRadius / 4) % maxRadius);
            const alpha = Math.max(0, 1 - radius / maxRadius);
            ctx.beginPath();
            ctx.arc(cx, cy, radius, 0, Math.PI * 2);
            ctx.strokeStyle = `rgba(${rgb},${alpha * .75})`;
            ctx.lineWidth = 1.5 + alpha * 4;
            ctx.shadowColor = aura.hex; ctx.shadowBlur = 18 * alpha; ctx.stroke(); ctx.shadowBlur = 0;
        }
        particles.forEach((particle, i) => {
            const distance = (particle.offset + frame * particle.speed) % maxRadius;
            const angle = particle.angle + frame * 0.002 * particle.spin;
            const x = cx + Math.cos(angle) * distance;
            const y = cy + Math.sin(angle) * distance;
            const alpha = Math.max(0, 1 - distance / maxRadius);
            ctx.beginPath(); ctx.arc(x, y, particle.size * alpha, 0, Math.PI * 2);
            ctx.fillStyle = `rgba(${rgb},${alpha})`;
            ctx.shadowColor = aura.hex; ctx.shadowBlur = 12 * alpha; ctx.fill(); ctx.shadowBlur = 0;
            if (i % 9 === 0 && alpha > .15) {
                ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(cx + Math.cos(angle) * (distance + 22), cy + Math.sin(angle) * (distance + 22));
                ctx.strokeStyle = `rgba(${rgb},${alpha * .45})`; ctx.lineWidth = 1; ctx.stroke();
            }
        });
        frame++;
        if (frame < 240) animId = requestAnimationFrame(drawAscendant);
    }
    drawAscendant();
    setTimeout(() => { textEl.style.opacity = '1'; textEl.style.transform = 'scale(1)'; }, 1150);
    setTimeout(() => {
        cancelAnimationFrame(animId);
        overlay.style.transition = 'opacity .9s ease';
        overlay.style.opacity = '0';
        callback();
        setTimeout(() => {
            overlay.style.display = 'none';
            overlay.style.opacity = '1';
            overlay.style.transition = '';
            textEl.style.opacity = '0';
            textEl.style.transform = 'scale(.78)';
        }, 900);
    }, 4600);
}

/** Master cutscene dispatcher */
function playCutscene(aura, callback) {
    rouletteContainer.style.display = 'none'; 
    htmlAuraName.style.display = 'none';
    htmlAuraChance.innerText = "";
    const type = aura.cutscene || 'classic';
    if (type === 'ascendant') playCutsceneAscendant(aura, callback);
    else if (type === 'void') playCutsceneVoid(aura, callback);
    else if (type === 'supernova') playCutsceneSupernova(aura, callback);
    else if (type === 'omega') playCutsceneOmega(aura, callback);
    else if (type === 'eclipse') playCutsceneEclipse(aura, callback);
    else if (type === 'nebula') playCutsceneNebula(aura, callback);
    else if (type === 'genesis') playCutsceneGenesis(aura, callback);
    else playCutsceneClassic(aura, callback);
}

/** Eclipse cutscene — darkness consumed by a violet annular eclipse */
function playCutsceneEclipse(aura, callback) {
    rouletteContainer.style.display = 'none';
    htmlAuraName.style.display = 'none';
    htmlAuraChance.innerText = "";

    const overlay = byId('cutscene-eclipse');
    const canvas  = byId('eclipse-canvas');
    const textEl  = byId('eclipse-text');
    overlay.style.display = 'flex';
    overlay.style.opacity = '1';
    textEl.style.opacity = '0';

    const ctx2d = canvas.getContext('2d');
    canvas.width = window.innerWidth; canvas.height = window.innerHeight;
    const cx = canvas.width / 2, cy = canvas.height / 2;
    let frame = 0, animId;

    function drawEclipse() {
        ctx2d.fillStyle = 'rgba(0,0,0,0.18)';
        ctx2d.fillRect(0, 0, canvas.width, canvas.height);

        // Corona glow
        const coronaR = Math.min(frame * 3.5, 320);
        const grad = ctx2d.createRadialGradient(cx, cy, coronaR * 0.58, cx, cy, coronaR);
        grad.addColorStop(0, 'rgba(0,0,0,0)');
        grad.addColorStop(0.5, `rgba(153,51,255,${Math.max(0, 0.55 - frame / 140)})`);
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx2d.beginPath(); ctx2d.arc(cx, cy, coronaR, 0, Math.PI * 2);
        ctx2d.fillStyle = grad; ctx2d.fill();

        // Dark moon disc
        const moonR = Math.min(frame * 2.2, 130);
        ctx2d.beginPath(); ctx2d.arc(cx, cy, moonR, 0, Math.PI * 2);
        ctx2d.fillStyle = '#000'; ctx2d.fill();

        // Bright annular ring
        const ringR = moonR + 6;
        ctx2d.beginPath(); ctx2d.arc(cx, cy, ringR, 0, Math.PI * 2);
        ctx2d.strokeStyle = `rgba(180,90,255,${Math.min(1, frame / 25)})`;
        ctx2d.lineWidth = Math.max(1, 10 - frame * 0.04);
        ctx2d.stroke();

        // Scattered stars
        for (let i = 0; i < 8; i++) {
            const sx = Math.random() * canvas.width, sy = Math.random() * canvas.height;
            const d = Math.sqrt((sx - cx) ** 2 + (sy - cy) ** 2);
            if (d > 180) {
                ctx2d.fillStyle = `rgba(200,150,255,${Math.random() * 0.6})`;
                ctx2d.fillRect(sx, sy, 2, 2);
            }
        }
        frame++;
        if (frame < 190) animId = requestAnimationFrame(drawEclipse);
    }
    drawEclipse();

    // Eclipse fanfare — deep resonant drone
    const actx = getAudioCtx();
    [41, 55, 82.5, 110].forEach((f, i) => {
        const osc = actx.createOscillator(); const gain = actx.createGain();
        osc.connect(gain); gain.connect(actx.destination);
        osc.type = i === 0 ? 'sawtooth' : 'sine';
        osc.frequency.setValueAtTime(f, actx.currentTime + i * 0.35);
        gain.gain.setValueAtTime(0, actx.currentTime + i * 0.35);
        gain.gain.linearRampToValueAtTime(0.11, actx.currentTime + i * 0.35 + 0.4);
        gain.gain.exponentialRampToValueAtTime(0.001, actx.currentTime + i * 0.35 + 4.2);
        osc.start(actx.currentTime + i * 0.35); osc.stop(actx.currentTime + i * 0.35 + 5);
    });

    setTimeout(() => { textEl.style.opacity = '1'; }, 1300);
    setTimeout(() => {
        cancelAnimationFrame(animId);
        overlay.style.transition = 'opacity 1s ease'; overlay.style.opacity = '0';
        callback();
        setTimeout(() => { overlay.style.display = 'none'; overlay.style.opacity = '1'; overlay.style.transition = ''; textEl.style.opacity = '0'; }, 1000);
    }, 5200);
}

/** Nebula cutscene — expanding cosmic gas cloud */
function playCutsceneNebula(aura, callback) {
    rouletteContainer.style.display = 'none';
    htmlAuraName.style.display = 'none';
    htmlAuraChance.innerText = "";

    const overlay = byId('cutscene-nebula');
    const canvas  = byId('nebula-canvas');
    const textEl  = byId('nebula-text');
    overlay.style.display = 'flex';
    overlay.style.opacity = '1';
    textEl.style.opacity = '0';

    const ctx2d = canvas.getContext('2d');
    canvas.width = window.innerWidth; canvas.height = window.innerHeight;
    const cx = canvas.width / 2, cy = canvas.height / 2;

    const clouds = [];
    for (let i = 0; i < 90; i++) {
        const angle = Math.random() * Math.PI * 2;
        const dist  = Math.random() * 260;
        clouds.push({
            x: cx + Math.cos(angle) * dist * 0.3, y: cy + Math.sin(angle) * dist * 0.3,
            vx: Math.cos(angle) * (0.6 + Math.random() * 1.2),
            vy: Math.sin(angle) * (0.6 + Math.random() * 1.2),
            r: 25 + Math.random() * 90,
            hue: 290 + Math.random() * 100,
            alpha: 0, targetAlpha: 0.12 + Math.random() * 0.28
        });
    }

    let frame = 0, animId;
    function drawNebula() {
        ctx2d.fillStyle = 'rgba(0,0,0,0.05)';
        ctx2d.fillRect(0, 0, canvas.width, canvas.height);
        clouds.forEach(c => {
            c.x += c.vx * 0.35; c.y += c.vy * 0.35;
            c.alpha = Math.min(c.targetAlpha, c.alpha + 0.0025);
            const g = ctx2d.createRadialGradient(c.x, c.y, 0, c.x, c.y, c.r);
            g.addColorStop(0, `hsla(${c.hue},100%,70%,${c.alpha})`);
            g.addColorStop(1, 'rgba(0,0,0,0)');
            ctx2d.beginPath(); ctx2d.arc(c.x, c.y, c.r, 0, Math.PI * 2);
            ctx2d.fillStyle = g; ctx2d.fill();
        });
        // Central starburst rays
        for (let i = 0; i < 14; i++) {
            const a = (i / 14) * Math.PI * 2 + frame * 0.012;
            const len = 70 + Math.sin(frame * 0.05 + i) * 35;
            ctx2d.beginPath(); ctx2d.moveTo(cx, cy);
            ctx2d.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len);
            ctx2d.strokeStyle = `hsla(${310 + (frame % 80)},100%,70%,${Math.max(0, 0.55 - frame / 360)})`;
            ctx2d.lineWidth = 2; ctx2d.stroke();
        }
        frame++;
        if (frame < 210) animId = requestAnimationFrame(drawNebula);
    }
    drawNebula();

    // Nebula fanfare — shimmering harmonics
    const actx = getAudioCtx();
    [220, 330, 440, 550, 660, 880].forEach((f, i) => {
        const osc = actx.createOscillator(); const gain = actx.createGain();
        osc.connect(gain); gain.connect(actx.destination);
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, actx.currentTime + i * 0.18);
        gain.gain.setValueAtTime(0, actx.currentTime + i * 0.18);
        gain.gain.linearRampToValueAtTime(0.09, actx.currentTime + i * 0.18 + 0.2);
        gain.gain.exponentialRampToValueAtTime(0.001, actx.currentTime + i * 0.18 + 3.8);
        osc.start(actx.currentTime + i * 0.18); osc.stop(actx.currentTime + i * 0.18 + 4.5);
    });

    setTimeout(() => { textEl.style.opacity = '1'; }, 1400);
    setTimeout(() => {
        cancelAnimationFrame(animId);
        overlay.style.transition = 'opacity 1s ease'; overlay.style.opacity = '0';
        callback();
        setTimeout(() => { overlay.style.display = 'none'; overlay.style.opacity = '1'; overlay.style.transition = ''; textEl.style.opacity = '0'; }, 1000);
    }, 5400);
}

/** Genesis cutscene — the birth of everything; white flash then creation rings */
function playCutsceneGenesis(aura, callback) {
    rouletteContainer.style.display = 'none';
    htmlAuraName.style.display = 'none';
    htmlAuraChance.innerText = "";

    const overlay = byId('cutscene-genesis');
    const canvas  = byId('genesis-canvas');
    const textEl  = byId('genesis-text');
    overlay.style.display = 'flex';
    overlay.style.opacity = '1';
    textEl.style.opacity = '0';

    const ctx2d = canvas.getContext('2d');
    canvas.width = window.innerWidth; canvas.height = window.innerHeight;
    const cx = canvas.width / 2, cy = canvas.height / 2;

    const particles = [];
    for (let i = 0; i < 220; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = 1.2 + Math.random() * 4.5;
        particles.push({
            x: cx, y: cy,
            vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
            r: 1 + Math.random() * 3, hue: Math.random() * 60, alpha: 1
        });
    }

    let frame = 0, animId;
    function drawGenesis() {
        if (frame < 12) {
            ctx2d.fillStyle = `rgba(255,255,255,${Math.max(0, 1 - frame / 12)})`;
            ctx2d.fillRect(0, 0, canvas.width, canvas.height);
        } else {
            ctx2d.fillStyle = 'rgba(0,0,0,0.06)';
            ctx2d.fillRect(0, 0, canvas.width, canvas.height);
        }
        // Expanding rings
        for (let i = 0; i < 6; i++) {
            const r = ((frame * 2.8 + i * 70) % 480);
            const alpha = Math.max(0, 0.65 - r / 480);
            ctx2d.beginPath(); ctx2d.arc(cx, cy, r, 0, Math.PI * 2);
            ctx2d.strokeStyle = `hsla(${frame * 2 + i * 35},80%,82%,${alpha})`;
            ctx2d.lineWidth = 3; ctx2d.stroke();
        }
        // Particles
        particles.forEach(p => {
            p.x += p.vx; p.y += p.vy;
            p.alpha = Math.max(0, p.alpha - 0.0035);
            ctx2d.beginPath(); ctx2d.arc(p.x, p.y, p.r, 0, Math.PI * 2);
            ctx2d.fillStyle = `hsla(${p.hue + frame},100%,92%,${p.alpha})`;
            ctx2d.fill();
        });
        // Central radiance
        const cg = ctx2d.createRadialGradient(cx, cy, 0, cx, cy, 70 + Math.sin(frame * 0.1) * 18);
        cg.addColorStop(0, `rgba(255,255,255,${Math.max(0, 0.85 - frame / 280)})`);
        cg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx2d.beginPath(); ctx2d.arc(cx, cy, 90, 0, Math.PI * 2);
        ctx2d.fillStyle = cg; ctx2d.fill();
        frame++;
        if (frame < 230) animId = requestAnimationFrame(drawGenesis);
    }
    drawGenesis();

    // Genesis fanfare — the ultimate sound
    const actx = getAudioCtx();
    const bufLen = actx.sampleRate * 0.18;
    const nBuf = actx.createBuffer(1, bufLen, actx.sampleRate);
    const nd = nBuf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) nd[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / bufLen, 0.3);
    const nSrc = actx.createBufferSource(); const nGain = actx.createGain();
    nSrc.buffer = nBuf; nSrc.connect(nGain); nGain.connect(actx.destination);
    nGain.gain.value = 0.7; nSrc.start(actx.currentTime);

    [130.81, 164.81, 196.00, 261.63, 329.63, 392.00, 523.25, 659.26].forEach((f, i) => {
        ['sine', 'triangle'].forEach((type) => {
            const osc = actx.createOscillator(); const gain = actx.createGain();
            osc.connect(gain); gain.connect(actx.destination);
            osc.type = type; osc.frequency.value = f;
            gain.gain.setValueAtTime(0, actx.currentTime + i * 0.038);
            gain.gain.linearRampToValueAtTime(0.048, actx.currentTime + i * 0.038 + 0.3);
            gain.gain.exponentialRampToValueAtTime(0.001, actx.currentTime + i * 0.038 + 5);
            osc.start(actx.currentTime + i * 0.038); osc.stop(actx.currentTime + i * 0.038 + 5.5);
        });
    });
    [30, 40, 50].forEach((f, i) => {
        const osc = actx.createOscillator(); const gain = actx.createGain();
        osc.connect(gain); gain.connect(actx.destination);
        osc.type = 'sine'; osc.frequency.value = f;
        gain.gain.setValueAtTime(0.6, actx.currentTime); gain.gain.exponentialRampToValueAtTime(0.001, actx.currentTime + 1.8);
        osc.start(actx.currentTime); osc.stop(actx.currentTime + 2.2);
    });

    setTimeout(() => { textEl.style.opacity = '1'; }, 1600);
    setTimeout(() => {
        cancelAnimationFrame(animId);
        overlay.style.transition = 'opacity 1.2s ease'; overlay.style.opacity = '0';
        callback();
        setTimeout(() => { overlay.style.display = 'none'; overlay.style.opacity = '1'; overlay.style.transition = ''; textEl.style.opacity = '0'; }, 1200);
    }, 5800);
}

/** ============================================================
 *  GAME LOGIC
 * ============================================================ */
function checkProgression() {
    let newMax = 15;
    if (cloversPickedUp >= 5) newMax = Math.max(newMax, 20);
    if (totalRolls >= 50) newMax = Math.max(newMax, 25);
    if (MAX_INV !== newMax) {
        MAX_INV = newMax;
        byId('inv-max').innerText = MAX_INV;
        renderInventory();
    }
}

function getAuraCount(name) {
    return inventory.filter(a => a.name === name).length;
}

function removeAuras(name, count) {
    let removed = 0;
    for (let i = inventory.length - 1; i >= 0; i--) {
        if (inventory[i].name === name) {
            if (inventory[i] === equippedAura) { autoEquipEnabled = true; applyAuraVisuals(AURAS[AURAS.length - 1]); }
            inventory.splice(i, 1);
            removed++;
            if (removed === count) break;
        }
    }
}

function updateHUD(aura) {
    htmlAuraName.style.display = 'block';
    rouletteContainer.style.display = 'none';
    htmlAuraName.innerText = aura.name;
    htmlAuraName.style.color = aura.hex;
    htmlAuraChance.innerText = `1 in ${aura.chance.toLocaleString()}`;
    htmlAuraChance.style.color = "#ffffff";
}

function finishRoll(rolledAura, currentSpeed) {
    stopRouletteTicks();
    playWinChime(rolledAura);
    inventory.push(rolledAura);
    if (autoEquipEnabled) { applyAuraVisuals(rolledAura); updateHUD(rolledAura); } 
    else { updateHUD(rolledAura); setTimeout(() => { if (!isRolling) updateHUD(equippedAura); }, 1200); }
    renderInventory();
    updateTradeUI();
    if (window._rollEvent) {
        const ev = new CustomEvent('roll', { detail: { aura: rolledAura } });
        window._rollEvent.dispatchEvent(ev);
    }
    isRolling = false;
    saveGame();
    if (autoRoll) setTimeout(startRoll, 300 / currentSpeed);
}

function startRoll() {
    if (isRolling) return;
    if (inventory.length >= MAX_INV) {
        htmlAuraChance.innerText = "INVENTORY FULL!";
        htmlAuraChance.style.color = "#ff3333";
        if(autoRoll) toggleAutoRoll();
        return;
    }
    isRolling = true;
    totalRolls++;
    checkProgression();

    const grandLuckThisRoll = buffGrandLuck;
    buffGrandLuck = 1; // consumed: one roll only
    expireGlobalLuckIfNeeded();
    const currentLuck = buffClover * buffPotionLuck * grandLuckThisRoll * adminLuckMult * globalLuckMult * (GLOVES[equippedGlove]?.luck || 1);
    const currentSpeed = buffSeashell * buffPotionSpeed * (GLOVES[equippedGlove]?.speed || 1);

    // Treat each displayed "1 in N" value as an exact base probability.
    // Auras are ordered rarest -> most common, with Basic receiving the remainder.
    let roll = Math.random();
    let rolledAura = AURAS[AURAS.length - 1];
    for (const aura of AURAS) {
        if (aura === AURAS[AURAS.length - 1]) break;
        const probability = Math.min(1, (1 / aura.chance) * currentLuck);
        if (roll < probability) {
            rolledAura = aura;
            break;
        }
        roll -= probability;
    }

    htmlAuraName.style.display = 'none';
    rouletteContainer.style.display = 'block';
    htmlAuraChance.innerText = "Spinning...";
    rouletteStrip.style.transition = 'none';
    rouletteStrip.style.transform = 'translateX(0px)';

    let stripHTML = '';
    const WIN_INDEX = 15; 
    for(let i=0; i<20; i++) {
        let displayAura = AURAS[Math.floor(Math.random() * AURAS.length)];
        if (i === WIN_INDEX) displayAura = rolledAura;
        stripHTML += `<div class="roulette-item" style="color:${displayAura.hex}">${displayAura.name}</div>`;
    }
    rouletteStrip.innerHTML = stripHTML;
    void rouletteStrip.offsetWidth;

    const offset = -(WIN_INDEX * ROULETTE_ITEM_WIDTH) + ROULETTE_ITEM_WIDTH / 2;
    const jitter = (Math.random() * 80) - 40; 
    const rollDuration = ROLL_DURATION_MS / currentSpeed;
    startRouletteTicks(rollDuration, currentSpeed);
    rouletteStrip.style.transition = `transform ${rollDuration}ms cubic-bezier(0.1, 0.8, 0.2, 1)`;
    rouletteStrip.style.transform = `translateX(${offset + jitter}px)`;

    setTimeout(() => {
        if (auraFilters[rolledAura.name]) {
            stopRouletteTicks();
            updateHUD(rolledAura);
            htmlAuraChance.innerText += " (FILTERED)";
            htmlAuraChance.style.color = "#ff4444";
            if (window._rollEvent) window._rollEvent.dispatchEvent(new CustomEvent('roll', { detail: { aura: rolledAura, filtered: true } }));
            isRolling = false;
            saveGame();
            if (autoRoll) setTimeout(startRoll, 300 / currentSpeed);
        } else {
            // Cutscene threshold: chance >= 5000 (includes new Void/Supernova/Omega)
            const hasCutscene = rolledAura.chance >= 5000 || rolledAura.cutsceneChance === true;
            if (hasCutscene) {
                playCutscene(rolledAura, () => finishRoll(rolledAura, currentSpeed));
            } else {
                finishRoll(rolledAura, currentSpeed);
            }
        }
    }, rollDuration);
}

function toggleAutoRoll() {
    autoRoll = !autoRoll;
    playUIClick();
    htmlAutoStatus.innerText = `[T] AUTO: ${autoRoll ? 'ON' : 'OFF'}`;
    htmlAutoStatus.style.color = autoRoll ? '#32CD32' : '#ffffff';
    if (autoRoll && !isRolling) startRoll();
}

function addAuraPolish(aura) {
    if (aura.style === 'none') return;
    const col = aura.color;
    const coreSize = aura.chance >= 5000 ? 0.58 : aura.chance >= 100 ? 0.42 : 0.3;
    const core = new THREE.Mesh(
        new THREE.SphereGeometry(coreSize, 16, 16),
        new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending })
    );
    core.position.y = 0.6;
    core.userData.auraCore = true;
    auraGroup.add(core);

    const halo = new THREE.Mesh(
        new THREE.TorusGeometry(coreSize * 1.8, 0.025, 8, 40),
        new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending })
    );
    halo.rotation.x = Math.PI / 2;
    halo.position.y = 0.6;
    halo.userData.auraHalo = true;
    auraGroup.add(halo);

    const sparkleCount = aura.chance >= 5000 ? 18 : 8;
    for (let i = 0; i < sparkleCount; i++) {
        const sparkle = new THREE.Mesh(
            new THREE.SphereGeometry(aura.chance >= 5000 ? 0.045 : 0.03, 6, 6),
            new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending })
        );
        const angle = Math.random() * Math.PI * 2;
        const radius = 0.65 + Math.random() * (aura.chance >= 5000 ? 1.7 : 0.8);
        sparkle.position.set(Math.cos(angle) * radius, 0.6 + (Math.random() - 0.5) * 1.8, Math.sin(angle) * radius);
        sparkle.userData.sparkle = true;
        sparkle.userData.orbitRadius = radius;
        sparkle.userData.orbitAngle = angle;
        sparkle.userData.orbitSpeed = 0.3 + Math.random() * 0.9;
        auraGroup.add(sparkle);
    }

    const glow = new THREE.Mesh(
        new THREE.SphereGeometry(coreSize * 1.9, 14, 14),
        new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.11, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    glow.position.y = 0.6;
    glow.userData.auraGlow = true;
    auraGroup.add(glow);

    const particleCount = aura.chance >= 25000 ? 56 : 28;
    const particlePositions = new Float32Array(particleCount * 3);
    const particleSeeds = Array.from({ length: particleCount }, (_, i) => ({
        angle: (i / particleCount) * Math.PI * 2,
        radius: 0.85 + (i % 7) * 0.16,
        phase: (i * 2.399963) % (Math.PI * 2),
        speed: 0.45 + (i % 5) * 0.14,
        height: -0.1 + (i % 9) * 0.18
    }));
    particleSeeds.forEach((particle, i) => {
        particlePositions[i * 3] = Math.cos(particle.angle) * particle.radius;
        particlePositions[i * 3 + 1] = 0.6 + particle.height;
        particlePositions[i * 3 + 2] = Math.sin(particle.angle) * particle.radius;
    });
    const particleGeometry = new THREE.BufferGeometry();
    particleGeometry.setAttribute('position', new THREE.BufferAttribute(particlePositions, 3));
    const particlePoints = new THREE.Points(particleGeometry, new THREE.PointsMaterial({
        color: col, size: aura.chance >= 25000 ? 0.13 : 0.095, transparent: true,
        opacity: 0.88, blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true
    }));
    particlePoints.userData.auraParticles = particleSeeds;
    auraGroup.add(particlePoints);
}

function applyAuraVisuals(aura) {
    equippedAura = aura;
    while (auraGroup.children.length > 0) {
        const child = auraGroup.children[0];
        auraGroup.remove(child);
        disposeObject3D(child);
    }
    auraLight.intensity = aura.chance > 1 ? 2.0 : 0;
    auraLight.color.setHex(aura.color);

    if (aura.style !== 'none') {
        const col = aura.color;

        if (aura.style === 'basic') {
            // Two concentric glowing rings
            [1.0, 1.5].forEach((r, i) => {
                const mat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.75 - i * 0.25 });
                const mesh = new THREE.Mesh(new THREE.TorusGeometry(r, 0.05, 8, 32), mat);
                mesh.position.y = 0.6; mesh.rotation.x = Math.PI / 2;
                auraGroup.add(mesh);
            });

        } else if (aura.style === 'ring') {
            // Triple rings at staggered angles
            [[1.2, 0], [1.0, Math.PI/3], [1.0, -Math.PI/3]].forEach(([r, tilt]) => {
                const mat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.75 });
                const mesh = new THREE.Mesh(new THREE.TorusGeometry(r, 0.055, 8, 32), mat);
                mesh.position.y = 0.6;
                mesh.rotation.set(Math.PI/2 + tilt * 0.5, tilt, 0);
                auraGroup.add(mesh);
            });

        } else if (aura.style === 'diamond') {
            // Solid octahedron with glowing wireframe overlay + equatorial ring
            const solidMat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.25 });
            const wireMat  = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.85, wireframe: true });
            const geo = new THREE.OctahedronGeometry(1.5, 0);
            [new THREE.Mesh(geo, solidMat), new THREE.Mesh(geo, wireMat)].forEach(m => {
                m.position.y = 0.6; auraGroup.add(m);
            });
            const ring = new THREE.Mesh(new THREE.TorusGeometry(1.1, 0.04, 8, 32),
                new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.7 }));
            ring.position.y = 0.6; ring.rotation.x = Math.PI / 2;
            auraGroup.add(ring);

        } else if (aura.style === 'complex') {
            // Dual counter-rotating icosahedra + glowing core orb
            const wireMat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.8, wireframe: true });
            const geo = new THREE.IcosahedronGeometry(1.5, 0);
            const m1 = new THREE.Mesh(geo, wireMat);
            const m2 = new THREE.Mesh(geo, wireMat);
            m1.position.y = m2.position.y = 0.6;
            m2.rotation.x = Math.PI / 2; m2.rotation.z = Math.PI / 4;
            const orb = new THREE.Mesh(new THREE.SphereGeometry(0.45, 12, 12),
                new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.55 }));
            orb.position.y = 0.6;
            [m1, m2, orb].forEach(m => auraGroup.add(m));

        } else if (aura.style === 'divine') {
            // Solid + wireframe icosahedron with outer halo ring
            const solidMat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.35 });
            const wireMat  = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.85, wireframe: true });
            const geo = new THREE.IcosahedronGeometry(1.8, 1);
            [new THREE.Mesh(geo, solidMat), new THREE.Mesh(geo, wireMat)].forEach(m => {
                m.position.y = 0.6; auraGroup.add(m);
            });
            const halo = new THREE.Mesh(new THREE.TorusGeometry(2.3, 0.07, 8, 48),
                new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.75 }));
            halo.position.y = 0.6; halo.rotation.x = Math.PI / 2;
            auraGroup.add(halo);

        } else if (aura.style === 'supernova') {
            // Three nested wireframe octahedra at different rotations + bright core
            [1.2, 1.7, 2.15].forEach((s, i) => {
                const mat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.75 - i * 0.18, wireframe: true });
                const mesh = new THREE.Mesh(new THREE.OctahedronGeometry(s, 1), mat);
                mesh.position.y = 0.6;
                mesh.rotation.set(i * 0.52, i * 0.35, i * 0.18);
                auraGroup.add(mesh);
            });
            const core = new THREE.Mesh(new THREE.SphereGeometry(0.55, 16, 16),
                new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.7 }));
            core.position.y = 0.6;
            auraGroup.add(core);

        } else if (aura.style === 'omega') {
            // Wireframe icosahedron + pulsing inner sphere + two rings
            const wireMat = new THREE.MeshBasicMaterial({ color: 0xFF2200, transparent: true, opacity: 0.75, wireframe: true });
            const main = new THREE.Mesh(new THREE.IcosahedronGeometry(2.2, 2), wireMat);
            main.position.y = 0.6;
            auraGroup.add(main);
            const innerMat = new THREE.MeshBasicMaterial({ color: 0xFFFFFF, transparent: true, opacity: 0.45 });
            const inner = new THREE.Mesh(new THREE.SphereGeometry(0.8, 16, 16), innerMat);
            inner.position.y = 0.6;
            auraGroup.add(inner);
            [1.85, 2.6].forEach(r => {
                const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.05, 8, 40),
                    new THREE.MeshBasicMaterial({ color: 0xFF4400, transparent: true, opacity: 0.6 }));
                ring.position.y = 0.6; ring.rotation.x = Math.PI / 2;
                auraGroup.add(ring);
            });

        } else if (aura.style === 'eclipse') {
            // Dark core sphere + bright equatorial ring + wispy halo shell
            const coreMat = new THREE.MeshBasicMaterial({ color: 0x110022, transparent: true, opacity: 0.95 });
            const core = new THREE.Mesh(new THREE.SphereGeometry(0.95, 20, 20), coreMat);
            core.position.y = 0.6;
            auraGroup.add(core);
            const ringMat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 1.0 });
            const eclipseRing = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.14, 18, 64), ringMat);
            eclipseRing.position.y = 0.6; eclipseRing.rotation.x = Math.PI / 2;
            auraGroup.add(eclipseRing);
            const haloMat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.25 });
            const halo = new THREE.Mesh(new THREE.TorusGeometry(1.9, 0.055, 8, 40), haloMat);
            halo.position.y = 0.6; halo.rotation.x = Math.PI / 2;
            auraGroup.add(halo);
            const shellMat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.45, wireframe: true });
            const shell = new THREE.Mesh(new THREE.SphereGeometry(1.85, 8, 8), shellMat);
            shell.position.y = 0.6;
            auraGroup.add(shell);

        } else if (aura.style === 'nebula') {
            // Five tilted rings at varying angles forming a cosmic disc
            const angles = [0, Math.PI/4, Math.PI/2, 3*Math.PI/4, Math.PI/6];
            const radii  = [1.0, 1.35, 1.65, 1.2, 0.85];
            angles.forEach((angle, i) => {
                const mat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.65 - i * 0.07 });
                const mesh = new THREE.Mesh(new THREE.TorusGeometry(radii[i], 0.045, 8, 36), mat);
                mesh.position.y = 0.6;
                mesh.rotation.set(Math.PI/2 + Math.cos(angle) * 1.2, angle, Math.sin(angle) * 0.8);
                auraGroup.add(mesh);
            });
            const coreMat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.5 });
            const core = new THREE.Mesh(new THREE.SphereGeometry(0.4, 14, 14), coreMat);
            core.position.y = 0.6;
            auraGroup.add(core);

        } else if (aura.style === 'genesis') {
            // Nested geometric shells — the origin of all auras
            const geos = [
                new THREE.IcosahedronGeometry(2.5, 2),
                new THREE.OctahedronGeometry(1.9, 1),
                new THREE.TetrahedronGeometry(1.2, 0),
            ];
            geos.forEach((geo, i) => {
                const mat = new THREE.MeshBasicMaterial({
                    color: 0xFFFFFF, transparent: true,
                    opacity: 0.22 + i * 0.18, wireframe: i < 2
                });
                const mesh = new THREE.Mesh(geo, mat);
                mesh.position.y = 0.6;
                auraGroup.add(mesh);
            });
            const coreMat = new THREE.MeshBasicMaterial({ color: 0xFFFFFF, transparent: true, opacity: 0.95 });
            const core = new THREE.Mesh(new THREE.SphereGeometry(0.55, 18, 18), coreMat);
            core.position.y = 0.6;
            auraGroup.add(core);
            // Outer halo ring
            const haloMat = new THREE.MeshBasicMaterial({ color: 0xFFFFFF, transparent: true, opacity: 0.5 });
            const halo = new THREE.Mesh(new THREE.TorusGeometry(2.9, 0.06, 8, 48), haloMat);
            halo.position.y = 0.6; halo.rotation.x = Math.PI / 2;
            auraGroup.add(halo);

        } else {
            // Fallback
            const glowMat = new THREE.MeshBasicMaterial({ color: aura.color, transparent: true, opacity: 0.6, wireframe: false });
            const mesh = new THREE.Mesh(new THREE.TorusGeometry(1.2, 0.05, 8, 24), glowMat);
            mesh.position.y = 0.6; mesh.rotation.x = Math.PI/2;
            auraGroup.add(mesh);
        }
    }
    addAuraPolish(aura);
}

function disposeObject3D(object) {
    object.traverse(child => {
        if (child.geometry) child.geometry.dispose();
        if (child.material) {
            const materials = Array.isArray(child.material) ? child.material : [child.material];
            materials.forEach(material => material.dispose());
        }
    });
}

loadGame();
applyAuraVisuals(equippedAura);
updateHUD(equippedAura);

/** ============================================================
 *  UI MODALS
 * ============================================================ */
function toggleModal(id) {
    const modal = byId(id);
    const isOpen = modal.style.display === 'flex';
    playUIClick();
    document.querySelectorAll<HTMLElement>('.modal-ui').forEach(m => { m.classList.remove('open'); m.style.display = 'none'; });
    if (isOpen) {
        document.body.requestPointerLock();
    } else {
        document.exitPointerLock();
        modal.style.display = 'flex';
        requestAnimationFrame(() => modal.classList.add('open'));
        if (id === 'inventory-ui') renderInventory();
        if (id === 'trade-ui') { updateTradeUI(); renderCraftUI(); }
        if (id === 'glove-ui') renderGloveUI();
        if (id === 'filter-ui') renderFilterUI();
        if (id === 'quest-ui') renderQuestUI();
    }
}

function renderQuestUI() {
    byId('quest-roll-progress').textContent = `${questProgress.rolls} / ${FIRST_STEPS_TARGETS.rolls}`;
    byId('quest-clover-progress').textContent = `${questProgress.clovers} / ${FIRST_STEPS_TARGETS.clovers}`;
    const complete = isFirstStepsComplete(questProgress);
    const status = byId('quest-status');
    const claimButton = byId('quest-claim-button') as HTMLButtonElement;
    if (questProgress.claimed) {
        status.textContent = 'Quest claimed. Your Luck Potion is in the Items tab.';
        claimButton.textContent = 'Reward Claimed';
        claimButton.disabled = true;
    } else if (complete) {
        status.textContent = 'All objectives complete. Claim your reward: 1 Luck Potion.';
        claimButton.textContent = 'Claim Luck Potion';
        claimButton.disabled = false;
    } else {
        status.textContent = 'Reward: 1 Luck Potion. Progress saves automatically.';
        claimButton.textContent = 'Claim Luck Potion';
        claimButton.disabled = true;
    }
}

function updateQuestProgress(objective: 'rolls' | 'clovers') {
    if (!advanceQuestProgress(questProgress, objective)) return;
    saveGame();
    if (byId('quest-ui').style.display === 'flex') renderQuestUI();
}

function claimQuestReward() {
    if (questProgress.claimed || !isFirstStepsComplete(questProgress)) return;
    questProgress.claimed = true;
    potions.luck++;
    playPickup('potion_luck');
    saveGame();
    renderInventory();
    renderQuestUI();
    addChatMsg('📜 Wayfinder quest completed! You received a <b style="color:#32CD32;">Luck Potion</b>.', 'system', 9000);
}

byId('quest-claim-button').addEventListener('click', claimQuestReward);
byId('quest-close-button').addEventListener('click', () => toggleModal('quest-ui'));
byId('quest-open-button').addEventListener('click', (event: Event) => {
    event.stopPropagation();
    toggleModal('quest-ui');
});

function renderInventory() {
    const list = byId('inv-list');
    setInventoryTab(activeInventoryTab, false);
    byId('inv-count').innerText = inventory.length;
    list.innerHTML = renderAuraList(inventory, equippedAura);
    byId('qty-luck-pot').innerText = potions.luck;
    byId('qty-speed-pot').innerText = potions.speed;
    byId('qty-grandluck-pot').innerText = potions.grandLuck;
    byId('btn-use-luck').disabled = potions.luck <= 0;
    byId('btn-use-speed').disabled = potions.speed <= 0;
    const glBtn = byId('btn-use-grandluck');
    glBtn.disabled = potions.grandLuck <= 0 || buffGrandLuck > 1;
    glBtn.textContent = buffGrandLuck > 1 ? '⚡ Ready!' : 'Use';
    const craftedList = byId('crafted-list');
    if (craftedList) {
        craftedList.innerHTML = Object.entries(CRAFTABLES).map(([key, item]) => `
            <div class="inv-item"><span style="color:${item.color};font-weight:bold;">${item.name} (x${craftables[key]})</span>
            <button class="btn-action" onclick="useCraftable('${key}')" ${craftables[key] <= 0 ? 'disabled' : ''}>Use</button></div>`).join('');
    }
}
function setInventoryTab(tab: 'auras' | 'items', playSound = true) {
    if (tab !== 'auras' && tab !== 'items') return;
    activeInventoryTab = tab;
    const aurasTab = byId('inventory-tab-auras');
    const itemsTab = byId('inventory-tab-items');
    const aurasPanel = byId('inventory-panel-auras');
    const itemsPanel = byId('inventory-panel-items');
    aurasTab.setAttribute('aria-selected', String(tab === 'auras'));
    itemsTab.setAttribute('aria-selected', String(tab === 'items'));
    aurasPanel.hidden = tab !== 'auras';
    itemsPanel.hidden = tab !== 'items';
    if (playSound) playUIClick();
}
(window as any).setInventoryTab = setInventoryTab;
window.equipItem = (i) => { if (!inventory[i]) return; playUIClick(); autoEquipEnabled = false; applyAuraVisuals(inventory[i]); updateHUD(inventory[i]); renderInventory(); saveGame(); };
window.deleteItem = (i) => {
    const item = inventory[i];
    if (!item) return;
    playUIClick();
    inventory.splice(i, 1); renderInventory(); updateTradeUI(); saveGame();
    if (item === equippedAura && !inventory.includes(item)) {
        const fallback = AURAS[AURAS.length - 1];
        autoEquipEnabled = true;
        applyAuraVisuals(fallback);
        updateHUD(fallback);
        renderInventory();
        saveGame();
    }
};
window.usePotion = (type) => {
    if (potions[type] > 0) {
        potions[type]--;
        playPickup('potion_' + type);
        if (type === 'luck') { buffPotionLuck = 1.5; potionLuckTimer = 180; }
        if (type === 'speed') { buffPotionSpeed = 1.3; potionSpeedTimer = 180; }
        if (type === 'grandLuck') {
            buffGrandLuck = 1000;
            addChatMsg('⚗️ <b style="color:#FFD700;">Grand Luck Elixir</b> activated! Next roll is <b style="color:#FFD700;">1000× luck</b>!', 'system', 0);
        }
        renderInventory();
        saveGame();
    }
};

function renderFilterUI() {
    const list = byId('filter-list');
    let htmlStr = '';
    AURAS.forEach(aura => {
        htmlStr += `<div class="inv-item" style="justify-content: flex-start; gap: 15px;"><label class="filter-label"><input type="checkbox" onchange="toggleFilter('${aura.name}')" ${auraFilters[aura.name] ? 'checked' : ''}><span style="color:${aura.hex}; font-weight:bold; min-width: 100px;">${aura.name}</span></label></div>`;
    });
    list.innerHTML = htmlStr;
}
window.toggleFilter = (name) => { if (!(name in auraFilters)) return; playUIClick(); auraFilters[name] = !auraFilters[name]; saveGame(); };

function updateTradeUI() {
    const basicQty = getAuraCount("Basic");
    const goodQty = getAuraCount("Good");
    const immortalQty = getAuraCount("Immortal");
    byId('trade-qty-basic').innerText = basicQty;
    byId('trade-qty-good').innerText = goodQty;
    byId('trade-qty-immortal').innerText = immortalQty;
    byId('btn-trade-luck').disabled = !(basicQty >= 5 && goodQty >= 1);
    byId('btn-trade-speed').disabled = !(goodQty >= 2);
    byId('btn-trade-grandluck').disabled = !(immortalQty >= 1 && basicQty >= 10);
}

window.tradeLuck = () => {
    if (getAuraCount("Basic") >= 5 && getAuraCount("Good") >= 1) {
        playPickup('clover'); removeAuras("Basic", 5); removeAuras("Good", 1); potions.luck++; updateTradeUI(); renderInventory(); saveGame();
    }
};
window.tradeSpeed = () => {
    if (getAuraCount("Good") >= 2) {
        playPickup('seashell'); removeAuras("Good", 2); potions.speed++; updateTradeUI(); renderInventory(); saveGame();
    }
};

window.tradeGrandLuck = () => {
    if (getAuraCount("Immortal") >= 1 && getAuraCount("Basic") >= 10) {
        playPickup('clover');
        removeAuras("Immortal", 1);
        removeAuras("Basic", 10);
        potions.grandLuck++;
        updateTradeUI();
        renderInventory();
        addChatMsg('⚗️ Traded for a <b style="color:#FFD700;">Grand Luck Elixir</b>!', 'system', 8000);
        saveGame();
    }
};

function hasCraftCost(cost) {
    return cost.every(([name, amount]) => getAuraCount(name) >= amount);
}
function spendCraftCost(cost) {
    cost.forEach(([name, amount]) => removeAuras(name, amount));
}
function formatCost(cost) { return cost.map(([name, amount]) => `${amount} ${name}`).join(' + '); }
function renderCraftUI() {
    const list = byId('craft-list');
    if (!list) return;
    list.innerHTML = Object.entries(CRAFTABLES).map(([key, item]) => `
        <div class=\"trade-item\"><div><strong style=\"color:${item.color};\">${item.name}</strong><br><small>Cost: ${formatCost(item.cost)}</small></div>
        <button class=\"btn-action\" onclick=\"craftItem('${key}')\" ${hasCraftCost(item.cost) ? '' : 'disabled'}>Craft</button></div>`).join('');
}
window.craftItem = key => {
    const item = CRAFTABLES[key];
    if (!item || !hasCraftCost(item.cost)) return;
    spendCraftCost(item.cost); craftables[key]++; playUIClick(); renderCraftUI(); renderInventory(); saveGame();
    addChatMsg(`Crafted <b style=\"color:${item.color};\">${item.name}</b>.`, 'system', 7000);
};
window.useCraftable = key => {
    if (!craftables[key]) return;
    craftables[key]--;
    const effect = CRAFTABLES[key].effect;
    if (effect === 'luck') { buffPotionLuck = Math.max(buffPotionLuck, 1.75); potionLuckTimer = Math.max(potionLuckTimer, 300); }
    if (effect === 'speed') { buffPotionSpeed = Math.max(buffPotionSpeed, 1.55); potionSpeedTimer = Math.max(potionSpeedTimer, 240); }
    if (effect === 'grand25') buffGrandLuck = Math.max(buffGrandLuck, 25);
    if (effect === 'grand100') buffGrandLuck = Math.max(buffGrandLuck, 100);
    if (effect === 'grand500') buffGrandLuck = Math.max(buffGrandLuck, 500);
    renderInventory(); saveGame();
};
function renderGloveUI() {
    const list = byId('glove-list');
    if (!list) return;
    list.innerHTML = Object.entries(GLOVES).map(([key, glove]) => {
        const owned = ownedGloves.includes(key);
        const equipped = equippedGlove === key;
        return `<div class=\"trade-item\"><div><strong style=\"color:${glove.color};\">${glove.name}</strong><br><small>Luck ×${glove.luck} • Speed ×${glove.speed}<br>Cost: ${formatCost(glove.cost)}</small></div><button class=\"btn-action\" onclick=\"${owned ? `equipGlove('${key}')` : `craftGlove('${key}')`}\" ${!owned && !hasCraftCost(glove.cost) ? 'disabled' : ''}>${equipped ? 'Equipped' : (owned ? 'Equip' : 'Craft')}</button></div>`;
    }).join('');
    const active = GLOVES[equippedGlove];
    byId('equipped-glove').textContent = active ? `Equipped: ${active.name}` : 'Equipped: None';
}
window.craftGlove = key => {
    const glove = GLOVES[key];
    if (!glove || ownedGloves.includes(key) || !hasCraftCost(glove.cost)) return;
    spendCraftCost(glove.cost); ownedGloves.push(key); equippedGlove = key; playUIClick(); renderGloveUI(); renderInventory(); saveGame();
    addChatMsg(`The Glovewright forged <b style=\"color:${glove.color};\">${glove.name}</b>.`, 'system', 9000);
};
window.equipGlove = key => { if (!ownedGloves.includes(key)) return; equippedGlove = key; renderGloveUI(); saveGame(); };

/** ============================================================
 *  CONTROLS & PHYSICS
 * ============================================================ */
let pitch = 0, yaw = 0;
const keys = { w: false, a: false, s: false, d: false, space: false };
const velocity = new THREE.Vector3();
let canJump = false;
let walkSpeed = 4.0;
const WALK_SPEED_CAP = 10.5;
const WALK_SPEED_RAMP = 0.8;
const MAX_STEP_HEIGHT = 0.42;
const DASH_SPEED = 13;
const DASH_COOLDOWN = 1.15;
let dashCooldown = 0;
let nearNPC = false;
let nearGloveNPC = false;
let nearQuestBoard = false;

byId('ui').addEventListener('click', () => {
    if (!gameStarted) {
        gameStarted = true;
        byId('music-btn').style.display = 'block';
        byId('quest-open-button').style.display = 'block';
        startMusic();
        chatContainer.style.display = 'none';
        addChatMsg('🎮 Welcome! Press <b>Enter</b> to chat.', 'system', 15000);
        chatContainer.style.display = 'flex';
        chatContainer._hideTimer = setTimeout(() => { if (!chatOpen) chatContainer.style.display = 'none'; }, 12000);
    }
    const anyModalOpen = Array.from(document.querySelectorAll<HTMLElement>('.modal-ui')).some(m => m.style.display === 'flex');
    if (!anyModalOpen && gameStarted) document.body.requestPointerLock();
});

document.addEventListener('pointerlockchange', () => {
    const locked = document.pointerLockElement === document.body;
    const anyModalOpen = Array.from(document.querySelectorAll<HTMLElement>('.modal-ui')).some(m => m.style.display === 'flex');
    byId('ui').style.display = locked ? 'none' : (anyModalOpen ? 'none' : 'flex');
    byId('crosshair').style.display = locked ? 'block' : 'none';
    if (!locked) keys.w = keys.a = keys.s = keys.d = keys.space = false;
});

document.addEventListener('mousemove', e => {
    if (document.pointerLockElement === document.body) {
        yaw -= e.movementX * 0.002;
        pitch = Math.max(-Math.PI/3, Math.min(Math.PI/3, pitch - e.movementY * 0.002));
    }
});

document.addEventListener('keydown', e => {
    if (e.repeat) return;
    if (chatOpen) return;
    if (e.code === 'KeyW') keys.w = true;
    if (e.code === 'KeyS') keys.s = true;
    if (e.code === 'KeyA') keys.a = true;
    if (e.code === 'KeyD') keys.d = true;
    if (e.code === 'Space') { keys.space = true; }
    if ((e.code === 'ShiftLeft' || e.code === 'ShiftRight') && document.pointerLockElement && dashCooldown <= 0) {
        const dashDir = new THREE.Vector3();
        if (keys.w) dashDir.z += 1; if (keys.s) dashDir.z -= 1;
        if (keys.a) dashDir.x -= 1; if (keys.d) dashDir.x += 1;
        if (dashDir.lengthSq() === 0) dashDir.z = 1;
        dashDir.normalize();
        const forward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
        const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
        velocity.x += (forward.x * dashDir.z + right.x * dashDir.x) * DASH_SPEED;
        velocity.z += (forward.z * dashDir.z + right.z * dashDir.x) * DASH_SPEED;
        dashCooldown = DASH_COOLDOWN;
    }
    if (e.code === 'KeyR' && document.pointerLockElement) startRoll();
    if (e.code === 'KeyT' && document.pointerLockElement) toggleAutoRoll();
    if (e.code === 'KeyI' && gameStarted) toggleModal('inventory-ui');
    if (e.code === 'KeyF' && gameStarted) toggleModal('filter-ui');
    const anyModalOpen = Array.from(document.querySelectorAll<HTMLElement>('.modal-ui')).some(m => m.style.display === 'flex');
    if (e.code === 'KeyE' && gameStarted && !anyModalOpen && nearQuestBoard) toggleModal('quest-ui');
    else if (e.code === 'KeyE' && gameStarted && !anyModalOpen && nearNPC) toggleModal(nearGloveNPC ? 'glove-ui' : 'trade-ui');
});

document.addEventListener('keyup', e => {
    if (e.code === 'KeyW') keys.w = false;
    if (e.code === 'KeyS') keys.s = false;
    if (e.code === 'KeyA') keys.a = false;
    if (e.code === 'KeyD') keys.d = false;
    if (e.code === 'Space') keys.space = false;
});

let lastPickupSoundTime = {};
let prevTime = performance.now();
let lastHudUpdate = 0;
function animate() {
    requestAnimationFrame(animate);
    const time = performance.now();
    const delta = Math.min((time - prevTime) / 1000, 0.1); 
    prevTime = time;

    if (!gameStarted) {
        camera.position.set(Math.sin(time * 0.0002) * 50, 40, Math.cos(time * 0.0002) * 50);
        camera.lookAt(0, 0, 0);
        renderer.render(scene, camera);
        return;
    }

    if (velocity.lengthSq() > 0.1 && document.pointerLockElement) {
        const walkCycle = Math.sin(time * 0.015);
        avatarBones.leftArm.rotation.x = walkCycle * 0.6;
        avatarBones.rightArm.rotation.x = -walkCycle * 0.6;
        avatarBones.leftLeg.rotation.x = -walkCycle * 0.6;
        avatarBones.rightLeg.rotation.x = walkCycle * 0.6;
    } else {
        avatarBones.leftArm.rotation.x *= 0.8;
        avatarBones.rightArm.rotation.x *= 0.8;
        avatarBones.leftLeg.rotation.x *= 0.8;
        avatarBones.rightLeg.rotation.x *= 0.8;
    }

    expireGlobalLuckIfNeeded();
    const currentLuck = buffClover * buffPotionLuck * adminLuckMult * globalLuckMult * (GLOVES[equippedGlove]?.luck || 1);
    const currentSpeed = buffSeashell * buffPotionSpeed * (GLOVES[equippedGlove]?.speed || 1);
    walkSpeed = Math.min(WALK_SPEED_CAP, walkSpeed + WALK_SPEED_RAMP * delta);
    dashCooldown = Math.max(0, dashCooldown - delta);
    gloveNpcOrb.rotation.z += delta * 0.8;

    if (auraGroup.children.length > 0) {
        auraGroup.rotation.y += equippedAura.speed;
        auraGroup.children.forEach((child, index) => {
            if (child.userData.sparkle) {
                child.userData.orbitAngle += child.userData.orbitSpeed * delta;
                child.position.x = Math.cos(child.userData.orbitAngle) * child.userData.orbitRadius;
                child.position.z = Math.sin(child.userData.orbitAngle) * child.userData.orbitRadius;
                child.position.y = 0.6 + Math.sin(time * 0.003 + index) * 0.75;
            } else if (child.userData.auraCore) {
                const pulse = 1 + Math.sin(time * 0.004) * 0.12;
                child.scale.setScalar(pulse);
            } else if (child.userData.auraHalo) {
                child.rotation.z += equippedAura.speed * 0.6;
                child.scale.setScalar(1 + Math.sin(time * 0.003) * 0.08);
            } else if (child.userData.auraGlow) {
                const pulse = 1 + Math.sin(time * 0.0025) * 0.12;
                child.scale.setScalar(pulse);
                child.material.opacity = 0.08 + (Math.sin(time * 0.003) + 1) * 0.035;
            } else if (child.userData.auraParticles) {
                const positions = child.geometry.attributes.position.array as Float32Array;
                child.userData.auraParticles.forEach((particle, i) => {
                    const angle = particle.angle + time * 0.00045 * particle.speed;
                    positions[i * 3] = Math.cos(angle) * particle.radius;
                    positions[i * 3 + 1] = 0.6 + particle.height + Math.sin(time * 0.002 + particle.phase) * 0.22;
                    positions[i * 3 + 2] = Math.sin(angle) * particle.radius;
                });
                child.geometry.attributes.position.needsUpdate = true;
            }
        });
        if(equippedAura.style === 'complex' || equippedAura.style === 'divine' || equippedAura.style === 'supernova' || equippedAura.style === 'omega' || equippedAura.style === 'eclipse' || equippedAura.style === 'nebula' || equippedAura.style === 'genesis') {
            auraGroup.children[0].rotation.x += equippedAura.speed * 0.5;
            if (equippedAura.style === 'omega' && auraGroup.children[1]) {
                auraGroup.children[1].rotation.y += equippedAura.speed * 0.8;
            }
            if (equippedAura.style === 'complex' && auraGroup.children[1]) {
                auraGroup.children[1].rotation.z -= equippedAura.speed * 0.7;
            }
            if (equippedAura.style === 'genesis') {
                if (auraGroup.children[1]) auraGroup.children[1].rotation.z += equippedAura.speed * 0.65;
                if (auraGroup.children[2]) auraGroup.children[2].rotation.x -= equippedAura.speed * 1.1;
            }
            if (equippedAura.style === 'nebula') {
                auraGroup.children.forEach((c, i) => { if (i > 0) c.rotation.z += equippedAura.speed * (0.4 + i * 0.15); });
            }
        }
    }
    if (isRolling && auraGroup.children.length > 0) auraGroup.rotation.y += (0.4 * currentSpeed);
    auraLight.intensity = equippedAura.chance > 1 ? 1.7 + (Math.sin(time * 0.003) + 1) * 0.25 : 0;

    if (cloverTimer > 0) { cloverTimer -= delta; if (cloverTimer <= 0) buffClover = 1; }
    if (potionLuckTimer > 0) { potionLuckTimer -= delta; if (potionLuckTimer <= 0) buffPotionLuck = 1; }
    if (seashellTimer > 0) { seashellTimer -= delta; if (seashellTimer <= 0) buffSeashell = 1; }
    if (potionSpeedTimer > 0) { potionSpeedTimer -= delta; if (potionSpeedTimer <= 0) buffPotionSpeed = 1; }

    if (time - lastHudUpdate >= 100) {
        lastHudUpdate = time;
        const globalSecs = globalLuckExpiresAt > 0 ? Math.max(0, Math.ceil((globalLuckExpiresAt - Date.now()) / 1000)) : 0;
        if (globalSecs === 0 && globalLuckMult > 1) { globalLuckMult = 1; globalLuckExpiresAt = 0; }
        const luckSecs = Math.max(cloverTimer, potionLuckTimer, globalSecs);
        const globalLabel = globalLuckMult > 1 ? ` · GLOBAL ×${globalLuckMult} (${globalSecs}s)` : '';
        htmlLuckStatus.innerText = `LUCK: x${currentLuck.toFixed(2)}${globalLabel} ${luckSecs > 0 ? '('+Math.ceil(luckSecs)+'s)' : ''}`;
        htmlLuckStatus.style.color = currentLuck >= 5 ? '#FFD700' : (currentLuck > 1 ? '#32CD32' : '#ffffff');
        htmlLuckStatus.style.boxShadow = currentLuck > 1 ? `0 0 10px ${htmlLuckStatus.style.color}` : 'none';

        const speedSecs = Math.max(seashellTimer, potionSpeedTimer);
        htmlSpeedStatus.innerText = `SPEED: ${walkSpeed.toFixed(1)}/${WALK_SPEED_CAP} ×${currentSpeed.toFixed(2)} ${speedSecs > 0 ? '('+Math.ceil(speedSecs)+'s)' : ''}`;
        htmlSpeedStatus.style.color = currentSpeed > 1 ? '#FFC0CB' : '#ffffff';
        htmlSpeedStatus.style.boxShadow = currentSpeed > 1 ? '0 0 10px #FFC0CB' : 'none';
    }

    mapDecorations.forEach((decoration, index) => {
        if (decoration.userData.crystal) {
            decoration.rotation.y += delta * 0.25;
            decoration.position.y = decoration.userData.baseY + Math.sin(time * 0.002 + index) * 0.025;
        }
        if (decoration.userData.lantern) {
            decoration.userData.lantern.material.opacity = 0.65 + Math.sin(time * 0.004 + index) * 0.18;
        }
    });

    pickables.forEach(p => {
        if (p.active) {
            p.mesh.rotation.y += delta * (p.isGolden ? 2.5 : 1);
            p.mesh.position.y = p.baseY + Math.sin(time / 200) * (p.isGolden ? 0.005 : 0.003); 
            if (playerGroup.position.distanceTo(p.mesh.position) < 2.5) {
                p.active = false;
                p.mesh.visible = false;
                const now = performance.now();
                if (!lastPickupSoundTime[p.type] || now - lastPickupSoundTime[p.type] > 100) {
                    playPickup(p.type);
                    lastPickupSoundTime[p.type] = now;
                }
                if (p.type === 'clover') {
                    cloversPickedUp++; checkProgression();
                    p.respawnTimer = p.isGolden ? 360 : 180;
                    if (p.isGolden) { buffClover = 5.0; cloverTimer = 300; } 
                    else if (buffClover < 5) { buffClover = 1.4; cloverTimer = 240; }
                } else if (p.type === 'seashell') {
                    p.respawnTimer = 240; buffSeashell = 1.5; seashellTimer = 120;
                } else if (p.type === 'potion_luck') {
                    p.respawnTimer = 300; potions.luck++;
                } else if (p.type === 'potion_speed') {
                    p.respawnTimer = 300; potions.speed++;
                }
                if (p.type === 'clover') updateQuestProgress('clovers');
                saveGame();
            }
        } else {
            p.respawnTimer -= delta;
            if (p.respawnTimer <= 0) {
                p.active = true;
                p.mesh.visible = true;
                if (p.type === 'clover') {
                    p.isGolden = Math.random() < 0.10;
                    const c = p.isGolden ? 0xFFD700 : 0x32CD32;
                    const e = p.isGolden ? 0xAA8800 : 0x114411;
                    p.mesh.children.forEach(ch => { if(ch.material) { ch.material.color.setHex(c); ch.material.emissive.setHex(e); }});
                    let l = p.mesh.children.find(ch => ch.type === 'PointLight');
                    if (p.isGolden && !l) p.mesh.add(new THREE.PointLight(0xFFD700, 1, 3));
                    else if (!p.isGolden && l) p.mesh.remove(l);
                }
                const candidates = p.type === 'clover' ? landSpawnPoints : (p.type === 'seashell' ? beachSpawnPoints : spawnPoints);
                const pt = candidates[Math.floor(Math.random() * candidates.length)] || spawnPoints[0];
                if (!pt) return;
                let yOff = p.type === 'clover' ? 0.8 : (p.type === 'seashell' ? 0.6 : 0.5);
                p.mesh.position.set(pt.x, pt.y + yOff, pt.z);
                p.baseY = pt.y + yOff;
            }
        }
    });

    const distToNPC = playerGroup.position.distanceTo(npcGroup.position);
    const distToGloveNPC = playerGroup.position.distanceTo(gloveNpcGroup.position);
    const distToQuestBoard = playerGroup.position.distanceTo(questBoardGroup.position);
    nearNPC = distToNPC < 7 || distToGloveNPC < 7;
    nearGloveNPC = distToGloveNPC < 7;
    nearQuestBoard = distToQuestBoard < 5;
    interactionPrompt.innerText = nearQuestBoard ? '[E] View quests' : (nearGloveNPC ? '[E] Craft Gloves' : '[E] Trade');
    interactionPrompt.style.display = (nearNPC || nearQuestBoard) && document.pointerLockElement ? 'block' : 'none';

    velocity.x -= velocity.x * 7.5 * delta;
    velocity.z -= velocity.z * 7.5 * delta;
    velocity.y -= 30.0 * delta;

    if (document.pointerLockElement === document.body) {
        const dir = new THREE.Vector3();
        if (keys.w) dir.z += 1; if (keys.s) dir.z -= 1;
        if (keys.a) dir.x -= 1; if (keys.d) dir.x += 1;
        if (dir.lengthSq() > 0) dir.normalize();
        const forward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
        const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
        const targetX = (forward.x * dir.z + right.x * dir.x) * walkSpeed * currentSpeed;
        const targetZ = (forward.z * dir.z + right.z * dir.x) * walkSpeed * currentSpeed;
        const blend = 1 - Math.exp(-8 * delta);
        velocity.x += (targetX - velocity.x) * blend;
        velocity.z += (targetZ - velocity.z) * blend;
        if (keys.space && canJump) { velocity.y = 9.5; canJump = false; }
    }

    const previousX = playerGroup.position.x;
    const previousZ = playerGroup.position.z;
    playerGroup.position.addScaledVector(velocity, delta);
    playerGroup.rotation.y = yaw;

    // Only explicitly registered solid map props block the local player.
    // Resolve X/Z independently so the player can slide along a trunk or rock.
    const overlapsSolid = (x: number, z: number) => solidMapColliders.some(collider => {
        const verticalOverlap = playerGroup.position.y < collider.maxY &&
            playerGroup.position.y + PLAYER_COLLIDER_HEIGHT > collider.minY;
        if (!verticalOverlap) return false;
        const minDistance = collider.radius + PLAYER_COLLIDER_RADIUS;
        const dx = x - collider.x, dz = z - collider.z;
        return dx * dx + dz * dz < minDistance * minDistance;
    });
    const proposedX = playerGroup.position.x;
    const proposedZ = playerGroup.position.z;
    const sweepSteps = Math.max(1, Math.ceil(Math.max(Math.abs(proposedX - previousX), Math.abs(proposedZ - previousZ)) / 0.25));
    let safeX = previousX, safeZ = previousZ;
    for (let step = 1; step <= sweepSteps; step++) {
        const candidateX = previousX + (proposedX - previousX) * step / sweepSteps;
        const candidateZ = previousZ + (proposedZ - previousZ) * step / sweepSteps;
        if (!overlapsSolid(candidateX, candidateZ)) {
            safeX = candidateX;
            safeZ = candidateZ;
            continue;
        }
        const blockX = overlapsSolid(candidateX, safeZ);
        const blockZ = overlapsSolid(safeX, candidateZ);
        if (!blockX) safeX = candidateX;
        else velocity.x = 0;
        if (!blockZ) safeZ = candidateZ;
        else velocity.z = 0;
        if (blockX && blockZ) break;
    }
    playerGroup.position.x = safeX;
    playerGroup.position.z = safeZ;

    const gx = Math.round(playerGroup.position.x);
    const gz = Math.round(playerGroup.position.z);
    let groundY = terrainHeightMap[`${gx},${gz}`];
    // Terrain columns have a top face at map height + 0.5 because their box
    // is scaled to y + 1 and centered at y / 2. Keep avatar feet on that face.
    let playerGroundY = groundY === undefined ? undefined : groundY + 0.5;
    if (playerGroundY !== undefined) {
        // A full terrain block is not a step: stop horizontal motion and jump up instead.
        if (playerGroundY > playerGroup.position.y + MAX_STEP_HEIGHT && velocity.y <= 0) {
            playerGroup.position.x = previousX; playerGroup.position.z = previousZ;
            velocity.x = 0; velocity.z = 0;
            groundY = terrainHeightMap[`${Math.round(previousX)},${Math.round(previousZ)}`];
            playerGroundY = groundY === undefined ? undefined : groundY + 0.5;
        }
        if (playerGroundY !== undefined && playerGroup.position.y < playerGroundY) {
            playerGroup.position.y = playerGroundY; velocity.y = 0; canJump = true;
        }
    } else if (playerGroup.position.y < -5) {
        playerGroup.position.set(0, 15, 5); velocity.set(0,0,0);
    }

    const camDist = 5;
    camera.position.set(
        playerGroup.position.x + camDist * Math.sin(yaw) * Math.cos(pitch),
        playerGroup.position.y + 1.5 - camDist * Math.sin(pitch),
        playerGroup.position.z + camDist * Math.cos(yaw) * Math.cos(pitch)
    );
    camera.lookAt(playerGroup.position.x, playerGroup.position.y + 1, playerGroup.position.z);
    publishPlayerPosition();
    remotePlayers.forEach((avatar) => {
        const phase = time * .012;
        avatar.userData.walkParts.forEach((part, index) => {
            part.rotation.x = avatar.userData.moving ? Math.sin(phase + index * Math.PI) * .35 : part.rotation.x * .82;
        });
    });
    renderer.render(scene, camera);
}

window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    resizeRenderer();
});

animate();

/** ============================================================
 *  CHAT SYSTEM
 * ============================================================ */
const chatMessages = byId('chat-messages');
const chatInput = byId('chat-input');
const chatContainer = byId('chat-container');
let chatOpen = false;
const MAX_CHAT_MSGS = 30;

const AURA_CHAT_CLASS = {
    'Basic': 'roll', 'Good': 'roll', 'Rare': 'rare', 'Epic': 'epic',
    'Legendary': 'legendary', 'Mythic': 'mythic', 'Immortal': 'immortal',
    'Divine': 'divine', 'Celestial': 'celestial', 'Galactic': 'galactic',
    'Void': 'void', 'Supernova': 'supernova', 'Omega': 'omega',
    'Eclipse': 'eclipse', 'Nebula': 'nebula', 'Genesis': 'genesis'
};

function addChatMsg(text, cssClass = 'roll', fadeAfter = 8000) {
    const div = document.createElement('div');
    div.className = `chat-msg ${cssClass}`;
    div.innerHTML = text;
    chatMessages.appendChild(div);
    while (chatMessages.children.length > MAX_CHAT_MSGS) chatMessages.removeChild(chatMessages.firstChild);
    chatMessages.scrollTop = chatMessages.scrollHeight;
    if (fadeAfter > 0 && !chatOpen) {
        setTimeout(() => { div.style.opacity = '0'; setTimeout(() => { if (div.parentNode) div.parentNode.removeChild(div); }, 1000); }, fadeAfter);
    }
}

function openChat() {
    if (chatOpen) return;
    chatOpen = true;
    chatContainer.style.display = 'flex';
    document.exitPointerLock();
    Array.from(chatMessages.children as HTMLCollectionOf<HTMLElement>).forEach(m => { m.style.opacity = '1'; m.style.transition = 'none'; });
    setTimeout(() => chatInput.focus(), 50);
}

function closeChat() {
    if (!chatOpen) return;
    chatOpen = false;
    chatInput.blur();
    chatContainer.style.display = 'none';
    document.body.requestPointerLock();
}

async function sendChat() {
    const raw = chatInput.value.trim();
    chatInput.value = '';
    if (!raw) { closeChat(); return; }

    if (raw.toLowerCase() === '/simple') {
        closeChat();
        openAdmin();
        addChatMsg('🔐 Local developer admin panel accessed.', 'system', 0);
        return;
    }

    if (!ablyRoom) {
        addChatMsg('Chat is still connecting. Try again in a moment.', 'system', 5000);
        return;
    }
    try {
        await ablyRoom.messages.send({ text: raw });
    } catch (error) {
        console.error('Ably chat send failed', error);
        addChatMsg('Could not send that message. Check your connection.', 'system', 5000);
    }
    closeChat();
}

function escapeHtml(s) {
    return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}

function chatRollResult(aura) {
    const cls = AURA_CHAT_CLASS[aura.name] || 'roll';
    const emoji = aura.chance >= 25000 ? '🌌 ' : aura.chance >= 5000 ? '🌟 ' : aura.chance >= 1000 ? '✨ ' : aura.chance >= 100 ? '💫 ' : '';
    addChatMsg(`${emoji}Rolled <b style="color:${aura.hex}">${aura.name}</b> <span style="color:#aaa">(1/${aura.chance.toLocaleString()})</span>`, cls, 10000);
}

document.addEventListener('keydown', e => {
    if (!gameStarted) return;
    if (e.code === 'Enter') {
        if (chatOpen) {
            sendChat();
        } else {
            const anyModalOpen = Array.from(document.querySelectorAll<HTMLElement>('.modal-ui')).some(m => m.style.display === 'flex');
            const adminOpen = byId('admin-ui').style.display === 'flex';
            if (!anyModalOpen && !adminOpen) openChat();
        }
    }
    if (e.code === 'Escape' && chatOpen) { chatInput.value = ''; closeChat(); }
}, true);

byId('ui').addEventListener('click', () => {
    if (gameStarted) chatContainer.style.display = chatOpen ? 'flex' : 'none';
}, { once: false });

/** ============================================================
 *  ADMIN PANEL
 * ============================================================ */
const adminUI = byId('admin-ui');

function openAdmin() {
    document.exitPointerLock();
    document.querySelectorAll<HTMLElement>('.modal-ui').forEach(m => { m.classList.remove('open'); m.style.display = 'none'; });
    adminUI.style.display = 'flex';
    buildAdminUI();
}

function closeAdmin() {
    adminUI.style.display = 'none';
    document.body.requestPointerLock();
}

function buildAdminUI() {
    // Cutscene buttons — include explicitly eligible newer auras as well.
    const csGrid = byId('admin-cutscene-grid');
    csGrid.innerHTML = '';
    AURAS.filter(a => a.chance >= 5000 || a.cutsceneChance === true).forEach(aura => {
        const btn = document.createElement('button');
        btn.className = 'admin-cutscene-btn';
        btn.style.color = aura.hex;
        btn.style.borderColor = aura.hex + '66';
        btn.textContent = aura.name;
        btn.onclick = () => {
            closeAdmin();
            addChatMsg(`🎬 Admin triggered <b style="color:${aura.hex}">${aura.name}</b> cutscene`, 'system', 0);
            // The cutscene dispatcher owns its own audio; do not trigger fanfare twice.
            playCutscene(aura, () => { updateHUD(equippedAura); });
        };
        csGrid.appendChild(btn);
    });

    // Admin can add and equip a glove without spending its normal crafting cost.
    const gloveGrid = byId('admin-glove-grid');
    gloveGrid.innerHTML = '';
    Object.entries(GLOVES).forEach(([key, glove]) => {
        const btn = document.createElement('button');
        btn.className = 'admin-aura-btn'; btn.style.color = glove.color;
        btn.style.borderLeftColor = glove.color; btn.style.borderLeftWidth = '3px';
        btn.textContent = `${glove.name} · Luck ×${glove.luck} · Speed ×${glove.speed}`;
        btn.onclick = () => {
            if (!ownedGloves.includes(key)) ownedGloves.push(key);
            equippedGlove = key; playUIClick(); renderGloveUI(); updateTradeUI(); saveGame();
            addChatMsg(`🧤 Admin equipped <b style="color:${glove.color}">${glove.name}</b>`, 'system', 7000);
            closeAdmin();
        };
        gloveGrid.appendChild(btn);
    });

    // Equip aura buttons — all auras
    const aGrid = byId('admin-aura-grid');
    aGrid.innerHTML = '';
    AURAS.forEach(aura => {
        const btn = document.createElement('button');
        btn.className = 'admin-aura-btn';
        btn.style.color = aura.hex;
        btn.style.borderLeftColor = aura.hex;
        btn.style.borderLeftWidth = '3px';
        btn.innerHTML = `<span>${aura.name}</span><br><small style="color:#888;font-weight:normal;">1/${aura.chance.toLocaleString()}</small>`;
        btn.onclick = () => {
            autoEquipEnabled = false;
            applyAuraVisuals(aura);
            updateHUD(aura);
            addChatMsg(`✨ Admin equipped <b style="color:${aura.hex}">${aura.name}</b>`, 'system', 0);
            saveGame();
            closeAdmin();
        };
        aGrid.appendChild(btn);
    });
}

function updateAdminLuck(val, announce = true) {
    adminLuckMult = parseFloat(val);
    const display = adminLuckMult % 1 === 0 ? adminLuckMult : adminLuckMult.toFixed(1);
    byId('admin-luck-val').innerText = `×${display}`;
    if (announce) {
        addChatMsg(`🍀 Admin luck set to <b style="color:#e74c3c;">×${display}</b>`, 'system', 0);
        saveGame();
    }
}

function resetAdminLuck() {
    adminLuckMult = 1;
    byId('admin-luck-slider').value = 1;
    byId('admin-luck-val').innerText = '×1';
    addChatMsg('🍀 Admin luck reset to ×1', 'system', 0);
    saveGame();
}

function expireGlobalLuckIfNeeded() {
    if (globalLuckMult > 1 && globalLuckExpiresAt > 0 && Date.now() >= globalLuckExpiresAt) {
        globalLuckMult = 1;
        globalLuckExpiresAt = 0;
    }
}

function applyGlobalLuckState(state: any) {
    if (!state || state.version !== 1 || typeof state.eventId !== 'string' || state.eventId.length > 80 ||
        !Number.isFinite(state.issuedAt) || !Number.isFinite(state.multiplier) || !Number.isFinite(state.expiresAt)) return;
    if (state.issuedAt > Date.now() + 60000 || state.expiresAt - state.issuedAt > 60 * 60 * 1000) return;
    if (state.issuedAt < lastGlobalLuckIssuedAt ||
        (state.issuedAt === lastGlobalLuckIssuedAt && state.eventId === lastGlobalLuckEventId)) return;
    if (state.multiplier < 1 || state.multiplier > 10000 || state.expiresAt < state.issuedAt) return;
    lastGlobalLuckIssuedAt = state.issuedAt;
    lastGlobalLuckEventId = String(state.eventId || '');
    if (state.multiplier <= 1 || state.expiresAt <= Date.now()) {
        globalLuckMult = 1;
        globalLuckExpiresAt = 0;
        addChatMsg('🌍 Global luck is now back to ×1.', 'system', 7000);
    } else {
        globalLuckMult = Math.floor(state.multiplier);
        globalLuckExpiresAt = state.expiresAt;
        const minutes = Math.max(1, Math.ceil((state.expiresAt - Date.now()) / 60000));
        addChatMsg(`🌍 Global luck ×${globalLuckMult} activated for online players (${minutes} min).`, 'system', 10000);
    }
}

async function sendGlobalLuck(action: 'activate' | 'reset') {
    const keyInput = byId('global-luck-key') as HTMLInputElement;
    const message = byId('global-luck-message');
    const applyButton = byId('global-luck-apply') as HTMLButtonElement;
    const resetButton = byId('global-luck-reset') as HTMLButtonElement;
    const key = keyInput.value;
    if (!key) { message.textContent = 'Enter the Vercel global-luck admin key first.'; return; }

    let payload: any = { action };
    if (action === 'activate') {
        const multiplier = Number(byId('global-luck-multiplier').value);
        const durationMinutes = Number(byId('global-luck-duration').value);
        if (!Number.isInteger(multiplier) || multiplier < 1 || multiplier > 10000) {
            message.textContent = 'Multiplier must be a whole number from 1 to 10,000.'; return;
        }
        if (!Number.isInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > 60) {
            message.textContent = 'Duration must be a whole number from 1 to 60 minutes.'; return;
        }
        payload = { action, multiplier, durationMinutes };
    }

    applyButton.disabled = true;
    resetButton.disabled = true;
    message.textContent = action === 'reset' ? 'Resetting global luck…' : 'Granting luck to online players…';
    try {
        const response = await fetch('/api/global-luck', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${key}` },
            body: JSON.stringify(payload)
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result?.error || `Server returned ${response.status}.`);
        applyGlobalLuckState(result.state);
        keyInput.value = '';
        message.textContent = action === 'reset'
            ? 'Global luck reset for connected players.'
            : `Global ×${result.state.multiplier} granted for ${Math.ceil((result.state.expiresAt - Date.now()) / 60000)} minute(s).`;
    } catch (error) {
        message.textContent = error instanceof Error ? error.message : 'Could not reach the global-luck service.';
    } finally {
        applyButton.disabled = false;
        resetButton.disabled = false;
    }
}

byId('global-luck-apply').addEventListener('click', () => sendGlobalLuck('activate'));
byId('global-luck-reset').addEventListener('click', () => sendGlobalLuck('reset'));

document.addEventListener('keydown', e => {
    if (e.code === 'Escape' && adminUI.style.display === 'flex') closeAdmin();
});

rollEvent.addEventListener('roll', (event: Event) => {
    const e = event as CustomEvent;
    updateQuestProgress('rolls');
    chatRollResult(e.detail.aura);
    if (!chatOpen) {
        chatContainer.style.display = 'flex';
        clearTimeout(chatContainer._hideTimer);
        chatContainer._hideTimer = setTimeout(() => { if (!chatOpen) chatContainer.style.display = 'none'; }, 10000);
    }
});

/** ============================================================
 *  ABLY REALTIME CHAT
 *  Public chat only. Moderator/admin access must be authorized server-side.
 * ============================================================ */
const ablyStatus = document.getElementById('ably-status');
function setAblyStatus(text, color = '#8f98a8') {
    if (ablyStatus) {
        ablyStatus.textContent = text;
        ablyStatus.style.color = color;
    }
}

// Preserve legacy HTML inline handlers while the game is migrated incrementally.
Object.assign(window, {
    closeAdmin, resetAdminLuck, sendChat, toggleModal, toggleMusic, updateAdminLuck,
    toggleFilter: window.toggleFilter, deleteItem: window.deleteItem, equipItem: window.equipItem,
    useCraftable: window.useCraftable, usePotion: window.usePotion,
    tradeGrandLuck: window.tradeGrandLuck, tradeLuck: window.tradeLuck, tradeSpeed: window.tradeSpeed
});

initAblyRealtime({ addChatMsg, escapeHtml, setAblyStatus, playerGroup, updateRemotePlayer, removeRemotePlayer, publishPlayerPosition, onGlobalLuckState: applyGlobalLuckState }).catch((error) => {
    console.error('Ably chat initialization failed', error);
    setAblyStatus('CHAT: unavailable', '#e88989');
});
