/*
 * Program:  PG semestrálne zadanie — téma 9: AI a počítačová grafika
 * Modul:    world/sky.js — obloha
 * Autor:    Vladyslav Krykun
 * Dátum:    13.12.2026
 * Verzia:   0.1 (V3)
 * Popis:    Kupola oblohy (veľká guľa zvnútra) s vlastným shaderom: farba podľa výšky pohľadu
 *           (bledý horizont → modrý zenit), slnečný kotúč a žiara v smere slnka zo sceneSetup.
 *           Kotúč je jasnejší ako 1 → zachytí ho bloom.
 */
import * as THREE from 'three';

const RADIUS = 400;                               // vnútri vzdialenej roviny kamery (500)
const ZENITH = new THREE.Color(0x3f7fc4);
const SUN_COLOR = new THREE.Color(1.0, 0.95, 0.82);
const SUN_DISK = 0.9996;                          // cos uhla kotúča (menšie = väčší kotúč)

const vertexShader = /* glsl */ `
    varying vec3 vDir;
    void main() {
        vDir = normalize(position);               // guľa so stredom v 0 → smer pohľadu
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
`;

const fragmentShader = /* glsl */ `
    uniform vec3 uZenith;
    uniform vec3 uHorizon;
    uniform vec3 uSunDir;
    uniform vec3 uSunColor;
    uniform float uSunDisk;
    varying vec3 vDir;

    void main() {
        vec3 dir = normalize(vDir);
        // Horizont → zenit: plynulý prechod (smoothstep → na obzore bez ostrej hrany).
        vec3 color = mix(uHorizon, uZenith, smoothstep(0.0, 0.55, dir.y));
        float d = max(dot(dir, uSunDir), 0.0);
        color += uSunColor * (0.35 * pow(d, 64.0) + 0.12 * pow(d, 6.0)); // žiara okolo slnka
        color += uSunColor * 2.0 * smoothstep(uSunDisk, uSunDisk + 0.0002, d); // kotúč
        gl_FragColor = vec4(color, 1.0);
        #include <colorspace_fragment>
    }
`;

/**
 * Vytvorí oblohu a pridá ju do scény.
 * Vstup: scene — THREE.Scene, sunPosition — poloha slnka (smer), horizon — farba horizontu
 *        (rovnaká ako hmla). Výstup: THREE.Mesh oblohy.
 */
export function createSky(scene, sunPosition, horizon) {
    const material = new THREE.ShaderMaterial({
        uniforms: {
            uZenith: { value: ZENITH.clone() },
            uHorizon: { value: horizon.clone() },
            uSunDir: { value: sunPosition.clone().normalize() },
            uSunColor: { value: SUN_COLOR.clone() },
            uSunDisk: { value: SUN_DISK },
        },
        vertexShader,
        fragmentShader,
        side: THREE.BackSide, // vidíme guľu zvnútra
        depthWrite: false,
        fog: false,
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(RADIUS, 32, 16), material);
    sky.name = 'sky';
    sky.renderOrder = -1; // kreslí sa prvá, všetko ostatné je pred ňou
    scene.add(sky);
    return sky;
}
