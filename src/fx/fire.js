/*
 * Program:  PG semestrálne zadanie — téma 9: AI a počítačová grafika
 * Modul:    fx/fire.js — efekt ohňa
 * Autor:    Vladyslav Krykun
 * Dátum:    22.11.2026
 * Verzia:   0.3 (V3)
 * Popis:    Oheň z častíc (ParticleSystem) s vlastnými shadermi. Jazyk plameňa: široký spodok,
 *           ostrá kývajúca sa špička, svietiace jadro (bloom), premultiplied miešanie so stropom jasu;
 *           špička mieri proti pohybu zdroja. Tri sústavy: plamene (na zemi stoja, jazyky narastú
 *           a opadnú → zvíjajúci sa trs; v ruke), guľa (chvost presne dozadu) a iskry pri dopade.
 *           Nad horiacou zemou riedky tmavý dym (fx/puffs.js).
 *           Efekt živlu (rozhranie v cast/projectiles.js): oheň v ruke, guľa za letu, dopad.
 */
import * as THREE from 'three';
import { ADDITIVE_OUTPUT_GLSL } from '../world/sceneSetup.js';
import { ParticleSystem } from './particles.js';
import { createPuffMaterial } from './puffs.js';
import { rand, upToNormal, powerScale } from './fxMath.js';

// Najviac častíc naraz (neskôr podľa výkonového presetu): plamene (zem + ruka), guľa, iskry.
const FLAMES_CAPACITY = 2500;
const BALL_CAPACITY = 600;
const SPARKS_CAPACITY = 400;

// Oheň v ruke: počet častíc za sekundu a veľkosť rastú so silou (intent.power 0..1).
const HAND_RATE = { min: 30, max: 160 };   // častíc/s
const HAND_SIZE = { min: 0.05, max: 0.12 }; // jednotky scény (ruka je 1,5 pred kamerou)
const HAND_RADIUS = 0.05;                   // rozptyl miesta vzniku okolo kotvy

// Ohnivá guľa za letu: hustý zhluk krátko žijúcich častíc v mieste gule; staršie zaostávajú → chvost.
// Sila kúzla (0,5 = predvolená = násobok 1): guľa väčšia, chvost dlhší (častice žijú dlhšie),
// farba od oranžovej (slabá) po bielo-modrú (silná) — atribút žiaru častice (aHeat).
const BALL_RATE = 240;    // častíc/s
const BALL_SIZE = 0.36;   // pri sile 0,5
const BALL_RADIUS = 0.12;
const BALL_LIFE = { min: 0.1, max: 0.22 }; // krátko → chvost hneď po hode mieri dozadu
const BALL_SIZE_BY_POWER = { atZero: 0.9, atOne: 1.35 };
const BALL_LIFE_BY_POWER = { atZero: 0.8, atOne: 1.7 };
const IMPACT_BY_POWER = { atZero: 0.7, atOne: 1.4 }; // rýchlosť iskier a veľkosť výšľahu

// Krytie premultiplied miešania: 0 = čisto aditívne (rastie bez stropu), 1 = bežné „cez seba“.
const COVER = '0.7';

// Smer jazyka = „prúd vzduchu“ okolo plameňa: nahor (teplo stúpa) mínus rýchlosť zdroja · koeficient.
// Guľa letí rýchlo (~18 jednotiek/s), ruka pomaly (kotva je 1,5 pred kamerou) → rôzne koeficienty.
const BALL_FLOW = 0.5;
const HAND_FLOW = 1.2;
const HAND_VELOCITY_SMOOTHING = 10; // 1/s, vyhladenie rýchlosti ruky medzi snímkami

