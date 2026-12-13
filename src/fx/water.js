/*
 * Program:  PG semestrálne zadanie — téma 9: AI a počítačová grafika
 * Modul:    fx/water.js — efekt vody
 * Autor:    Vladyslav Krykun
 * Dátum:    10.12.2026
 * Verzia:   0.2 (V1)
 * Popis:    Voda je súdržná (na rozdiel od ohňa z častíc): guľa vody = sféra s vlastným shaderom
 *           (povrch sa chveje, farba ako voda na zemi — waterShade). Za letu je guľa slza (dĺžka
 *           chvosta podľa rýchlosti, objem vody ostáva) a z jej zadku sa odtrhávajú kúsky tej istej
 *           vody (sprej): letia za guľou (poloha je viazaná na guľu, nie samostatná fyzika),
 *           zaostávajú, dobiehajú ju, z nitky sa stiahnu do kvapky, zmenšujú sa a zmiznú.
 *           Špliech pri dopade = častice (ParticleSystem) s gravitáciou a stopou.
 *           Efekt živlu (rozhranie v cast/projectiles.js): voda v ruke, guľa za letu, špliech;
 *           navyše špliech z kaluže pri dopade akéhokoľvek kúzla (puddleSplash).
 */
import * as THREE from 'three';
import { EFFECT_OUTPUT_GLSL } from '../world/sceneSetup.js';
import { ParticleSystem } from './particles.js';
import { waterShadeGLSL } from './waterShading.js';
import { rand, upToNormal, powerScale } from './fxMath.js';

const CAPACITY = 2000;   // najviac kvapiek naraz
const GRAVITY = -9.8;    // kvapky padajú (jednotky/s²)

// Guľa vody: rovnaká v ruke aj za letu (vyletí tá istá guľa, ďalej ju zmenšuje len perspektíva).
// Polomer podľa sily (powerScale, sila 0,5 = BALL_RADIUS): slabá = malá guľa, silná = veľká
// (viac vody). V ruke počas zberu rastie so zobrazenou silou 0 → 0,5, pri mierení podľa sily.
const BALL_RADIUS = 0.3;        // jednotky scény (kotva ruky je 1,5 pred kamerou)
const SIZE_BY_POWER = { atZero: 0.4, atOne: 1.5 };
const BALL_THICKNESS = 0.6;      // „hrúbka“ vody v strede gule pre farbu (prehnaná, guľa je malá)
const WOBBLE = 0.12;             // ako veľmi sa povrch gule chveje (podiel polomeru)
// Slza za letu: dĺžka chvosta (uTail) = TAIL_PER_SPEED · rýchlosť, najviac TAIL_MAX. Objem vody sa
// zachová — čím dlhší chvost, tým menšia hlava (teardropVolumeRatio). TAIL_NARROW = zúženie špičky (0..1).
const TAIL_PER_SPEED = 0.35;     // pri štartovej rýchlosti vody 15 → chvost ~4
const TAIL_MAX = 10;
const TAIL_NARROW = 0.2;
const SPLASH_BY_POWER = { atZero: 0.6, atOne: 1.3 }; // počet a rýchlosť kvapiek špliechu
// Sprej: kúsky vody odtrhnuté zo zadku gule. Kúsok si drží posun voči guli (nie vlastnú fyziku):
// posun rastie dozadu rýchlosťou SPRAY_LAG (zaostáva) a mierne do strán (SPRAY_SIDE), a zároveň
// sa sťahuje ku guli rýchlosťou SPRAY_PULL (dobieha ju) → kúsky visia v zástupe za guľou,
// rovnováha je ~LAG/PULL za ňou. Veľkosť náhodná, prevažne malé (mocnina); kúsok sa zmenšuje do zániku.
// Pri odtrhnutí je natiahnutý v smere letu (nitka) a za SPRAY_SNAP s sa stiahne do kvapky.
const SPRAY_MAX = 800;           // najviac kúskov naraz (všetky gule spolu)
const SPRAY_RATE = 260;          // kúskov/s z jednej gule
const SPRAY_LAG = { min: 2, max: 7 };      // jednotky/s dozadu
const SPRAY_SIDE = { min: 0.1, max: 0.8 };  // jednotky/s do strán (kolmo na let)
const SPRAY_PULL = 0.5;          // 1/s
const SPRAY_SIZE = { min: 0.06, max: 0.4 };  // podiel polomeru gule
const SPRAY_LIFE = { min: 0.4, max: 0.8 };  // s
const SPRAY_STRETCH = { min: 1.5, max: 4 };
const SPRAY_SNAP = 0.3;         // s
const SPRAY_FADE = 0.15;         // s — po dopade gule kúsky doznejú najneskôr za tento čas
// Špliech pri dopade: kvapky do kužeľa nahor, potom padajú.
const SPLASH_COUNT = 80;
const SPLASH_SPEED = { min: 2, max: 5.5 }; // jednotky/s
const SPLASH_SIZE = 0.12;
// Dopad do kaluže: pri hĺbke PUDDLE_FULL a viac pribudne PUDDLE_DROPS-násobok kvapiek a sú
// o PUDDLE_SPEED rýchlejšie (vyššie); plytšia kaluž úmerne menej.
const PUDDLE_FULL = 0.15;
const PUDDLE_DROPS = 1.5;
const PUDDLE_SPEED = 0.6;
// Stopa kvapky = kde bola kvapka pred STREAK_TIME s (dlhšia pri rýchlejšej kvapke), najviac
// STREAK_MAX-násobok veľkosti kvapky.
const STREAK_TIME = 0.04;
const STREAK_MAX = 6;

