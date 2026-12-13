/*
 * Program:  PG semestrálne zadanie — téma 9: AI a počítačová grafika
 * Modul:    world/waterSurface.js — hladina vody na teréne (kaluže, potoky)
 * Autor:    Vladyslav Krykun
 * Dátum:    11.12.2026
 * Verzia:   0.2 (V1)
 * Popis:    Priehľadná plocha nad terénom s rovnakou mriežkou ako GroundState (vrchol i = bunka i):
 *           výška vrcholu = zem + voda + vlna. Suchý vrchol pri kaluži sa zdvihne na hladinu suseda
 *           → okraj kaluže určí plynulá priehľadnosť, nie zubaté pretínanie so zemou.
 *           Vlny = WaterWaves (vlnová rovnica, odraz od okraja kaluže); tečúca voda (aj tenká vrstva)
 *           je vidno a bežia po nej svetlé pásiky v smere prúdu. Farba = waterShade (ako guľa vody).
 */
import * as THREE from 'three';
import { EFFECT_OUTPUT_GLSL } from './sceneSetup.js';
import { WaterWaves } from './waterWaves.js';
import { cellNeighbors } from './grid.js';
import { waterShadeGLSL } from '../fx/waterShading.js';

const ABOVE_GROUND = 0.01;    // hladina kúsok nad zemou → nebliká so zemou (z-fighting)
const BELOW_GROUND = 0.05;    // suchý vrchol ďaleko od vody sa schová pod zem
const VISIBLE_DEPTH = { from: 0.0005, to: 0.02 }; // stojaca voda: od akej hĺbky ju vidno
const VISIBLE_FLOW = { from: 0.1, to: 0.5 };     // tečúca voda: od akej sily prúdu ju vidno (kaluž ~0,1)
const WAVE_NORMAL = 6;        // zosilnenie sklonu vlny v normále (vlny sú nízke, odlesk ich ukáže)
// Vlna z dopadu: polomer (bunky) a hĺbka vtlačenia na silu 1.
const RIPPLE_RADIUS = 2.5;
const RIPPLE_DEPTH = 0.15;

const vertexShader = /* glsl */ `
    attribute float aDepth;   // hĺbka vody
    attribute vec2 aFlow;     // prúd (smer · sila) v rovine xz
    attribute vec2 aSlope;    // sklon vlny (dh/dx, dh/dz)
    varying float vDepth;
    varying vec2 vFlow;
    varying vec2 vSlope;
    varying vec3 vWorld;
    #include <fog_pars_vertex>

    void main() {
        vDepth = aDepth;
        vFlow = aFlow;
        vSlope = aSlope;
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        vec4 mvPosition = viewMatrix * world;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
    }
`;