// Dopad: iskry (padajú po oblúku), krátky výšľah plameňa od povrchu, bodové svetlo.
// Iskier je tým viac a letia tým rýchlejšie, čím je zem tvrdšia (piesok ich takmer pohltí, skala odrazí).
const SPARK_COUNT = { soft: 6, hard: 40 };
const SPARK_SPEED = { min: 3, max: 8 };     // jednotky/s, na skale; na piesku × SOFT_SPARK_SPEED
const SOFT_SPARK_SPEED = 0.6;
const SPARK_SIZE = 0.35;
const SPARK_LIFE = { min: 0.5, max: 1.1 };
const FLARE_COUNT = 8;                      // jazyky výšľahu (stoja na mieste, mieria od povrchu)
const FLARE_SIZE = { min: 0.9, max: 1.6 };
const FLASH_INTENSITY = 120;                // PointLight (fyzikálne jednotky three.js — kandela)
const FLASH_MS = 400;                       // ako dlho svetlo zhasína

// Plamene na horiacej zemi: počet častíc za sekundu podľa počtu horiacich buniek, so stropom
// (veľký požiar nesmie zhodiť FPS — strop neskôr podľa výkonového presetu).
const GROUND_RATE_PER_CELL = 5;   // častíc/s na horiacu bunku
const GROUND_RATE_MAX = 700;      // častíc/s spolu
const GROUND_SIZE = { min: 0.5, max: 0.9 };
const GROUND_LIFE = { min: 0.6, max: 1.2 }; // jazyk na mieste narastie a opadne
// Dym nad horiacou zemou: riedky, pomaly stúpa.
const SMOKE_CAPACITY = 600;
const SMOKE_RATE_PER_CELL = 0.8;
const SMOKE_RATE_MAX = 90;
const SMOKE_SIZE = { min: 0.6, max: 1.1 };
const GROUND_JITTER = 0.15;       // rozptyl v rámci bunky (bunka ≈ 0,31 jednotky)

// Smer vo svete → jednotkový smer na obrazovke (y nahor): rozdiel priemetov bodu a bodu posunutého
// v smere; x · pomer strán → smer v pixeloch. Smer rovno ku kamere / od nej sa zrúti do bodu → nahor.
const SCREEN_DIRECTION_GLSL = /* glsl */ `
    vec2 screenDirection(vec4 mvPosition, vec3 dir) {
        vec4 a = projectionMatrix * mvPosition;
        vec4 b = projectionMatrix * (mvPosition + viewMatrix * vec4(dir * 0.1, 0.0));
        vec2 screen = b.xy / b.w - a.xy / a.w;
        screen.x *= projectionMatrix[1][1] / projectionMatrix[0][0];
        return length(screen) > 1e-5 ? normalize(screen) : vec2(0.0, 1.0);
    }
`;

