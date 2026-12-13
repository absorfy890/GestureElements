/*
 * Program:  PG semestrálne zadanie — téma 9: AI a počítačová grafika
 * Modul:    world/sceneSetup.js — základ scény
 * Autor:    Vladyslav Krykun
 * Dátum:    31.10.2026
 * Verzia:   0.1 (V0)
 * Popis:    Funkcie na vytvorenie renderera, kamery a scény so svetlami, oblohou a hmlou.
 *           Terén (world/terrain.js) a efekty sa pridávajú v ďalších moduloch.
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { createSky } from './sky.js';

// Bloom: žiari len to, čo je jasnejšie ako BLOOM_THRESHOLD (oheň, žeravé úlomky, slnko, odlesk).
const BLOOM_STRENGTH = 0.7;
const BLOOM_RADIUS = 0.45;
const BLOOM_THRESHOLD = 0.95;

// Koniec fragment shadera efektov (oheň, para, voda). Ich farby sú písané ako farby obrazovky
// (sRGB); scéna sa kreslí do lineárneho bufferu (kvôli bloomu) a OutputPass ju na konci prevedie
// do sRGB → farby efektu treba najprv vrátiť do lineárnych, inak by boli vyblednuté. Potom hmla.
export const EFFECT_OUTPUT_GLSL = /* glsl */ `
        gl_FragColor.rgb = max(gl_FragColor.rgb, 0.0); // pow záporného čísla = NaN → bloom by ho rozmazal
        gl_FragColor = sRGBTransferEOTF(gl_FragColor);
        #include <fog_fragment>
`;
// To isté pre aditívne efekty (oheň): hmla jas uberá, nemieša k nemu farbu hmly.
export const ADDITIVE_OUTPUT_GLSL = /* glsl */ `
        gl_FragColor.rgb = max(gl_FragColor.rgb, 0.0); // pow záporného čísla = NaN → bloom by ho rozmazal
        gl_FragColor = sRGBTransferEOTF(gl_FragColor);
        #ifdef USE_FOG
            gl_FragColor *= 1.0 - smoothstep(fogNear, fogFar, vFogDepth);
        #endif
`;

// Obloha a slnko: farbu oblohy a smer slnka potrebujú aj shadery vody (odraz, odlesk).
export const SKY_COLOR = new THREE.Color(0x9fc4e0);
// Horizont: farba oblohy pri obzore aj hmly → vzdialený terén sa plynulo stráca v opare.
const HORIZON_COLOR = new THREE.Color(0xc9dce6);
const FOG_NEAR = 28;  // jednotky scény od kamery (stred terénu je ~20 ďaleko)
const FOG_FAR = 95;
export const SUN_POSITION = new THREE.Vector3(10, 20, 8);

/**
 * Vytvorí WebGL renderer na celé okno.
 * Vstup: žiadny. Výstup: THREE.WebGLRenderer.
 * Pomer pixelov je obmedzený na 2 (neskôr ho nastaví preset kvality).
 */
export function createRenderer() {
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    return renderer;
}

/**
 * Vytvorí reťaz post-processingu: scéna → bloom → prevod do sRGB.
 * Vstup: renderer, scene, camera. Výstup: { composer, bloom } — composer.render() kreslí snímku,
 *        bloom = UnrealBloomPass (bloom.enabled vypne žiaru, napr. preset kvality).
 */
export function createComposer(renderer, scene, camera) {
    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    const size = new THREE.Vector2(window.innerWidth, window.innerHeight);
    const bloom = new UnrealBloomPass(size, BLOOM_STRENGTH, BLOOM_RADIUS, BLOOM_THRESHOLD);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
    return { composer, bloom };
}

/**
 * Vytvorí perspektívnu kameru, ktorá sa pozerá zhora šikmo na stred scény.
 * Vstup: aspect — pomer strán okna. Výstup: THREE.PerspectiveCamera.
 */
export function createCamera(aspect) {
    const camera = new THREE.PerspectiveCamera(60, aspect, 0.1, 500);
    camera.position.set(0, 12, 18);
    camera.lookAt(0, 0, 0);
    return camera;
}

/**
 * Vytvorí scénu s pozadím a svetlami.
 * Vstup: žiadny. Výstup: THREE.Scene.
 *  - HemisphereLight: rozptýlené svetlo oblohy a zeme (aby tiene neboli čierne),
 *  - DirectionalLight: „slnko“ s tieňmi (tiene využije terén vo V1),
 *  - obloha (world/sky.js) a hmla farby horizontu.
 */
export function createScene() {
    const scene = new THREE.Scene();
    scene.background = HORIZON_COLOR.clone(); // záloha (všade je kupola oblohy)
    scene.fog = new THREE.Fog(HORIZON_COLOR, FOG_NEAR, FOG_FAR);
    createSky(scene, SUN_POSITION, HORIZON_COLOR);

    const hemi = new THREE.HemisphereLight(0xdfeeff, 0x4a3f30, 0.8);
    hemi.name = 'hemiLight';
    scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xffffff, 2.0);
    sun.name = 'sun';
    sun.position.copy(SUN_POSITION);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const s = 20; // polovica rozmeru oblasti tieňovej kamery
    Object.assign(sun.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 1, far: 60 });
    scene.add(sun);

    return scene;
}