// Guľa vody: vrcholy sa posúvajú po normále súčinom sínusov v čase → povrch sa „vlní“.
// Slza: guľa je za letu natočená (lookAt) tak, že +z mieri v smere letu; vrcholy zadnej polovice
// (z < 0) sa posunú ďalej dozadu — tým viac, čím sú ďalej vzadu (kvadraticky) — a zúžia sa.
const ballVertexShader = /* glsl */ `
    uniform float uTime;
    uniform float uWobble;
    uniform float uTail;    // 0 = guľa (v ruke), > 0 = slza (za letu)
    varying vec3 vNormal;   // normála vo svete
    varying vec3 vWorld;    // poloha vo svete (smer ku kamere)
    #include <fog_pars_vertex>

    void main() {
        vec3 p = position;  // jednotková sféra (veľkosť dáva mesh.scale)
        float w = sin(p.x * 6.0 + uTime * 6.0) * sin(p.y * 4.0 + uTime * 5.0) * sin(p.z * 5.0 + uTime * 7.0);
        p += normal * w * uWobble;
        float back = max(-position.z, 0.0);          // 0 vpredu a na boku, 1 úplne vzadu
        p.z -= back * back * uTail;         // zadok sa ťahá dozadu
        p.xy *= 1.0 - ${TAIL_NARROW.toFixed(2)} * back * min(uTail, 1.0);   // a zužuje sa do špičky
        vec3 n = normal;
        // Kúsky spreja (InstancedMesh): vlastný ShaderMaterial maticu inštancie sám nepoužije
        // (robia to len vstavané materiály) → poloha, natočenie a veľkosť kúsku sa aplikuje tu.
        #ifdef USE_INSTANCING
            p = (instanceMatrix * vec4(p, 1.0)).xyz;
            n = mat3(instanceMatrix) * n;
        #endif
        vec4 world = modelMatrix * vec4(p, 1.0);
        vWorld = world.xyz;
        vNormal = normalize(mat3(modelMatrix) * n);
        vec4 mvPosition = viewMatrix * world;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
    }
`;

// Farba gule = tá istá voda ako na zemi (waterShade): hrúbka vody, ktorou sa pozeráme, je v strede
// gule najväčšia (priemer) a k okraju klesá na 0; zboku odráža oblohu (Fresnel), odlesk slnka.
const ballFragmentShader = /* glsl */ `
    uniform vec3 uSunDir;
    uniform vec3 uSky;
    uniform float uThickness;   // hrúbka vody v strede gule (jednotky scény)
    varying vec3 vNormal;
    varying vec3 vWorld;
    #include <fog_pars_fragment>

    ${waterShadeGLSL}

    void main() {
        vec3 n = normalize(vNormal);
        vec3 v = normalize(cameraPosition - vWorld);
        vec4 c = waterShade(uThickness * max(dot(n, v), 0.0), n, v, uSunDir, uSky);
        gl_FragColor = vec4(c.rgb, max(c.a, 0.25)); // malá guľa: aspoň trochu viditeľná aj v strede
        ${EFFECT_OUTPUT_GLSL}
    }
`;

