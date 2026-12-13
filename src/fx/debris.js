/*
 * Program:  PG semestrálne zadanie — téma 9: AI a počítačová grafika
 * Modul:    fx/debris.js — úlomky zeme pri dopade
 * Autor:    Vladyslav Krykun
 * Dátum:    11.12.2026
 * Verzia:   0.1 (V2)
 * Popis:    Kúsky zeme vyhodené z krátera podľa tvrdosti zeme: piesok = veľa drobného prachu,
 *           tráva = hrudy hliny, skala = pár sivých úlomkov, ktoré letia nízko; na rozhraní pôd
 *           zmes. Kužeľ letu = normála + zotrvačnosť gule pozdĺž povrchu. Horúce úlomky svietia
 *           (vlastné vyžarovanie na inštanciu, vložené do štandardného shadera), chladnú ako
 *           rozžeravený kov a potom majú farbu pôdy. Jeden InstancedMesh (hranatý mnohosten), pohyb po parabole,
 *           odraz od zeme, potom ležia a zmenšia sa.
 */
import * as THREE from 'three';
import { rand, upToNormal } from './fxMath.js';

const CAPACITY = 300;
const GRAVITY = 9.8;
const BOUNCE = 0.3;      // rýchlosť po odraze (podiel)
const REST_SPEED = 1.2;  // pomalší dopad = ostane ležať
const FADE = 2.0;        // s — zmenšenie na konci života
// Zotrvačnosť: os kužeľa = normála + INERTIA · smer letu gule pozdĺž povrchu (nízky dopad →
// úlomky letia dopredu, kolmý dopad → rovno od povrchu).
const INERTIA = 0.8;
// Teplo: úlomok z horúcej zeme svieti, za COOL_TIME s vychladne (sadze) a potom má farbu pôdy.
// Žiar podľa teploty 0..1 ako rozžeravený kov: tmavočervená → oranžová → bieložltá.
const EMBER_STOPS = [
    new THREE.Color(0, 0, 0),
    new THREE.Color(0.72, 0.12, 0.05),
    new THREE.Color(1.0, 0.6, 0.18),
    new THREE.Color(1.0, 0.95, 0.75),
];
const EMBER_STRENGTH = 1.5; // jas vyžarovania (> 1 → svieti aj v tieni, neskôr ho zachytí bloom)
const CHAR = new THREE.Color(0.12, 0.1, 0.09);
const COOL_TIME = 4.0;
// Druhy zeme pri tvrdosti .at (piesok 0, hlina 0,5, skala 1): počet, veľkosť, rýchlosť, farba, kužeľ.
// Medzi dvoma druhmi sa počet prelína a každý úlomok je jedného z nich s pravdepodobnosťou podľa polohy.
const SOIL = [
    { at: 0, count: 100, size: [0.01, 0.06], speed: [4, 6.5], color: 0xc8b98a, spread: 0.9 }, // piesok
    { at: 0.5, count: 25, size: [0.02, 0.08], speed: [3.0, 5.0], color: 0x5a4128, spread: 0.8 }, // hlina
    { at: 1, count: 10, size: [0.04, 0.16], speed: [1.0, 2.5], color: 0x77716a, spread: 1.2 },    // skala
];

