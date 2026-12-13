/*
 * Program:  PG semestrálne zadanie — téma 9: AI a počítačová grafika
 * Modul:    fx/puffs.js — materiál chumáčov (para, dym)
 * Autor:    Vladyslav Krykun
 * Dátum:    13.12.2026
 * Verzia:   0.1 (V3)
 * Popis:    Mäkké chumáče, ktoré počas života rastú a rozplývajú sa; každý má inú hustotu.
 *           Bežné (nie aditívne) miešanie → chumáč zakrýva, nesvieti. Farba a priehľadnosť sú
 *           parametre → ten istý shader pre bielu paru aj tmavý dym.
 */
import * as THREE from 'three';

const vertexShader = /* glsl */ `
    attribute float aSize;
    attribute float aLife;
    uniform float uPixelScale;
    uniform float uGrow;        // koľkokrát chumáč narastie za život
    varying float vLife;
    varying float vDensity;
    #include <fog_pars_vertex>

    void main() {
        vLife = aLife;
        // Hustota chumáča 0,2..0,8 — pseudonáhodne z čísla častice (bez ďalšieho atribútu).
        vDensity = mix(0.2, 0.8, fract(sin(float(gl_VertexID) * 12.9898) * 43758.5453));
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
        float grow = mix(0.6, 0.6 * uGrow, aLife);
        gl_PointSize = aLife >= 1.0 ? 0.0 : aSize * grow * uPixelScale / -mvPosition.z;
    }
`;

const fragmentShader = /* glsl */ `
    uniform vec3 uColor;        // lineárna farba (THREE.Color)
    uniform float uOpacity;
    varying float vLife;
    varying float vDensity;
    #include <fog_pars_fragment>

    void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float disc = 1.0 - smoothstep(0.2, 1.0, d);
        // Nábeh, potom pomalé rozplynutie.
        float alpha = uOpacity * vDensity * disc * smoothstep(0.0, 0.12, vLife) * pow(1.0 - vLife, 1.5);
        gl_FragColor = vec4(uColor, alpha);
        #include <fog_fragment>
    }
`;

/**
 * Materiál chumáčov.
 * Vstup: color — farba (THREE.Color, hex sa prevedie do lineárnej), opacity — najväčšia
 *        nepriehľadnosť, grow — rast za život. Výstup: THREE.ShaderMaterial.
 */
export function createPuffMaterial(color, opacity, grow) {
    return new THREE.ShaderMaterial({
        uniforms: {
            ...THREE.UniformsLib.fog,
            uPixelScale: { value: 1 },
            uColor: { value: new THREE.Color(color) },
            uOpacity: { value: opacity },
            uGrow: { value: grow },
        },
        vertexShader,
        fragmentShader,
        transparent: true,
        fog: true,
        depthWrite: false,
    });
}