// Kvapka so stopou. Bod (štvorec na obrazovke) sa zväčší tak, aby sa doň zmestila kvapka aj stopa;
// smer stopy na obrazovke = rozdiel premietnutej polohy teraz a pred STREAK_TIME s (poloha − rýchlosť·čas).
const dropVertexShader = /* glsl */ `
    attribute float aSize;
    attribute float aLife;
    attribute vec3 aVelocity;
    uniform float uPixelScale;
    uniform vec2 uViewport;     // veľkosť plátna v px
    uniform float uStreakTime;
    uniform float uStreakMax;
    varying float vLife;
    varying vec2 vDir;          // smer pohybu na obrazovke (y nahor), jednotkový
    varying float vHead;        // polomer kvapky ako podiel veľkosti bodu
    varying float vLen;         // dĺžka stopy ako podiel veľkosti bodu
    #include <fog_pars_vertex>

    void main() {
        vLife = aLife;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        vec4 clip = projectionMatrix * mvPosition;
        gl_Position = clip;
        #include <fog_vertex>
        vec4 tailClip = projectionMatrix * modelViewMatrix * vec4(position - aVelocity * uStreakTime, 1.0);
        // NDC (−1..1) → px: rozdiel hlavy a chvosta na obrazovke.
        vec2 delta = (clip.xy / clip.w - tailClip.xy / tailClip.w) * 0.5 * uViewport;
        float head = aSize * mix(1.0, 0.6, aLife) * uPixelScale / -mvPosition.z; // priemer kvapky v px
        float len = min(length(delta), head * uStreakMax);
        float total = head + len;
        vDir = len > 0.001 ? normalize(delta) : vec2(0.0, 1.0);
        vHead = 0.5 * head / total;
        vLen = len / total;
        gl_PointSize = aLife >= 1.0 ? 0.0 : total;
    }
`;

// Tvar kvapky = kapsula zužujúca sa dozadu: úsečka od chvosta po hlavu, polomer od 25 % po plný;
// hlava je v smere pohybu, chvost je priehľadnejší.
const dropFragmentShader = /* glsl */ `
    varying float vLife;
    varying vec2 vDir;
    varying float vHead;
    varying float vLen;
    #include <fog_pars_fragment>

    void main() {
        vec2 q = gl_PointCoord - 0.5;
        q.y = -q.y;                                    // gl_PointCoord má y nadol, vDir nahor
        vec2 headPos = vDir * (0.5 - vHead);           // hlava pri prednom okraji bodu
        vec2 tailPos = headPos - vDir * vLen;
        float t = vLen > 0.0 ? clamp(dot(q - tailPos, vDir) / vLen, 0.0, 1.0) : 1.0; // 0 chvost, 1 hlava
        vec2 closest = tailPos + vDir * vLen * t;
        float radius = vHead * mix(0.25, 1.0, t);
        float d = length(q - closest) / radius;
        float shape = 1.0 - smoothstep(0.6, 1.0, d);
        vec3 color = mix(vec3(0.75, 0.92, 1.0), vec3(0.2, 0.5, 0.85), d);
        float alpha = 0.5 * shape * mix(0.35, 1.0, t) * (1.0 - smoothstep(0.6, 1.0, vLife));
        gl_FragColor = vec4(color, alpha);
        ${EFFECT_OUTPUT_GLSL}
    }
`;

/**
 * Polomer gule vody podľa sily (v ruke aj za letu rovnaký → vyletí tá istá guľa).
 * Vstup: power — sila 0..1. Výstup: polomer (jednotky scény).
 */
function ballRadius(power) {
    return BALL_RADIUS * powerScale(power, SIZE_BY_POWER.atZero, SIZE_BY_POWER.atOne);
}

/**
 * Objem slzy z ballVertexShader (jednotková guľa, chvost tail, bez chvenia) ako násobok objemu gule.
 * Predná polovica je pologuľa; zadnú delíme na tenké plátky: plátok v hĺbke z (0..1) má polomer
 * √(1 − z²) · (1 − TAIL_NARROW·z) a po natiahnutí (z → z + z²·tail) hrúbku dz · (1 + 2z·tail).
 * Vstup: tail — dĺžka chvosta (uTail). Výstup: V(slza) / V(guľa), ≥ 1.
 */
