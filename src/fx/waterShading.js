/*
 * Program:  PG semestrálne zadanie — téma 9: AI a počítačová grafika
 * Modul:    fx/waterShading.js — spoločný vzhľad vody (GLSL)
 * Autor:    Vladyslav Krykun
 * Dátum:    11.12.2026
 * Verzia:   0.1 (V1)
 * Popis:    Jedna funkcia farby vody pre guľu aj hladinu na zemi, aby vyzerali ako tá istá voda:
 *           pohltenie svetla podľa hrúbky vody (plytká takmer bezfarebná, hlboká modrozelená),
 *           Fresnelov odraz farby oblohy a odlesk slnka.
 */

/**
 * GLSL funkcia waterShade(thickness, n, v, sunDir, skyColor) → vec4 (farba, priehľadnosť).
 *  - thickness — hrúbka vody, ktorou prechádza pohľad (jednotky scény),
 *  - n, v, sunDir — normála, smer ku kamere a smer k slnku (jednotkové, v rovnakých súradniciach),
 *  - skyColor — farba oblohy, ktorú voda zboku odráža.
 * Pohltenie: priepustnosť e^(−hrúbka · ABSORB); hlbšia voda = menej vidno dno, viac farby vody.
 * Fresnel (Schlickova aproximácia, F0 = 0,02 pre vodu): zhora takmer nič neodráža, zboku zrkadlí.
 * Vstup: žiadny. Výstup: reťazec s GLSL kódom (vložiť do fragment shadera pred main).
 */
export const waterShadeGLSL = /* glsl */ `
    vec4 waterShade(float thickness, vec3 n, vec3 v, vec3 sunDir, vec3 skyColor) {
        const vec3 BODY = vec3(0.06, 0.28, 0.34);        // farba hlbokej vody (modrozelená)
        const vec3 SHALLOW = vec3(0.62, 0.82, 0.84);     // tenká vrstva: len jemný nádych
        const float ABSORB = 3.0;                        // ako rýchlo voda „pohlcuje“ pohľad
        float body = 1.0 - exp(-thickness * ABSORB);      // 0 = priehľadná, → 1 = nevidno dno
        vec3 color = mix(SHALLOW, BODY, body);
        float cosV = max(dot(n, v), 0.0);
        float fresnel = 0.02 + 0.98 * pow(1.0 - cosV, 5.0);
        // Odlesk slnka; farba orezaná na 1 — inak by v lineárnom HDR obraze odlesk svietil ako
        // reflektor a bloom by ho ešte rozžiaril.
        float spec = pow(max(dot(n, normalize(sunDir + v)), 0.0), 200.0) * 0.6;
        color = min(mix(color, skyColor, fresnel) + spec, vec3(1.0));
        float alpha = clamp(max(body * 0.65, fresnel) + spec, 0.0, 1.0);
        return vec4(color, alpha);
    }
`;
