/*
 * Program:  PG semestrálne zadanie — téma 9: AI a počítačová grafika
 * Modul:    fx/fire.js — efekt ohňa
 * Autor:    Vladyslav Krykun
 * Dátum:    22.11.2026
 * Verzia:   0.2 (V1)
 * Popis:    Oheň z častíc (ParticleSystem) s vlastným shaderom: každá častica je jazyk plameňa
 *           (široký spodok, ostrá kývajúca sa špička), svietiace jadro (bloom), premultiplied miešanie so stropom jasu; jazyky smerujú proti pohybu zdroja;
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

// Krytie premultiplied miešania: 0 = čisto aditívne (rastie bez stropu), 1 = bežné „cez seba“.
const COVER = '0.7';

// Smer jazyka = „prúd vzduchu“ okolo plameňa: nahor (teplo stúpa) mínus rýchlosť zdroja · koeficient.
// Guľa letí rýchlo (~18 jednotiek/s), ruka pomaly (kotva je 1,5 pred kamerou) → rôzne koeficienty.
const BALL_FLOW = 0.15;
const HAND_FLOW = 1.2;
const HAND_VELOCITY_SMOOTHING = 10; // 1/s, vyhladenie rýchlosti ruky medzi snímkami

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
    attribute vec3 aDirection; // kam smeruje špička jazyka (svet), pri vzniku
    uniform float uPixelScale;
    varying float vLife;
    varying float vSeed;     // 0..1, iné pre každú časticu → každý jazyk sa kýve inak
    varying vec2 vDirection; // smer špičky na obrazovke (jednotkový, y nahor)
    #include <fog_pars_vertex>

    void main() {
        vLife = aLife;
        vSeed = fract(sin(float(gl_VertexID) * 78.233) * 43758.5453);
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        // Starnúci jazyk sa stáča nahor (teplo ho ťahá). Smer na obrazovke = rozdiel priemetov bodu
        // a bodu posunutého v smere; x · pomer strán → smer v pixeloch.
        vec3 dir = normalize(mix(aDirection, vec3(0.0, 1.0, 0.0), 0.7 * aLife) + vec3(0.0, 1e-4, 0.0));
        vec4 tip = projectionMatrix * (mvPosition + modelViewMatrix * vec4(dir * 0.1, 0.0));
        vec2 screen = tip.xy / tip.w - gl_Position.xy / gl_Position.w;
        screen.x *= projectionMatrix[1][1] / projectionMatrix[0][0];
        // Smer rovno ku kamere / od nej sa na obrazovke zrúti do bodu → vtedy nahor.
        vDirection = length(screen) > 1e-5 ? normalize(screen) : vec2(0.0, 1.0);
        #include <fog_vertex>
        // Jazyk zaberá v štvorci bodu len stred → bod je väčší ako guľatá častica; počas života rastie.
        float grow = mix(1.0, 1.7, aLife);
        gl_PointSize = aLife >= 1.0 ? 0.0 : aSize * grow * uPixelScale / -mvPosition.z;
    }
`;

// Jazyk plameňa v štvorci bodu: h = výška 0 (spodok) .. 1 (špička), šírka w(h) = sin(π·h^0,55)
// → okrúhly spodok, najširší v dolnej štvrtine, ostrá špička. Stred sa kýve (sínus v čase, čím
// vyššie, tým viac). Farby sú lineárne (nekonvertujú sa): biele jadro jasnejšie
// ako 1 → zachytí ho bloom; okraj oranžový, špička a staré častice červené.
const fragmentShader = /* glsl */ `
    uniform float uTime;
    varying float vLife;
    varying float vSeed;
    varying vec2 vDirection;
    #include <fog_pars_fragment>

    void main() {
        // Súradnice v štvorci bodu otočené tak, aby os h mierila v smere vDirection.
        vec2 q = vec2(gl_PointCoord.x - 0.5, 0.5 - gl_PointCoord.y);
        float h = dot(q, vDirection) + 0.5;
        float x = dot(q, vec2(vDirection.y, -vDirection.x));
        x -= sin(h * 4.0 + uTime * 9.0 + vSeed * 6.2832) * 0.07 * h; // kývanie
        float width = 0.26 * sin(3.1416 * pow(clamp(h, 0.0, 1.0), 0.55));
        float d = abs(x) / max(width, 0.001);                          // 0 stred, 1 okraj
        float shape = (1.0 - smoothstep(0.6, 1.0, d)) * step(0.0, h);
        float core = (1.0 - smoothstep(0.0, 0.7, d)) * (1.0 - smoothstep(0.1, 0.6, h));

        vec3 edge = mix(vec3(1.0, 0.28, 0.04), vec3(0.45, 0.04, 0.005), smoothstep(0.45, 1.0, h));
        vec3 color = mix(edge, vec3(1.0, 0.6, 0.2), core);
        color = mix(color, vec3(0.45, 0.04, 0.005), smoothstep(0.4, 1.0, vLife)); // dohorieva
        float glow = 1.0 + 0.8 * core * (1.0 - vLife);                  // jadro nad 1 → bloom
        float alpha = 0.65 * shape * smoothstep(0.0, 0.08, vLife) * (1.0 - smoothstep(0.5, 1.0, vLife));

        // Premultiplied miešanie: obraz = farba · alpha + pozadie · (1 − alpha · k). Jazyk čiastočne
        // zakryje, čo je pod ním → veľa jazykov cez seba sa nasýti, namiesto aby rástlo do bielej.
        gl_FragColor = vec4(color * glow * alpha, alpha * ${COVER});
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
        blending: THREE.CustomBlending,  // premultiplied: zdroj · 1 + cieľ · (1 − alpha zdroja)
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
    });
}

/**
 * Smer jazyka plameňa: nahor mínus rýchlosť zdroja · koeficient (plameň „zaostáva“ za pohybom).
 * Vstup: velocity — THREE.Vector3 rýchlosť zdroja, flow — koeficient, out — THREE.Vector3 na výsledok.
 * Výstup: out (jednotkový vektor).
 */
function flowDirection(velocity, flow, out) {
    return out.set(0, 1, 0).addScaledVector(velocity, -flow).normalize();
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
        this.lastAnchor = null;                 // kotva ruky v minulej snímke
        this.handVelocity = new THREE.Vector3(); // vyhladená rýchlosť ruky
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
     *        gule (jazyky smerujú proti nej), dt — krok času (s). Výstup: žiadny.
     */
    fly(ball, position, velocity, dt) {
        ball.debt += BALL_RATE * dt;
        const size = BALL_SIZE * (0.6 + 0.4 * ball.power);
        const flow = flowDirection(velocity, BALL_FLOW, new THREE.Vector3());
        const p = new THREE.Vector3();
        while (ball.debt >= 1) {
            ball.debt -= 1;
            p.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)).multiplyScalar(BALL_RADIUS).add(position);
            const v = { x: rand(-0.3, 0.3), y: rand(0, 0.5), z: rand(-0.3, 0.3) };
            this.particles.emit(p, v, rand(0.15, 0.35), size * rand(0.7, 1.2), flow);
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
            this.particles.emit(point, dir, rand(0.4, 0.9), BURST_SIZE * rand(0.6, 1.3), dir); // jazyk von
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
        this.trackHand(anchor, dt);
        const flow = flowDirection(this.handVelocity, HAND_FLOW, new THREE.Vector3());
        const p = new THREE.Vector3();
        while (this.handDebt >= 1) {
            this.handDebt -= 1;
            p.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)).multiplyScalar(HAND_RADIUS).add(anchor);
            const v = { x: rand(-0.08, 0.08), y: rand(0.2, 0.45), z: rand(-0.08, 0.08) }; // plameň stúpa
            this.particles.emit(p, v, rand(0.35, 0.7), size * rand(0.7, 1.3), flow);
        }
    }

    /**
     * Rýchlosť ruky z posunu kotvy medzi snímkami (vyhladená).
     * Vstup: anchor — THREE.Vector3 kotva ruky, dt — krok času (s). Výstup: žiadny (this.handVelocity).
     */
    trackHand(anchor, dt) {
        if (this.lastAnchor && dt > 0) {
            const now = anchor.clone().sub(this.lastAnchor).divideScalar(dt);
            this.handVelocity.lerp(now, Math.min(1, HAND_VELOCITY_SMOOTHING * dt));
        }
        this.lastAnchor = (this.lastAnchor ?? new THREE.Vector3()).copy(anchor);
    }

    /** Oheň v ruke skončil (necastuje sa oheň): častice dohoria samé. Vstup/výstup: žiadny. */
    hideInHand() {
        this.handDebt = 0;
        this.lastAnchor = null;
        this.handVelocity.set(0, 0, 0);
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