function teardropVolumeRatio(tail) {
    const STEPS = 64;
    const narrow = TAIL_NARROW * Math.min(tail, 1);
    let back = 0;
    for (let i = 0; i < STEPS; i++) {
        const z = (i + 0.5) / STEPS;
        const r = Math.sqrt(1 - z * z) * (1 - narrow * z);
        back += Math.PI * r * r * (1 + 2 * z * tail) / STEPS;
    }
    const half = (2 / 3) * Math.PI; // objem pologule
    return (half + back) / (2 * half);
}

export class WaterFx {
    /**
     * @param {THREE.Scene}   scene        scéna, do ktorej sa voda pridá
     * @param {THREE.Vector3} sunPosition  poloha slnka (odlesk)
     * @param {THREE.Color}   skyColor     farba oblohy (voda ju zboku odráža)
     */
    constructor(scene, sunPosition, skyColor) {
        this.element = 'water';
        this.scene = scene;
        this.sunDir = sunPosition.clone().normalize();
        this.skyColor = skyColor.clone();
        const drops = new THREE.ShaderMaterial({
            uniforms: {
                ...THREE.UniformsLib.fog,
                uPixelScale: { value: 1 },
                uViewport: { value: new THREE.Vector2(1, 1) },
                uStreakTime: { value: STREAK_TIME },
                uStreakMax: { value: STREAK_MAX },
            },
            vertexShader: dropVertexShader,
            fragmentShader: dropFragmentShader,
            transparent: true,
            fog: true,
            depthWrite: false,
        });
        this.particles = new ParticleSystem(scene, drops, CAPACITY, { buoyancy: GRAVITY, drag: 0.3 });

        // Gule zdieľajú geometriu a čas chvenia. Guľa v ruke (a sprej) má okrúhly materiál (bez chvosta);
        // každá letiaca guľa má vlastný materiál (vlastná dĺžka chvosta podľa jej rýchlosti).
        this.time = { value: 0 };
        this.ballGeometry = new THREE.SphereGeometry(1, 32, 16);
        this.roundMaterial = this.createBallMaterial(0);
        this.ballInHand = this.createBall(this.roundMaterial); // guľa v ruke (len počas castu vody)
        this.ballInHand.visible = false;

        // Sprej: jeden InstancedMesh pre všetky kúsky (žijú ďalej aj po dopade gule).
        this.spray = [];
        this.sprayMesh = new THREE.InstancedMesh(this.ballGeometry, this.roundMaterial, SPRAY_MAX);
        this.sprayMesh.frustumCulled = false; // kúsky sa hýbu, obálka sa neprepočítava
        this.sprayMesh.count = 0;
        this.scene.add(this.sprayMesh);
    }

    /**
     * Materiál gule vody (vlastný shader).
     * Vstup: tail — dĺžka chvosta slzy (0 = guľa). Výstup: THREE.ShaderMaterial.
     */
    createBallMaterial(tail) {
        return new THREE.ShaderMaterial({
            uniforms: {
                ...THREE.UniformsLib.fog,
                uTime: this.time,
                uWobble: { value: WOBBLE },
                uTail: { value: tail },
                uSunDir: { value: this.sunDir },
                uSky: { value: this.skyColor },
                uThickness: { value: BALL_THICKNESS },
            },
            vertexShader: ballVertexShader,
            fragmentShader: ballFragmentShader,
            transparent: true,
            fog: true,
        });
    }

    /**
     * Nová guľa vody (mesh) v scéne s polomerom BALL_RADIUS.
     * Vstup: material — materiál gule. Výstup: THREE.Mesh.
     */
    createBall(material) {
        const ball = new THREE.Mesh(this.ballGeometry, material);
        ball.scale.setScalar(BALL_RADIUS);
        this.scene.add(ball);
        return ball;
    }

    /**
     * Voda v ruke počas zberu a mierenia; volá sa v každom snímku castu vody.
     * Vstup: anchor — THREE.Vector3 kotva ruky (svet), power — 0..1, dt — krok času (voda ho
     *        nepotrebuje). Výstup: žiadny.
     */
    showInHand(anchor, power, dt) {
        this.ballInHand.visible = true;
        this.ballInHand.position.copy(anchor);
        this.ballInHand.scale.setScalar(ballRadius(power));
    }

