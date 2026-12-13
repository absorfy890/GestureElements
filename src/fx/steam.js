/*
 * Program:  PG semestrálne zadanie — téma 9: AI a počítačová grafika
 * Modul:    fx/steam.js — para
 * Autor:    Vladyslav Krykun
 * Dátum:    11.12.2026
 * Verzia:   0.1 (V2)
 * Popis:    Para nad bunkami, kde stav zeme hlási paru (voda, ktorá zobrala teplo ohňa): mäkké
 *           sivobiele chumáče stúpajú, rastú a rozplývajú sa. Vlastný shader, bežné (nie aditívne)
 *           miešanie — para zakrýva, nesvieti.
 */
import * as THREE from 'three';
import { ParticleSystem } from './particles.js';
import { rand } from './fxMath.js';

const CAPACITY = 1500;
const RATE_PER_STEAM = 30;  // chumáčov/s na bunku s parou 1
const RATE_MAX = 400;       // chumáčov/s spolu (strop pre výkon)
const MIN_STEAM = 0.03;     // menej pary sa nekreslí
const SIZE = { min: 0.4, max: 0.8 };
const JITTER = 0.15;        // rozptyl v rámci bunky

const vertexShader = /* glsl */ `
    attribute float aSize;
    attribute float aLife;
    uniform float uPixelScale;
    varying float vLife;
    varying float vDensity;

    void main() {
        vLife = aLife;
        // Hustota chumáča 0,2..0,8 — pseudonáhodne z čísla častice (bez ďalšieho atribútu).
        vDensity = mix(0.2, 0.8, fract(sin(float(gl_VertexID) * 12.9898) * 43758.5453));
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        float grow = mix(0.6, 2.6, aLife); // chumáč sa rozťahuje
        gl_PointSize = aLife >= 1.0 ? 0.0 : aSize * grow * uPixelScale / -mvPosition.z;
    }
`;

const fragmentShader = /* glsl */ `
    varying float vLife;
    varying float vDensity;

    void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float disc = 1.0 - smoothstep(0.2, 1.0, d);
        // Nábeh, potom pomalé rozplynutie.
        float alpha = 0.32 * vDensity * disc * smoothstep(0.0, 0.12, vLife) * pow(1.0 - vLife, 1.5);
        gl_FragColor = vec4(vec3(0.93, 0.95, 0.97), alpha);
    }
`;

export class SteamFx {
    /**
     * @param {THREE.Scene} scene        scéna
     * @param {GroundState} groundState  stav zeme (veličina steam)
     * @param {Function}    heightAt     (x, z) → výška zeme
     */
    constructor(scene, groundState, heightAt) {
        this.state = groundState;
        this.heightAt = heightAt;
        const material = new THREE.ShaderMaterial({
            uniforms: { uPixelScale: { value: 1 } },
            vertexShader,
            fragmentShader,
            transparent: true,
            depthWrite: false,
        });
        this.particles = new ParticleSystem(scene, material, CAPACITY, { buoyancy: 1.0, drag: 1.2 });
        this.cells = new Uint32Array(groundState.steam.length); // bunky s parou (prvých count platí)
        this.debt = 0;
    }

    /**
     * Vypustí chumáče z buniek s parou a pohne časticami.
     * Vstup: dt — krok času (s), camera, viewportHeight — ako ParticleSystem.update. Výstup: žiadny.
     */
    update(dt, camera, viewportHeight) {
        const { steam } = this.state;
        let count = 0;
        let total = 0;
        for (let i = 0; i < steam.length; i++) {
            if (steam[i] > MIN_STEAM) {
                this.cells[count++] = i;
                total += steam[i];
            }
        }
        if (count === 0) {
            this.debt = 0;
        } else {
            this.debt += Math.min(RATE_MAX, total * RATE_PER_STEAM) * dt;
            const cell = { x: 0, z: 0 };
            const p = new THREE.Vector3();
            while (this.debt >= 1) {
                this.debt -= 1;
                this.state.cellCenter(this.cells[Math.floor(Math.random() * count)], cell);
                p.x = cell.x + rand(-JITTER, JITTER);
                p.z = cell.z + rand(-JITTER, JITTER);
                p.y = (this.heightAt(p.x, p.z) ?? 0) + 0.1;
                const v = { x: rand(-0.3, 0.3), y: rand(0.8, 1.6), z: rand(-0.3, 0.3) };
                this.particles.emit(p, v, rand(1.4, 3.4), rand(SIZE.min, SIZE.max));
            }
        }
        this.particles.update(dt, camera, viewportHeight);
    }
}