const fragmentShader = /* glsl */ `
    #include <fog_pars_fragment>
    uniform float uTime;
    uniform vec3 uSunDir;
    uniform vec3 uSky;
    varying float vDepth;
    varying vec2 vFlow;
    varying vec2 vSlope;
    varying vec3 vWorld;

    ${waterShadeGLSL}

    void main() {
        float flow = length(vFlow);
        float stream = smoothstep(${VISIBLE_FLOW.from.toFixed(3)}, ${VISIBLE_FLOW.to.toFixed(3)}, flow);
        float visible = max(smoothstep(${VISIBLE_DEPTH.from.toFixed(4)}, ${VISIBLE_DEPTH.to.toFixed(3)}, vDepth), stream);
        if (visible <= 0.0) discard;

        // Normála: sklon vĺn z vlnovej rovnice + jemné chvenie len v tečúcej vode
        // (smery pod rôznymi uhlami → žiadne „kosoštvorce“ zo súčtu sínusov v osiach).
        vec2 slope = vSlope * ${WAVE_NORMAL.toFixed(1)};
        slope += stream * 0.04 * vec2(
            sin(dot(vWorld.xz, vec2(0.8, 0.6)) * 9.0 - uTime * 4.0),
            sin(dot(vWorld.xz, vec2(-0.5, 0.87)) * 11.0 - uTime * 5.0));
        vec3 n = normalize(vec3(-slope.x, 1.0, -slope.y));
        vec3 v = normalize(cameraPosition - vWorld);

        // Zboku ide pohľad cez viac vody → hrúbka = hĺbka / cos uhla pohľadu.
        float thickness = vDepth / max(dot(n, v), 0.15);
        vec4 c = waterShade(thickness, n, v, uSunDir, uSky);
        // Svah vlny natočený k slnku je svetlejší, odvrátený tmavší → kruhy vidno z každého uhla.
        c.rgb *= 1.0 + 1.5 * (dot(n, uSunDir) - uSunDir.y);

        // Potok: svetlé pásiky bežia v smere prúdu (s = poloha pozdĺž prúdu, a = naprieč).
        if (flow > 0.0001) {
            vec2 dir = vFlow / flow;
            float s = dot(vWorld.xz, dir);
            float a = dot(vWorld.xz, vec2(-dir.y, dir.x));
            float streak = pow(0.5 + 0.5 * sin(s * 4.0 - uTime * 15.0 + sin(a * 2.5) * 0.8), 4.0);
            c.rgb += streak * stream * 0.12;
            c.a = max(c.a, stream * (0.15 + 0.12 * streak));
        }
        gl_FragColor = vec4(c.rgb, c.a * visible);
        ${EFFECT_OUTPUT_GLSL}
    }
`;

export class WaterSurface {
    /**
     * @param {THREE.Scene}   scene        scéna, do ktorej sa hladina pridá
     * @param {GroundState}   state        stav zeme (water, elevation, flowX, flowZ, mriežka)
     * @param {THREE.Vector3} sunPosition  poloha slnka (smer odlesku)
     * @param {THREE.Color}   skyColor     farba oblohy (voda ju zboku odráža)
     */
    constructor(scene, state, sunPosition, skyColor) {
        this.state = state;
        this.waves = new WaterWaves(state.width, state.height, state.cellSize);
        // Rovnaká mriežka ako terén (createGround) → vrchol i = bunka i.
        const geometry = new THREE.PlaneGeometry(state.size, state.size, state.width - 1, state.height - 1);
        geometry.rotateX(-Math.PI / 2);
        const n = geometry.attributes.position.count;
        this.positions = geometry.attributes.position;
        this.depths = new THREE.BufferAttribute(new Float32Array(n), 1);
        this.flows = new THREE.BufferAttribute(new Float32Array(n * 2), 2);
        this.slopes = new THREE.BufferAttribute(new Float32Array(n * 2), 2);
        this.neighbors = [0, 0, 0, 0]; // pracovné pole pre cellNeighbors
        for (const a of [this.positions, this.depths, this.flows, this.slopes]) {
            a.setUsage(THREE.DynamicDrawUsage);
        }
        geometry.setAttribute('aDepth', this.depths);
        geometry.setAttribute('aFlow', this.flows);
        geometry.setAttribute('aSlope', this.slopes);

        this.material = new THREE.ShaderMaterial({
            uniforms: {
                ...THREE.UniformsLib.fog, // hmla scény (three.js ich plní sám, keď fog: true)
                uTime: { value: 0 },
                uSunDir: { value: sunPosition.clone().normalize() },
                uSky: { value: skyColor.clone() },
            },
            vertexShader,
            fragmentShader,
            transparent: true,
            fog: true,
            depthWrite: false, // priehľadná → nezakrýva častice a kvapky za sebou
        });
        this.mesh = new THREE.Mesh(geometry, this.material);
        this.mesh.frustumCulled = false; // výšky sa menia, obálka sa neprepočítava
        scene.add(this.mesh);
    }

    /** Utíši vlny na hladine (pri resete terénu). Vstup/výstup: žiadny. */
    reset() {
        this.waves.reset();
    }