const vertexShader = /* glsl */ `
    attribute float aSize;   // veľkosť častice (jednotky scény)
    attribute float aLife;   // 0 = práve vznikla, 1 = mŕtva
    attribute vec3 aDirection; // kam smeruje špička jazyka (svet), pri vzniku
    attribute float aHeat;   // žiar 0..1 (0,5 = bežný oranžový plameň)
    uniform float uPixelScale;
    uniform float uCurl;     // ako veľmi sa starnúci jazyk stáča nahor (0 = vôbec)
    uniform float uPulse;    // 0 = jazyk počas života rastie, 1 = narastie a opadne (plameň na mieste)
    varying float vLife;
    varying float vSeed;     // 0..1, iné pre každú časticu → každý jazyk sa kýve inak
    varying vec2 vDirection; // smer špičky na obrazovke (jednotkový, y nahor)
    varying float vHeat;
    #include <fog_pars_vertex>
    ${SCREEN_DIRECTION_GLSL}

    void main() {
        vLife = aLife;
        vHeat = aHeat;
        vSeed = fract(sin(float(gl_VertexID) * 78.233) * 43758.5453);
        // Starnúci jazyk sa stáča nahor (teplo ho ťahá).
        vec3 dir = normalize(mix(aDirection, vec3(0.0, 1.0, 0.0), uCurl * aLife) + vec3(0.0, 1e-4, 0.0));
        // Jazyk zaberá v štvorci bodu len stred → bod je väčší ako guľatá častica; počas života rastie.
        float grow = mix(mix(1.0, 1.7, aLife), 0.4 + 1.0 * sin(3.1416 * aLife), uPulse);
        float size = aSize * grow;
        // Spodok jazyka (nie stred štvorca) je v mieste častice → stred sa posunie v smere špičky.
        vec4 mvPosition = modelViewMatrix * vec4(position + dir * 0.45 * size, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        vDirection = screenDirection(mvPosition, dir);
        #include <fog_vertex>
        gl_PointSize = aLife >= 1.0 ? 0.0 : size * uPixelScale / -mvPosition.z;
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
    varying float vHeat;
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

        // Žiar: 0,5 = bežný plameň; nižší → tmavšie červený, vyšší → biele jadro a modrý okraj.
        float hot = clamp(vHeat * 2.0 - 1.0, 0.0, 1.0);
        float cool = clamp(1.0 - vHeat * 2.0, 0.0, 1.0);
        vec3 ember = mix(vec3(0.45, 0.04, 0.005), vec3(0.05, 0.08, 0.45), hot);   // špička, dohorievanie
        vec3 edge = mix(vec3(1.0, 0.28, 0.04), ember, smoothstep(0.45, 1.0, h));
        edge = mix(edge, vec3(0.2, 0.35, 0.75), hot * (1.0 - smoothstep(0.3, 0.9, h)));
        edge = mix(edge, vec3(0.75, 0.1, 0.01), cool * 0.6);
        vec3 coreColor = mix(vec3(1.0, 0.6, 0.2), vec3(0.85, 0.88, 0.95), hot);
        vec3 color = mix(edge, coreColor, core);
        color = mix(color, ember, smoothstep(0.4, 1.0, vLife)); // dohorieva
        float glow = (1.0 + 0.8 * core * (1.0 - vLife)) * (1.0 - 0.2 * hot);  // jadro nad 1 → bloom (silný oheň trochu menej, inak sa prepáli do bielej)
        float alpha = 0.35 * shape * smoothstep(0.0, 0.08, vLife) * (1.0 - smoothstep(0.5, 1.0, vLife));

        // Premultiplied miešanie: obraz = farba · alpha + pozadie · (1 − alpha · k). Jazyk čiastočne
        // zakryje, čo je pod ním → veľa jazykov cez seba sa nasýti, namiesto aby rástlo do bielej.
        gl_FragColor = vec4(color * glow * alpha, alpha * ${COVER});
        ${ADDITIVE_OUTPUT_GLSL}
    }
`;

/**
 * Materiál jazykov plameňa (vlastný shader).
 * Vstup: curl — stáčanie starnúceho jazyka nahor (0..1), pulse — 0 = jazyk rastie, 1 = narastie a opadne.
 * Výstup: THREE.ShaderMaterial.
 */
