# MIDNIGHT MAX — Version 2.1 (Slipstream & Precision Dynamics)

> High-speed rain-soaked nocturnal highway near-miss racing in photorealistic 3D.

## Co je nového ve verzi 2.1

Verze 2.1 přináší výrazné vylepšení jízdního modelu, nové taktické mechaniky pro zkušené jezdce, čtvrtý end-game hypercar, živý 3D náhled garáže, 4pruhový proximity radar a důležité opravy chyb z verze 2.0:

### 🚀 1. Nové herní funkce a vylepšení (Features & UX)
- **Taktické brzdění (`S` / `↓`) s dynamickými brzdovými světly**:
  - Hráč může plynule přibrzdit až na kontrolovanou rychlost (~108 km/h) pro přesné načasování průjezdu hustým provozem.
  - Při brzdění se vozidlo realisticky nakloní dopředu (nose dive), rozžhaví brzdové kotouče, prudce zesílí jas zadních OLED světel a jejich odlesk na mokrém asfaltu a přiladí se zvuk motoru i pneumatik.
- **Aerodynamický Slipstream (Drafting) & Slingshot Boost**:
  - Jízda v závěsu za vozidlem ve stejném pruhu nabíjí ukazatel **SLIPSTREAM**, urychluje dobíjení nitra a mírně táhne vůz vpřed.
  - Vybočení do vedlejšího pruhu po nabití spustí **SLIPSTREAM SLINGSHOT** — okamžitý rychlostní impuls, +15 % nitra, smaragdový výfukový plamen, bonusové body a zvukový efekt.
- **Kompaktní 4pruhový Proximity Radar**:
  - Nový minimalistický radar v levém dolním rohu vykreslovaný přímo na `<canvas>` v 60Hz (nulová režie Reactu).
  - Zobrazuje okolní dopravu, blížící se mince a **oranžové výstražné šipky**, jakmile některé vozidlo zapne blinkr a chystá se změnit pruh.
- **Nový 4. hypercar `SPECTRE V12` & živý 3D náhled v garáži**:
  - **SPECTRE V12** (450 mincí, 422 km/h, 10/10 ovladatelnost) s unikátním Le Mans žraločí ploutví, canards a perkem **Slipstream Overcharge** (2× rychlejší nabíjení draftu a o 50 % delší Slingshot boost).
  - Najetím myší na libovolný vůz v titulní garáži se okamžitě zobrazí jeho reálný 3D model přímo na noční dálnici.
- **3D Kinetic Aegis štít & dobíjení každé 2 km**:
  - Titan Vulcan má nyní kolem karoserie poloprůhlednou Fresnelovu energetickou bariéru, která zmizí po pohlcení nárazu a každé 2 km (sudý checkpoint) se automaticky znovu dobije.
- **Charakteristický zvuk motoru pro každý vůz, Zone Transition bannery a dotyková tlačítka**:
  - Každý ze 4 hypercarů má vlastní ladění tónu motoru (`audio.ts`).
  - Při vjezdu do nového biomu se krátce zobrazí banner `ENTERING ...` a na dotykových zařízeních se automaticky objeví tlačítka `BRK` a `NOS`.

---

### 🛠️ 2. Opravy chyb (Bug Fixes)
- **Opravené klávesové zkratky v Pause a Game Over (`engine.ts`, `SettingsModal.tsx`, `LeaderboardModal.tsx`)**:
  - Ve verzi 2.0 blokovala kontrola `[role="dialog"]` klávesy `Esc`/`P` v pauze a `Space`/`Enter` na obrazovce Game Over, takže nefungovalo pokračování ani rychlý restart klávesnicí.
  - Nově jsou blokující overlaye označeny `data-modal-overlay="true"` a jejich `Escape` listener běží v capture fázi — pauza i rychlý restart klávesnicí nyní fungují bezchybně.
- **Živý stav Aegis štítu v HUD (`GameHud.tsx`, `types.ts`, `engine.ts`)**:
  - Štítek `AEGIS READY` / `AEGIS · 2KM RECHARGE` nyní věrně odráží skutečný stav `sim.shieldActive`.
- **Odstranění CSS `backdropFilter` nad WebGL plátnem (`SettingsModal.tsx`, `LeaderboardModal.tsx`)**:
  - Zajišťuje plynulé vykreslování i na slabších GPU a v softwarovém WebGL.
- **Odstranění čtení `localStorage` při 60Hz uvnitř herní smyčky (`engine.ts`)**:
  - Počet mincí a odemčených vozidel je cachován v paměti a synchronizován pouze při nákupu nebo konci jízdy.
- **Deterministický PRNG pro perk APEX GT-R (`simulation.ts`)**:
  - Nahrazeno `Math.random()` deterministickým `this.rand()` pro reprodukovatelné simulace a testy.
- **Bezpečné spawnování mincí mimo provoz (`simulation.ts`)**:
  - Mince se již nemohou objevit uvnitř jedoucích aut nebo kamionů.
- **Čistá optimalizace v `environment.ts` a `GameHud.tsx`**:
  - Znovu-využití jedné sdílené geometrie pro lana visutého mostu, oprava přepisování jasu vozovky při blesku a odstranění nepoužitého kódu.

---

## Spuštění verze 2.1

V kořenové složce repozitáře nainstalujte závislosti a spusťte vývojový server:
```bash
npm ci
npm run dev
```

Pro spuštění testů:
```bash
npm test
```

Pro vytvoření produkčního buildu:
```bash
npm run build
```
