/*
 * Program:  PG semestrálne zadanie — téma 9: AI a počítačová grafika
 * Modul:    fx/fire.js — efekt ohňa
 * Autor:    Vladyslav Krykun
 * Dátum:    22.11.2026
 * Verzia:   0.2 (V1)
 * Popis:    Oheň z častíc (ParticleSystem) s vlastným shaderom: každá častica je jazyk plameňa
 *           (široký spodok, ostrá kývajúca sa špička), svietiace jadro (bloom), aditívne miešanie;
 *           nad horiacou zemou riedky tmavý dym (fx/puffs.js).
 *           Efekt živlu (rozhranie v cast/projectiles.js): oheň v ruke počas zberu a mierenia,
 *           ohnivá guľa za letu, záblesk pri dopade; navyše plamene na horiacej zemi.
 */
import * as THREE from 'three';
import { ADDITIVE_OUTPUT_GLSL } from '../world/sceneSetup.js';
import { ParticleSystem } from './particles.js';
import { createPuffMaterial } from './puffs.js';
import { rand, upToNormal } from './fxMath.js';

const CAPACITY = 3000;  // najviac častíc ohňa naraz (neskôr podľa výkonového presetu)

// Oheň v ruke: počet častíc za sekundu a veľkosť rastú so silou (intent.power 0..1).
const HAND_RATE = { min: 30, max: 160 };   // častíc/s
const HAND_SIZE = { min: 0.05, max: 0.12 }; // jednotky scény (ruka je 1,5 pred kamerou)
const HAND_RADIUS = 0.05;                   // rozptyl miesta vzniku okolo kotvy

// Ohnivá guľa za letu: hustý zhluk krátko žijúcich častíc v mieste gule; staršie zaostávajú → chvost.
const BALL_RATE = 240;    // častíc/s
const BALL_SIZE = 0.45;   // pri sile 1
const BALL_RADIUS = 0.12;

// Záblesk pri dopade: výbuch častíc + krátke bodové svetlo.
const BURST_COUNT = 90;
const BURST_SPEED = { min: 2, max: 6 };     // jednotky/s
const BURST_SIZE = 0.6;
const FLASH_INTENSITY = 120;                // PointLight (fyzikálne jednotky three.js — kandela)
const FLASH_MS = 400;                       // ako dlho svetlo zhasína

// Plamene na horiacej zemi: počet častíc za sekundu podľa počtu horiacich buniek, so stropom
// (veľký požiar nesmie zhodiť FPS — strop neskôr podľa výkonového presetu).
const GROUND_RATE_PER_CELL = 5;   // častíc/s na horiacu bunku
const GROUND_RATE_MAX = 700;      // častíc/s spolu
const GROUND_SIZE = { min: 0.4, max: 0.8 };
// Dym nad horiacou zemou: riedky, pomaly stúpa.
const SMOKE_CAPACITY = 600;
const SMOKE_RATE_PER_CELL = 0.8;
const SMOKE_RATE_MAX = 90;
const SMOKE_SIZE = { min: 0.6, max: 1.1 };
const GROUND_JITTER = 0.15;       // rozptyl v rámci bunky (bunka ≈ 0,31 jednotky)

const vertexShader = /* glsl */ `
    attribute float aSize;   // veľkosť častice (jednotky scény)
    attribute float aLife;   // 0 = práve vznikla, 1 = mŕtva
    uniform float uPixelScale;
    varying float vLife;
    varying float vSeed;     // 0..1, iné pre každú časticu → každý jazyk sa kýve inak
    #include <fog_pars_vertex>

    void main() {
        vLife = aLife;
        vSeed = fract(sin(float(gl_VertexID) * 78.233) * 43758.5453);
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
        // Jazyk zaberá v štvorci bodu len stred → bod je väčší ako guľatá častica; počas života rastie.
        float grow = mix(1.0, 1.7, aLife);
        gl_PointSize = aLife >= 1.0 ? 0.0 : aSize * grow * uPixelScale / -mvPosition.z;
    }
`;

