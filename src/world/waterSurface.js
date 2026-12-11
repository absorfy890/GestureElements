/*
 * Program:  PG semestrálne zadanie — téma 9: AI a počítačová grafika
 * Modul:    world/waterSurface.js — hladina vody na teréne (kaluže, potoky)
 * Autor:    Vladyslav Krykun
 * Dátum:    11.12.2026
 * Verzia:   0.1 (V1)
 * Popis:    Priehľadná plocha nad terénom s rovnakou mriežkou ako GroundState (vrchol i = bunka i):
 *           výška vrcholu = zem + voda. Kde voda nie je, plocha je neviditeľná; okraj kaluže plynulo
 *           mizne. Vlastný shader: farba podľa hĺbky, Fresnelov jav, vlnky a odlesk slnka.
 */
import * as THREE from 'three';

const ABOVE_GROUND = 0.01;    // hladina kúsok nad zemou → nebliká so zemou (z-fighting)
const BELOW_GROUND = 0.05;    // suchý vrchol sa schová pod zem (aj tak je priehľadný)
const VISIBLE_FROM = 0.002;   // hĺbka (jednotky scény), od ktorej voda začína byť vidieť
const VISIBLE_FULL = 0.03;    // od tejto hĺbky je hladina úplne viditeľná
const DEEP = 0.3;             // hĺbka, pri ktorej má voda najtmavšiu farbu

const vertexShader = /* glsl */ `
    attribute float aDepth;   // hĺbka vody vo vrchole
    varying float vDepth;
    varying vec3 vWorld;      // poloha vo svete (vlnky, smer ku kamere)

    void main() {
        vDepth = aDepth;
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
    }
`;

// Normála hladiny = nahor, mierne rozkývaná súčtom sínusov v čase (vlnky) → odlesk sa hýbe.
// Fresnel: zboku sa voda viac leskne, zhora cez ňu vidno dno. Hlbšia voda = tmavšia a menej priehľadná.
const fragmentShader = /* glsl */ `
    uniform float uTime;
    uniform vec3 uSunDir;     // smer k slnku (svet)
    varying float vDepth;
    varying vec3 vWorld;

    void main() {
        float visible = smoothstep(${VISIBLE_FROM.toFixed(3)}, ${VISIBLE_FULL.toFixed(3)}, vDepth);
        if (visible <= 0.0) discard;
        float deep = smoothstep(0.0, ${DEEP.toFixed(2)}, vDepth);

        vec3 n = normalize(vec3(
            0.08 * sin(vWorld.x * 6.0 + uTime * 2.0) + 0.05 * sin(vWorld.z * 9.0 - uTime * 3.0),
            1.0,
            0.08 * cos(vWorld.z * 7.0 + uTime * 2.5) + 0.05 * cos(vWorld.x * 8.0 - uTime * 1.7)));
        vec3 v = normalize(cameraPosition - vWorld);
        float fresnel = pow(1.0 - max(dot(n, v), 0.0), 3.0);
        float spec = pow(max(dot(n, normalize(uSunDir + v)), 0.0), 120.0);

        vec3 shallow = vec3(0.45, 0.72, 0.88);
        vec3 deepColor = vec3(0.04, 0.22, 0.45);
        vec3 color = mix(mix(shallow, deepColor, deep), vec3(0.75, 0.9, 1.0), fresnel * 0.6) + spec;
        float alpha = visible * mix(mix(0.35, 0.8, deep), 1.0, fresnel);
        gl_FragColor = vec4(color, alpha);
    }
`;

export class WaterSurface {
    /**
     * @param {THREE.Scene}  scene  scéna, do ktorej sa hladina pridá
     * @param {GroundState}  state  stav zeme (water, elevation, width, height, size)
     * @param {THREE.Vector3} sunPosition  poloha slnka (smer odlesku)
     */
    constructor(scene, state, sunPosition) {
        this.state = state;
        // Rovnaká mriežka ako terén (createGround) → vrchol i = bunka i.
        const geometry = new THREE.PlaneGeometry(state.size, state.size, state.width - 1, state.height - 1);
        geometry.rotateX(-Math.PI / 2);
        this.positions = geometry.attributes.position;
        this.positions.setUsage(THREE.DynamicDrawUsage);
        this.depths = new THREE.BufferAttribute(new Float32Array(this.positions.count), 1);
        this.depths.setUsage(THREE.DynamicDrawUsage);
        geometry.setAttribute('aDepth', this.depths);

        this.material = new THREE.ShaderMaterial({
            uniforms: {
                uTime: { value: 0 },
                uSunDir: { value: sunPosition.clone().normalize() },
            },
            vertexShader,
            fragmentShader,
            transparent: true,
            depthWrite: false, // priehľadná → nezakrýva častice a kvapky za sebou
        });
        this.mesh = new THREE.Mesh(geometry, this.material);
        this.mesh.frustumCulled = false; // výšky sa menia, obálka sa neprepočítava
        scene.add(this.mesh);
    }

    /**
     * Prenesie vodu zo stavu zeme na hladinu (volá sa v každom snímku).
     * Vstup: dt — krok času (s). Výstup: žiadny.
     */
    update(dt) {
        const { water, elevation } = this.state;
        const y = this.positions.array;
        const depth = this.depths.array;
        for (let i = 0; i < water.length; i++) {
            depth[i] = water[i];
            y[i * 3 + 1] = water[i] > 0
                ? elevation[i] + water[i] + ABOVE_GROUND
                : elevation[i] - BELOW_GROUND;
        }
        this.positions.needsUpdate = true;
        this.depths.needsUpdate = true;
        this.material.uniforms.uTime.value += dt;
    }
}