function createFireMaterial(curl, pulse) {
    return new THREE.ShaderMaterial({
        uniforms: {
            ...THREE.UniformsLib.fog,
            uPixelScale: { value: 1 }, uTime: { value: 0 }, uCurl: { value: curl }, uPulse: { value: pulse },
        },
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

// Iskra: bodka natiahnutá v smere pohybu (čím rýchlejšia, tým dlhšia), farba podľa teploty —
// bielo-žltá (jas nad 1 → bloom) chladne do červenej. Aditívne: iskier je málo, nezlejú sa.
const sparkVertexShader = /* glsl */ `
    attribute float aSize;
    attribute float aLife;
    attribute vec3 aVelocity;
    uniform float uPixelScale;
    varying float vLife;
    varying vec2 vDirection;
    varying float vStretch;  // 0 = guľatá bodka, 1 = dlhá čiarka
    #include <fog_pars_vertex>
    ${SCREEN_DIRECTION_GLSL}

    void main() {
        vLife = aLife;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
        vDirection = screenDirection(mvPosition, aVelocity + vec3(0.0, 1e-4, 0.0));
        vStretch = clamp(length(aVelocity) / 6.0, 0.0, 1.0);
        gl_PointSize = aLife >= 1.0 ? 0.0 : aSize * uPixelScale / -mvPosition.z;
    }
`;

const sparkFragmentShader = /* glsl */ `
    varying float vLife;
    varying vec2 vDirection;
    varying float vStretch;
    #include <fog_pars_fragment>

    void main() {
        vec2 q = gl_PointCoord - 0.5;
        q.y = -q.y;
        float along = dot(q, vDirection);
        float across = dot(q, vec2(vDirection.y, -vDirection.x));
        float halfLength = mix(0.06, 0.45, vStretch);
        float d = length(vec2(along / halfLength, across / 0.06)); // elipsa: 1 = okraj
        float shape = 1.0 - smoothstep(0.5, 1.0, d);
        vec3 hot = vec3(1.0, 0.85, 0.5) * 2.5;
        vec3 color = mix(hot, vec3(0.9, 0.15, 0.02), smoothstep(0.0, 0.7, vLife));
        float alpha = shape * (1.0 - smoothstep(0.6, 1.0, vLife));
        gl_FragColor = vec4(color * alpha, alpha);
        ${ADDITIVE_OUTPUT_GLSL}
    }
`;

/**
 * Materiál iskier (vlastný shader, aditívne miešanie).
 * Vstup: žiadny. Výstup: THREE.ShaderMaterial.
 */
function createSparkMaterial() {
    return new THREE.ShaderMaterial({
        uniforms: { ...THREE.UniformsLib.fog, uPixelScale: { value: 1 } },
        vertexShader: sparkVertexShader,
        fragmentShader: sparkFragmentShader,
        transparent: true,
        fog: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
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
        // Plamene na zemi a v ruke: stoja (zem) alebo pomaly stúpajú (ruka), jazyk narastie a opadne.
        this.flames = new ParticleSystem(scene, createFireMaterial(0.7, 1), FLAMES_CAPACITY);
        // Guľa a výšľah pri dopade: jazyky sa nestáčajú → chvost mieri presne dozadu.
        this.ball = new ParticleSystem(scene, createFireMaterial(0, 0), BALL_CAPACITY, { buoyancy: 1.5, drag: 2 });
        this.sparks = new ParticleSystem(scene, createSparkMaterial(), SPARKS_CAPACITY, { buoyancy: -9.8, drag: 0.5 });
        this.smoke = new ParticleSystem(scene, createPuffMaterial(0x3a3633, 0.42, 3.5), SMOKE_CAPACITY,
            { buoyancy: 0.4, drag: 0.4 });
        this.handDebt = 0; // „dlh“ častíc z minulých snímok (rate · dt nie je celé číslo)
        this.lastAnchor = null;                 // kotva ruky v minulej snímke
        this.handVelocity = new THREE.Vector3(); // vyhladená rýchlosť ruky
        this.groundDebt = 0;
        this.smokeDebt = 0;
        this.density = 1; // násobok počtu plameňov a dymu na zemi (preset kvality)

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
        const size = BALL_SIZE * powerScale(ball.power, BALL_SIZE_BY_POWER.atZero, BALL_SIZE_BY_POWER.atOne);
        const life = powerScale(ball.power, BALL_LIFE_BY_POWER.atZero, BALL_LIFE_BY_POWER.atOne);
        const flow = flowDirection(velocity, BALL_FLOW, new THREE.Vector3());
        const p = new THREE.Vector3();
        while (ball.debt >= 1) {
            ball.debt -= 1;
            p.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)).multiplyScalar(BALL_RADIUS).add(position);
            const v = { x: rand(-0.3, 0.3), y: rand(0, 0.5), z: rand(-0.3, 0.3) };
            this.ball.emit(p, v, rand(BALL_LIFE.min, BALL_LIFE.max) * life, size * rand(0.7, 1.2), flow, ball.power);
        }
    }

    /**
     * Dopad: iskry od povrchu (počet a rýchlosť podľa tvrdosti zeme), výšľah plameňa, krátke svetlo.
     * Vstup: ball — objekt z launch, point — THREE.Vector3 miesto dopadu, normal — THREE.Vector3
     *        normála terénu v mieste dopadu, hardness — tvrdosť zeme 0..1. Výstup: žiadny.
     */
    impact(ball, point, normal, hardness) {
        const { power } = ball;
        const { lerp } = THREE.MathUtils;
        const sparkCount = Math.round(lerp(SPARK_COUNT.soft, SPARK_COUNT.hard, hardness));
        const strength = powerScale(power, IMPACT_BY_POWER.atZero, IMPACT_BY_POWER.atOne);
        const sparkSpeed = lerp(SOFT_SPARK_SPEED, 1, hardness) * strength;
        // Náhodný smer v pologuli nad povrchom (os y pologule sa natočí do smeru normály).
        const toSurface = upToNormal(normal);
        const dir = new THREE.Vector3();
        for (let i = 0; i < sparkCount; i++) {
            dir.set(rand(-1, 1), rand(0.3, 1), rand(-1, 1)).normalize().applyQuaternion(toSurface)
                .multiplyScalar(rand(SPARK_SPEED.min, SPARK_SPEED.max) * sparkSpeed);
            this.sparks.emit(point, dir, rand(SPARK_LIFE.min, SPARK_LIFE.max), SPARK_SIZE * rand(0.6, 1.3));
        }
        // Výšľah: jazyky stoja v mieste dopadu a mieria od povrchu (mierne rozptýlené).
        const still = { x: 0, y: 0, z: 0 };
        for (let i = 0; i < FLARE_COUNT; i++) {
            dir.set(rand(-0.4, 0.4), 1, rand(-0.4, 0.4)).normalize().applyQuaternion(toSurface);
            const size = rand(FLARE_SIZE.min, FLARE_SIZE.max) * strength;
            this.ball.emit(point, still, rand(0.15, 0.3), size, dir, power);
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
            this.flames.emit(p, v, rand(0.35, 0.7), size * rand(0.7, 1.3), flow, power);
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
        this.groundDebt += Math.min(GROUND_RATE_MAX, count * GROUND_RATE_PER_CELL) * this.density * dt;
        this.smokeDebt += Math.min(SMOKE_RATE_MAX, count * SMOKE_RATE_PER_CELL) * this.density * dt;
        const p = new THREE.Vector3();
        while (this.groundDebt >= 1) {
            this.groundDebt -= 1;
            state.pointInCell(state.burning[Math.floor(Math.random() * count)], GROUND_JITTER, p);
            p.y += 0.02;
            const v = { x: 0, y: rand(0, 0.15), z: 0 }; // jazyk stojí, len trochu „olizuje“ nahor
            this.flames.emit(p, v, rand(GROUND_LIFE.min, GROUND_LIFE.max), rand(GROUND_SIZE.min, GROUND_SIZE.max));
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
        for (const system of [this.flames, this.ball]) {
            system.points.material.uniforms.uTime.value += dt;
            system.update(dt, camera, viewportHeight);
        }
        this.sparks.update(dt, camera, viewportHeight);
        this.smoke.update(dt, camera, viewportHeight);
        // Záblesk zhasína kvadraticky (rýchly začiatok, mäkký koniec).
        this.flashLeft = Math.max(0, this.flashLeft - dt);
        const k = this.flashLeft / (FLASH_MS / 1000);
        this.flash.intensity = FLASH_INTENSITY * k * k;
    }
}