    /**
     * Vlny z dopadu do vody (guľa, neskôr strom); kde voda nie je, nestane sa nič.
     * Vstup: x, z — miesto dopadu (svet), strength — sila 0..1. Výstup: žiadny.
     */
    ripple(x, z, strength) {
        const { col, row } = this.state.toGrid(x, z);
        this.waves.impulse(col, row, RIPPLE_RADIUS, RIPPLE_DEPTH * strength);
    }

    /**
     * Krok vĺn a prenos vody zo stavu zeme na hladinu (volá sa v každom snímku).
     * Vstup: dt — krok času (s). Výstup: žiadny.
     */
    update(dt) {
        const { width, height, water } = this.state;
        this.waves.step(dt, water);
        for (let row = 0; row < height; row++) {
            for (let col = 0; col < width; col++) {
                const i = row * width + col;
                this.depths.array[i] = water[i];
                this.writeFlow(i);
                if (water[i] > 0) {
                    this.writeWetVertex(i, col, row);
                } else {
                    this.writeDryVertex(i);
                }
            }
        }
        this.positions.needsUpdate = true;
        this.depths.needsUpdate = true;
        this.flows.needsUpdate = true;
        this.slopes.needsUpdate = true;
        this.material.uniforms.uTime.value += dt;
    }

    /**
     * Prúd vo vrchole vyhladený so susedmi (bunka 2×, každý sused 1×): voda tečie len v 4 smeroch,
     * bez vyhladenia by sa smer medzi bunkami lámal a pásiky prúdu by robili cik-cak.
     * Vstup: i — index bunky/vrcholu. Výstup: žiadny (zapíše atribút aFlow).
     */
    writeFlow(i) {
        const { width, height, flowX, flowZ } = this.state;
        const count = cellNeighbors(i, width, height, this.neighbors);
        let fx = flowX[i] * 2;
        let fz = flowZ[i] * 2;
        for (let n = 0; n < count; n++) {
            fx += flowX[this.neighbors[n]];
            fz += flowZ[this.neighbors[n]];
        }
        this.flows.array[i * 2] = fx / (count + 2);
        this.flows.array[i * 2 + 1] = fz / (count + 2);
    }

    /**
     * Mokrý vrchol: výška = zem + voda + vlna; sklon vlny z rozdielu susedov (na okraji mriežky
     * jednostranne = 0).
     * Vstup: i — index, col, row — stĺpec a riadok vrcholu. Výstup: žiadny (poloha, aSlope).
     */
    writeWetVertex(i, col, row) {
        const { width, height, water, elevation, cellSize } = this.state;
        const wave = this.waves.wave;
        this.positions.array[i * 3 + 1] = elevation[i] + water[i] + wave[i] + ABOVE_GROUND;
        const left = col > 0 ? wave[i - 1] : wave[i];
        const right = col < width - 1 ? wave[i + 1] : wave[i];
        const up = row > 0 ? wave[i - width] : wave[i];
        const down = row < height - 1 ? wave[i + width] : wave[i];
        this.slopes.array[i * 2] = (right - left) / (2 * cellSize);
        this.slopes.array[i * 2 + 1] = (down - up) / (2 * cellSize);
    }

    /**
     * Suchý vrchol: pri kaluži na hladinu najvyššieho mokrého suseda (mäkký okraj, hĺbka 0 → shader
     * ho zprehľadní), inak pod zem (nevidno ho).
     * Vstup: i — index vrcholu. Výstup: žiadny (poloha, aSlope = 0).
     */
    writeDryVertex(i) {
        const { width, height, water, elevation } = this.state;
        const count = cellNeighbors(i, width, height, this.neighbors);
        let level = -Infinity;
        for (let n = 0; n < count; n++) {
            const j = this.neighbors[n];
            if (water[j] > 0) {
                level = Math.max(level, elevation[j] + water[j]);
            }
        }
        this.positions.array[i * 3 + 1] = level > -Infinity
            ? Math.max(level, elevation[i]) + ABOVE_GROUND
            : elevation[i] - BELOW_GROUND;
        this.slopes.array[i * 2] = 0;
        this.slopes.array[i * 2 + 1] = 0;
    }
}