// Jazyk plameňa v štvorci bodu: h = výška 0 (spodok) .. 1 (špička), šírka w(h) = sin(π·h^0,55)
// → okrúhly spodok, najširší v dolnej štvrtine, ostrá špička. Stred sa kýve (sínus v čase, čím
// vyššie, tým viac). Farby sú lineárne (aditívny efekt sa nekonvertuje): biele jadro jasnejšie
// ako 1 → zachytí ho bloom; okraj oranžový, špička a staré častice červené.
const fragmentShader = /* glsl */ `
    uniform float uTime;
    varying float vLife;
    varying float vSeed;
    #include <fog_pars_fragment>

    void main() {
        float h = 1.0 - gl_PointCoord.y;
        float x = gl_PointCoord.x - 0.5;
        x -= sin(h * 4.0 + uTime * 9.0 + vSeed * 6.2832) * 0.07 * h; // kývanie
        float width = 0.26 * sin(3.1416 * pow(clamp(h, 0.0, 1.0), 0.55));
        float d = abs(x) / max(width, 0.001);                          // 0 stred, 1 okraj
        float shape = (1.0 - smoothstep(0.6, 1.0, d)) * step(0.0, h);
        float core = (1.0 - smoothstep(0.0, 0.7, d)) * (1.0 - smoothstep(0.1, 0.6, h));

        vec3 edge = mix(vec3(1.0, 0.28, 0.04), vec3(0.45, 0.04, 0.005), smoothstep(0.45, 1.0, h));
        vec3 color = mix(edge, vec3(1.0, 0.6, 0.2), core);
        color = mix(color, vec3(0.45, 0.04, 0.005), smoothstep(0.4, 1.0, vLife)); // dohorieva
        float glow = 1.0 + 0.8 * core * (1.0 - vLife);                  // jadro nad 1 → bloom
        float alpha = 0.28 * shape * smoothstep(0.0, 0.08, vLife) * (1.0 - smoothstep(0.5, 1.0, vLife));

        // Aditívne miešanie: výsledok sa pripočíta k obrazu → viac jazykov = jasnejšie.
        gl_FragColor = vec4(color * glow * alpha, alpha);
        ${ADDITIVE_OUTPUT_GLSL}
    }
`;

/**
 * Materiál ohňa (vlastný shader).
 * Vstup: žiadny. Výstup: THREE.ShaderMaterial.
 */
function createFireMaterial() {
    return new THREE.ShaderMaterial({
        uniforms: { ...THREE.UniformsLib.fog, uPixelScale: { value: 1 }, uTime: { value: 0 } },
        vertexShader,
        fragmentShader,
        transparent: true,
        fog: true,
        depthWrite: false,               // častice sa navzájom nezakrývajú štvorcami
        blending: THREE.AdditiveBlending,
    });
}

export class FireFx {
    /**
     * @param {THREE.Scene} scene        scéna, do ktorej sa oheň pridá
     * @param {GroundState} groundState  stav zeme (horiace bunky → plamene na zemi)
     */
    constructor(scene, groundState) {
        this.element = 'fire';
        this.groundState = groundState;
        this.particles = new ParticleSystem(scene, createFireMaterial(), CAPACITY, { buoyancy: 1.5, drag: 2 });
        this.smoke = new ParticleSystem(scene, createPuffMaterial(0x3a3633, 0.42, 3.5), SMOKE_CAPACITY,
            { buoyancy: 0.4, drag: 0.4 });
        this.handDebt = 0; // „dlh“ častíc z minulých snímok (rate · dt nie je celé číslo)
        this.groundDebt = 0;
        this.smokeDebt = 0;

        // Jedno svetlo záblesku na celý efekt (nové svetlo = nový shader, drahé) — pri dopade sa presunie.
        this.flash = new THREE.PointLight(0xff7a2a, 0, 14, 2);
        this.flashLeft = 0; // zostávajúci čas záblesku (s)
        scene.add(this.flash);
    }

    /**
     * Začiatok letu ohnivej gule: guľa nemá vlastný objekt, len silu a „dlh“ častíc.
     * Vstup: power — sila 0..1. Výstup: { power, debt } (odovzdať do fly / impact).
     */
    launch(power) {
        return { power, debt: 0 };
    }