    /** Skryje vodu v ruke (necastuje sa voda). Vstup/výstup: žiadny. */
    hideInHand() {
        this.ballInHand.visible = false;
    }

    /**
     * Začiatok letu: nová guľa (slza s vlastným materiálom) pre letiace kúzlo; objem vody je rovnaký
     * ako v ruke (s chvostom je hlava menšia).
     * Vstup: power — sila 0..1. Výstup: { power, mesh, position, direction, sprayDebt } (odovzdať
     *        do fly / impact). position a direction čítajú kúsky spreja.
     */
    launch(power) {
        return {
            power,
            radius: ballRadius(power),
            mesh: this.createBall(this.createBallMaterial(0)),
            position: new THREE.Vector3(),
            direction: new THREE.Vector3(0, 0, 1),
            sprayDebt: 0,
        };
    }

    /**
     * Guľa za letu: presunie ju, natočí špičkou slzy proti smeru letu, nastaví dĺžku chvosta podľa
     * rýchlosti (hlava sa zmenší tak, aby objem ostal), a odtrhne z nej kúsky spreja.
     * Vstup: ball — objekt z launch, position — THREE.Vector3 poloha, velocity — THREE.Vector3
     *        rýchlosť (velocityAt), dt — krok času (s). Výstup: žiadny.
     */
    fly(ball, position, velocity, dt) {
        ball.position.copy(position);
        ball.direction.copy(velocity).normalize();
        ball.mesh.position.copy(position);
        ball.mesh.lookAt(position.x + velocity.x, position.y + velocity.y, position.z + velocity.z); // +z = smer letu
        const tail = Math.min(TAIL_PER_SPEED * velocity.length(), TAIL_MAX);
        ball.mesh.material.uniforms.uTail.value = tail;
        ball.mesh.scale.setScalar(ball.radius / Math.cbrt(teardropVolumeRatio(tail)));
        this.emitSpray(ball, dt);
    }