export class DebrisFx {
    /**
     * @param {THREE.Scene} scene    scéna
     * @param {Function}    heightAt (x, z) → výška zeme
     */
    constructor(scene, heightAt) {
        this.heightAt = heightAt;
        const material = new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true });
        // Vyžarovanie na inštanciu: atribút aEmissive sa cez varying pripočíta k vyžarovaniu
        // štandardného materiálu (svetlo, tiene a hmla three.js ostávajú).
        material.onBeforeCompile = (shader) => {
            shader.vertexShader = shader.vertexShader
                .replace('#include <common>', '#include <common>\nattribute vec3 aEmissive;\nvarying vec3 vEmissive;')
                .replace('#include <begin_vertex>', '#include <begin_vertex>\nvEmissive = aEmissive;');
            shader.fragmentShader = shader.fragmentShader
                .replace('#include <common>', '#include <common>\nvarying vec3 vEmissive;')
                .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vEmissive;');
        };
        const geometry = new THREE.IcosahedronGeometry(1, 0);
        this.emissive = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * 3), 3);
        this.emissive.setUsage(THREE.DynamicDrawUsage);
        geometry.setAttribute('aEmissive', this.emissive);
        this.mesh = new THREE.InstancedMesh(geometry, material, CAPACITY);
        this.mesh.castShadow = true;
        this.mesh.count = 0;
        this.mesh.frustumCulled = false;
        this.mesh.setColorAt(0, new THREE.Color()); // farba na inštanciu (atribút vznikne hneď)
        scene.add(this.mesh);
        this.pieces = []; // { position, velocity, spin, rotation, size, age, life }
        this.matrix = new THREE.Matrix4();
        this.quaternion = new THREE.Quaternion();
        this.scale = new THREE.Vector3();
        this.color = new THREE.Color();
    }

    /**
     * Vyhodí úlomky z miesta dopadu kužeľom okolo normály naklonenej v smere letu gule.
     * Vstup: point — miesto dopadu, normal — normála zeme, impactVelocity — rýchlosť gule pri dopade,
     *        hardness — tvrdosť 0..1, heat — teplo zeme po dopade 0..1, power — sila 0..1.
     * Výstup: žiadny.
     */
    burst(point, normal, impactVelocity, hardness, heat, power) {
        // Dva susedné druhy pôdy a podiel toho tvrdšieho (0 = celý mäkší, 1 = celý tvrdší).
        const k1 = Math.min(SOIL.length - 1, Math.max(1, SOIL.findIndex((s) => hardness <= s.at)));
        const soft = SOIL[k1 - 1];
        const hard = SOIL[k1];
        const share = THREE.MathUtils.clamp((hardness - soft.at) / (hard.at - soft.at), 0, 1);
        const count = Math.round(THREE.MathUtils.lerp(soft.count, hard.count, share) * (0.5 + 0.5 * power));
        // Os kužeľa: normála + zotrvačnosť (zložka letu gule pozdĺž povrchu).
        const along = impactVelocity.clone().normalize();
        along.addScaledVector(normal, -along.dot(normal));
        const axis = normal.clone().addScaledVector(along, INERTIA).normalize();
        const toAxis = upToNormal(axis);
        for (let k = 0; k < count && this.pieces.length < CAPACITY; k++) {
            const soil = Math.random() < share ? hard : soft;
            const angle = rand(0, Math.PI * 2);
            const tilt = rand(0.2, soil.spread);  // odklon od normály (rad)
            const speed = rand(soil.speed[0], soil.speed[1]);
            const velocity = new THREE.Vector3(Math.sin(tilt) * Math.cos(angle), Math.cos(tilt),
                Math.sin(tilt) * Math.sin(angle)).applyQuaternion(toAxis).multiplyScalar(speed);
            this.pieces.push({
                position: point.clone().addScaledVector(normal, 0.1),
                velocity,
                spin: new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize(),
                rotation: rand(0, Math.PI * 2),
                size: rand(soil.size[0], soil.size[1]),
                color: new THREE.Color(soil.color),
                heat: heat * rand(0.6, 1), // okraj výbuchu je chladnejší
                age: 0,
                life: rand(4, 6.5),
                resting: false,
            });
        }
    }

    /**
     * Pohne úlomkami (gravitácia, odraz od zeme), staré odstráni, zapíše matice inštancií.
     * Vstup: dt — krok času (s). Výstup: žiadny.
     */
    update(dt) {
        this.pieces = this.pieces.filter((p) => (p.age += dt) < p.life);
        this.pieces.forEach((p, k) => {
            if (!p.resting) {
                p.velocity.y -= GRAVITY * dt;
                p.position.addScaledVector(p.velocity, dt);
                p.rotation += 8 * dt;
                const ground = (this.heightAt(p.position.x, p.position.z) ?? -10) + p.size * 0.5;
                if (p.position.y < ground) {
                    p.position.y = ground;
                    if (-p.velocity.y < REST_SPEED) {
                        p.resting = true;
                    } else {
                        p.velocity.set(p.velocity.x * 0.5, -p.velocity.y * BOUNCE, p.velocity.z * 0.5);
                    }
                }
            }
            const s = p.size * Math.min(1, (p.life - p.age) / FADE);
            this.quaternion.setFromAxisAngle(p.spin, p.rotation);
            this.matrix.compose(p.position, this.quaternion, this.scale.set(s, s, s));
            this.mesh.setMatrixAt(k, this.matrix);
            const temperature = p.heat * Math.max(0, 1 - p.age / COOL_TIME); // zostávajúci žiar 0..1
            this.mesh.setColorAt(k, this.surfaceColor(p));
            emberColor(temperature, this.color).multiplyScalar(EMBER_STRENGTH);
            this.emissive.setXYZ(k, this.color.r, this.color.g, this.color.b);
        });
        this.mesh.count = this.pieces.length;
        this.mesh.instanceMatrix.needsUpdate = true;
        this.mesh.instanceColor.needsUpdate = true;
        this.emissive.needsUpdate = true;
    }

    /**
     * Farba povrchu úlomku (osvetlená slnkom): horúci je pokrytý sadzami, po vychladnutí
     * (COOL_TIME .. 3 · COOL_TIME) sa vráti do farby pôdy. Žiar rieši vyžarovanie zvlášť.
     * Vstup: p — úlomok. Výstup: THREE.Color (zdieľaný objekt this.color).
     */
    surfaceColor(p) {
        const soot = Math.min(1, p.heat * 1.5) * (1 - THREE.MathUtils.smoothstep(p.age, COOL_TIME, 3 * COOL_TIME));
        return this.color.copy(p.color).lerp(CHAR, soot * 0.85);
    }
}

/**
 * Farba žiaru podľa teploty (lineárne medzi EMBER_STOPS).
 * Vstup: t — teplota 0..1, out — THREE.Color na výsledok. Výstup: out.
 */
function emberColor(t, out) {
    const x = THREE.MathUtils.clamp(t, 0, 1) * (EMBER_STOPS.length - 1);
    const i = Math.min(EMBER_STOPS.length - 2, Math.floor(x));
    return out.copy(EMBER_STOPS[i]).lerp(EMBER_STOPS[i + 1], x - i);
}