    /**
     * Ohnivá guľa za letu: zhluk častíc v mieste gule (chvost vznikne pohybom).
     * Vstup: ball — objekt z launch, position — THREE.Vector3 poloha gule, velocity — rýchlosť
     *        (oheň ju nepotrebuje), dt — krok času (s). Výstup: žiadny.
     */
    fly(ball, position, velocity, dt) {
        ball.debt += BALL_RATE * dt;
        const size = BALL_SIZE * (0.6 + 0.4 * ball.power);
        const p = new THREE.Vector3();
        while (ball.debt >= 1) {
            ball.debt -= 1;
            p.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)).multiplyScalar(BALL_RADIUS).add(position);
            const v = { x: rand(-0.3, 0.3), y: rand(0, 0.5), z: rand(-0.3, 0.3) };
            this.particles.emit(p, v, rand(0.15, 0.35), size * rand(0.7, 1.2));
        }
    }

    /**
     * Záblesk pri dopade: častice na všetky strany od povrchu a krátke svetlo.
     * Vstup: ball — objekt z launch, point — THREE.Vector3 miesto dopadu, normal — THREE.Vector3
     *        normála terénu v mieste dopadu. Výstup: žiadny.
     */
    impact(ball, point, normal) {
        const { power } = ball;
        // Náhodný smer v pologuli nad povrchom (os y pologule sa natočí do smeru normály).
        const toSurface = upToNormal(normal);
        const dir = new THREE.Vector3();
        for (let i = 0; i < BURST_COUNT; i++) {
            dir.set(rand(-1, 1), rand(0.2, 1), rand(-1, 1)).normalize().applyQuaternion(toSurface)
                .multiplyScalar(rand(BURST_SPEED.min, BURST_SPEED.max) * (0.5 + 0.5 * power));
            this.particles.emit(point, dir, rand(0.4, 0.9), BURST_SIZE * rand(0.6, 1.3));
        }
        this.flash.position.copy(point).add(normal); // svetlo kúsok nad povrchom → osvetlí okolie, nie len bod
        this.flashLeft = FLASH_MS / 1000;
    }

    /**
     * Oheň v ruke (zber a mierenie): vypúšťa častice okolo kotvy ruky, viac a väčšie podľa sily.
     * Vstup: anchor — THREE.Vector3 kotva ruky (svet), power — 0..1, dt — krok času (s).
     * Výstup: žiadny.
     */
    showInHand(anchor, power, dt) {
        const { lerp } = THREE.MathUtils;
        this.handDebt += lerp(HAND_RATE.min, HAND_RATE.max, power) * dt;
        const size = lerp(HAND_SIZE.min, HAND_SIZE.max, power);
        const p = new THREE.Vector3();
        while (this.handDebt >= 1) {
            this.handDebt -= 1;
            p.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)).multiplyScalar(HAND_RADIUS).add(anchor);
            const v = { x: rand(-0.08, 0.08), y: rand(0.2, 0.45), z: rand(-0.08, 0.08) }; // plameň stúpa
            this.particles.emit(p, v, rand(0.35, 0.7), size * rand(0.7, 1.3));
        }
    }

    /** Oheň v ruke skončil (necastuje sa oheň): častice dohoria samé. Vstup/výstup: žiadny. */
    hideInHand() {
        this.handDebt = 0;
    }

    /**
     * Plamene na horiacej zemi: častice z náhodných horiacich buniek stavu zeme.
     * Vstup: dt — krok času (s). Výstup: žiadny.
     */
    emitGroundFlames(dt) {
        const state = this.groundState;
        const count = state.burningCount;
        if (count === 0) {
            this.groundDebt = 0;
            this.smokeDebt = 0;
            return;
        }
        this.groundDebt += Math.min(GROUND_RATE_MAX, count * GROUND_RATE_PER_CELL) * dt;
        this.smokeDebt += Math.min(SMOKE_RATE_MAX, count * SMOKE_RATE_PER_CELL) * dt;
        const p = new THREE.Vector3();
        while (this.groundDebt >= 1) {
            this.groundDebt -= 1;
            state.pointInCell(state.burning[Math.floor(Math.random() * count)], GROUND_JITTER, p);
            p.y += 0.05;
            const v = { x: rand(-0.15, 0.15), y: rand(0.6, 1.4), z: rand(-0.15, 0.15) };
            this.particles.emit(p, v, rand(0.5, 1.0), rand(GROUND_SIZE.min, GROUND_SIZE.max));
        }
        while (this.smokeDebt >= 1) {
            this.smokeDebt -= 1;
            state.pointInCell(state.burning[Math.floor(Math.random() * count)], GROUND_JITTER, p);
            p.y += 0.8; // nad plameňmi
            const v = { x: rand(-0.2, 0.2), y: rand(0.5, 1.0), z: rand(-0.2, 0.2) };
            this.smoke.emit(p, v, rand(3.0, 4.5), rand(SMOKE_SIZE.min, SMOKE_SIZE.max));
        }
    }

    /**
     * Krok efektu: plamene na horiacej zemi, pohyb častíc, zhasínanie záblesku.
     * Vstup: dt — krok času (s), camera — kamera scény, viewportHeight — výška plátna (px). Výstup: žiadny.
     */
    update(dt, camera, viewportHeight) {
        this.emitGroundFlames(dt);
        this.particles.points.material.uniforms.uTime.value += dt;
        this.particles.update(dt, camera, viewportHeight);
        this.smoke.update(dt, camera, viewportHeight);
        // Záblesk zhasína kvadraticky (rýchly začiatok, mäkký koniec).
        this.flashLeft = Math.max(0, this.flashLeft - dt);
        const k = this.flashLeft / (FLASH_MS / 1000);
        this.flash.intensity = FLASH_INTENSITY * k * k;
    }
}