    /**
     * Odtrhne zo zadku gule kúsky spreja (počet podľa SPRAY_RATE a dĺžky snímky).
     * Vstup: ball — objekt z launch (drží „dlh“ kúskov), dt — krok času (s). Výstup: žiadny.
     */
    emitSpray(ball, dt) {
        ball.sprayDebt += SPRAY_RATE * dt; // rate · dt nie je celé číslo
        while (ball.sprayDebt >= 1 && this.spray.length < SPRAY_MAX) {
            ball.sprayDebt -= 1;
            // Smer do strán: náhodný vektor bez zložky v smere letu (kúsok nesmie guľu predbehnúť).
            const side = new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1));
            side.addScaledVector(ball.direction, -side.dot(ball.direction)).normalize()
                .multiplyScalar(rand(SPRAY_SIDE.min, SPRAY_SIDE.max));
            this.spray.push({
                ball,
                offset: ball.direction.clone().multiplyScalar(-ball.mesh.scale.x), // zo zadku hlavy (skutočný polomer, s chvostom je menší)
                lag: rand(SPRAY_LAG.min, SPRAY_LAG.max),
                side,
                size: ball.radius * THREE.MathUtils.lerp(SPRAY_SIZE.min, SPRAY_SIZE.max, Math.random() ** 2.5),
                stretch: rand(SPRAY_STRETCH.min, SPRAY_STRETCH.max),
                life: rand(SPRAY_LIFE.min, SPRAY_LIFE.max),
                age: 0,
            });
        }
        ball.sprayDebt = Math.min(ball.sprayDebt, 1);
    }

    /**
     * Pohyb kúskov spreja voči ich guli: zaostávanie dozadu a do strán, dobiehanie gule,
     * stiahnutie nitky do kvapky, zmenšenie do zániku. Kúsok je natočený v smere letu gule (os z).
     * Vstup: dt — krok času (s). Výstup: žiadny.
     */
    updateSpray(dt) {
        const matrix = new THREE.Matrix4();
        const quat = new THREE.Quaternion();
        const scale = new THREE.Vector3();
        const pos = new THREE.Vector3();
        const forward = new THREE.Vector3(0, 0, 1);
        const pull = Math.exp(-SPRAY_PULL * dt);
        let n = 0;
        for (const s of this.spray) {
            s.age += dt;
            if (s.age >= s.life) {
                continue; // dožil
            }
            const dir = s.ball.direction;
            s.offset.addScaledVector(dir, -s.lag * dt).addScaledVector(s.side, dt).multiplyScalar(pull);
            const r = s.size * Math.sqrt(1 - s.age / s.life);                      // zmenšuje sa
            const k = 1 + (s.stretch - 1) * Math.max(0, 1 - s.age / SPRAY_SNAP);   // nitka → kvapka
            quat.setFromUnitVectors(forward, dir);
            pos.addVectors(s.ball.position, s.offset);
            this.sprayMesh.setMatrixAt(n, matrix.compose(pos, quat, scale.set(r / Math.sqrt(k), r / Math.sqrt(k), r * k)));
            this.spray[n++] = s; // živé kúsky sa presunú dopredu poľa
        }
        this.spray.length = n;
        this.sprayMesh.count = n;
        this.sprayMesh.instanceMatrix.needsUpdate = true;
    }

    /**
     * Dopad gule: guľa zmizne, jej sprej rýchlo dozneje (ostane pri mieste dopadu), kvapky vyšplechnú.
     * Vstup: ball — objekt z launch, point — THREE.Vector3 miesto dopadu,
     *        normal — THREE.Vector3 normála terénu v mieste dopadu. Výstup: žiadny.
     */
    impact(ball, point, normal) {
        this.scene.remove(ball.mesh);
        ball.mesh.material.dispose(); // vlastný materiál gule (geometria je zdieľaná)
        for (const s of this.spray) {
            if (s.ball === ball) {
                s.life = Math.min(s.life, s.age + SPRAY_FADE);
            }
        }
        const strength = powerScale(ball.power, SPLASH_BY_POWER.atZero, SPLASH_BY_POWER.atOne);
        this.emitSplash(point, normal, Math.round(SPLASH_COUNT * 0.8 * strength), strength);
    }

    /**
     * Špliech vody z kaluže pri dopade akéhokoľvek kúzla (voda, oheň): čím hlbšia kaluž,
     * tým viac kvapiek a vyššie.
     * Vstup: point — THREE.Vector3 miesto dopadu, normal — THREE.Vector3 normála terénu,
     *        depth — hĺbka vody v mieste dopadu (jednotky scény). Výstup: žiadny.
     */
    puddleSplash(point, normal, depth) {
        const extra = Math.min(depth / PUDDLE_FULL, 1); // 0 = suchá zem, 1 = hlboká kaluž
        this.emitSplash(point, normal, Math.round(SPLASH_COUNT * PUDDLE_DROPS * extra),
            0.6 * (1 + PUDDLE_SPEED * extra));
    }

    /**
     * Kvapky špliechu do kužeľa okolo normály povrchu (od zeme nahor, od skaly do strany).
     * Vstup: point — THREE.Vector3 miesto, normal — THREE.Vector3 normála terénu, count — počet
     *        kvapiek, speed — násobok rýchlosti SPLASH_SPEED. Výstup: žiadny.
     */
    emitSplash(point, normal, count, speed) {
        // Kužeľ sa skladá okolo osi y a natočí sa tak, aby os y mierila v smere normály.
        const toSurface = upToNormal(normal);
        const dir = new THREE.Vector3();
        for (let i = 0; i < count; i++) {
            dir.set(rand(-1, 1), rand(1.2, 2.5), rand(-1, 1)).normalize().applyQuaternion(toSurface)
                .multiplyScalar(rand(SPLASH_SPEED.min, SPLASH_SPEED.max) * speed);
            this.particles.emit(point, dir, rand(0.6, 1.1), SPLASH_SIZE * rand(0.5, 1.2));
        }
    }

    /**
     * Krok efektu (pohyb kvapiek a spreja, chvenie gúľ).
     * Vstup: dt — krok času (s), camera — kamera scény, viewportHeight — výška plátna (px). Výstup: žiadny.
     */
    update(dt, camera, viewportHeight) {
        this.time.value += dt;
        this.updateSpray(dt);
        this.particles.points.material.uniforms.uViewport.value.set(viewportHeight * camera.aspect, viewportHeight);
        this.particles.update(dt, camera, viewportHeight);
    }
}
