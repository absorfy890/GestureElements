/*
 * Program:  PG semestrálne zadanie — téma 9: AI a počítačová grafika
 * Modul:    fx/debris.js — úlomky zeme pri dopade
 * Autor:    Vladyslav Krykun
 * Dátum:    11.12.2026
 * Verzia:   0.1 (V2)
 * Popis:    Kúsky zeme vyhodené z krátera podľa tvrdosti zeme: piesok = veľa drobného prachu,
 *           tráva = hrudy hliny, skala = pár sivých úlomkov, ktoré letia nízko. Jeden InstancedMesh
 *           (hranatý mnohosten), pohyb po parabole, odraz od zeme, potom ležia a zmenšia sa.
 */
import * as THREE from 'three';
import { rand, upToNormal } from './fxMath.js';

const CAPACITY = 300;
const GRAVITY = 9.8;
const BOUNCE = 0.3;      // rýchlosť po odraze (podiel)
const REST_SPEED = 1.2;  // pomalší dopad = ostane ležať
const FADE = 2.0;        // s — zmenšenie na konci života
// Druhy zeme podľa tvrdosti (do SOIL[i].upTo vrátane): počet, veľkosť, rýchlosť, farba, kužeľ.
const SOIL = [
    { upTo: 0.25, count: 100, size: [0.01, 0.06], speed: [4, 6.5], color: 0xc8b98a, spread: 0.9 }, // piesok
    { upTo: 0.75, count: 25, size: [0.02, 0.08], speed: [3.0, 5.0], color: 0x5a4128, spread: 0.8 }, // hlina
    { upTo: 1.0, count: 10, size: [0.04, 0.16], speed: [1.0, 2.5], color: 0x77716a, spread: 1.2 },    // skala
];

export class DebrisFx {
    /**
     * @param {THREE.Scene} scene    scéna
     * @param {Function}    heightAt (x, z) → výška zeme
     */
    constructor(scene, heightAt) {
        this.heightAt = heightAt;
        const material = new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true });
        this.mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), material, CAPACITY);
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
     * Vyhodí úlomky z miesta dopadu kužeľom okolo normály.
     * Vstup: point — miesto dopadu, normal — normála zeme, hardness — tvrdosť 0..1, power — sila 0..1.
     * Výstup: žiadny.
     */
    burst(point, normal, hardness, power) {
        const soil = SOIL.find((s) => hardness <= s.upTo) ?? SOIL[SOIL.length - 1];
        const toNormal = upToNormal(normal);
        const count = Math.round(soil.count * (0.5 + 0.5 * power));
        for (let k = 0; k < count && this.pieces.length < CAPACITY; k++) {
            const angle = rand(0, Math.PI * 2);
            const tilt = rand(0.2, soil.spread);  // odklon od normály (rad)
            const speed = rand(soil.speed[0], soil.speed[1]);
            const velocity = new THREE.Vector3(Math.sin(tilt) * Math.cos(angle), Math.cos(tilt),
                Math.sin(tilt) * Math.sin(angle)).applyQuaternion(toNormal).multiplyScalar(speed);
            this.pieces.push({
                position: point.clone().addScaledVector(normal, 0.1),
                velocity,
                spin: new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize(),
                rotation: rand(0, Math.PI * 2),
                size: rand(soil.size[0], soil.size[1]),
                color: soil.color,
                age: 0,
                life: rand(3, 5.5),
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
            this.mesh.setColorAt(k, this.color.set(p.color));
        });
        this.mesh.count = this.pieces.length;
        this.mesh.instanceMatrix.needsUpdate = true;
        if (this.mesh.instanceColor) {
            this.mesh.instanceColor.needsUpdate = true;
        }
    }
}
