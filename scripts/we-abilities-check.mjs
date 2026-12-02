// Proves the six Wood Elf abilities actually DO what they claim, in the real
// headless sim. Each block sets up a scenario, runs it, and measures the
// outcome — nothing here asserts "it did not crash".
//
//   node scripts/we-abilities-check.mjs
import { Game } from '../src/sim/game.js';
import { spawnUnit } from '../src/sim/entity.js';
import { stepCaster, updateAbilities, effectVal, isRooted, blindPct } from '../src/sim/abilities.js';
import { applyDamage, updateCombat } from '../src/sim/combat.js';
import { updateMovement } from '../src/sim/movement.js';
import { resolvedAbility } from '../src/ui/balance.js';
import { CONFIG } from '../src/config.js';

const DT = CONFIG.FIXED_DT;
const MID_Y = CONFIG.MAIN.y;
let failures = 0;
const check = (name, cond, detail = '') => {
  if (cond) console.log(`  ok    ${name}${detail ? ` — ${detail}` : ''}`);
  else { failures++; console.error(`  FAIL  ${name}${detail ? ` — ${detail}` : ''}`); }
};

// A caster that is allowed to cast one named ability, with the unlock gate off.
function arena(seed, aid) {
  const g = new Game({ seed });
  g.abilityUsable = () => true;
  return { g, stats: { caster: true, autoAttackBetween: true, abilities: [aid] } };
}
const castUntil = (g, caster, stats, done, maxTicks = 300) => {
  for (let i = 0; i < maxTicks && !done(); i++) { g.time += DT; stepCaster(g, caster, stats, DT, false); updateAbilities(g, DT); }
};

// ---------------------------------------------------- 1. Mantie de Frunze
console.log('Mantie de Frunze (scut cu rezervă)');
{
  const { g, stats } = arena(11, 'leafmantle');
  const driad = spawnUnit(g, 0, 'dasher', 600, MID_Y);
  driad.mana = 999; driad.abilityCd = {};
  const ally = spawnUnit(g, 0, 'grunt', 640, MID_Y);
  ally.hp = ally.maxHp * 0.5;
  castUntil(g, driad, stats, () => (ally.absorb || 0) > 0);
  const pool = ally.absorb || 0;
  check('scutul se pune pe aliatul rănit', pool > 0, `rezervă=${pool}`);

  // half the pool: HP must not move at all
  const hpBefore = ally.hp;
  applyDamage(g, ally, pool / 2, 'normal');
  check('damage sub rezervă nu atinge viața', ally.hp === hpBefore, `hp ${hpBefore.toFixed(0)} -> ${ally.hp.toFixed(0)}`);
  check('rezerva a scăzut', (ally.absorb || 0) < pool, `${pool} -> ${(ally.absorb || 0).toFixed(0)}`);

  // now overshoot it: the rest must land on HP
  applyDamage(g, ally, pool, 'normal');
  check('ce depășește rezerva trece la viață', ally.hp < hpBefore, `hp=${ally.hp.toFixed(0)}`);
  check('scutul s-a rupt', (ally.absorb || 0) === 0 && !ally.absorbUntil);
}

// ---------------------------------------------- 2. Binecuvântarea Crângului
console.log('Binecuvântarea Crângului (vindecare de grup)');
{
  const { g, stats } = arena(12, 'grovehealing');
  const driad = spawnUnit(g, 0, 'dasher', 600, MID_Y);
  driad.mana = 999; driad.abilityCd = {};
  const allies = [0, 1, 2, 3].map((i) => {
    const a = spawnUnit(g, 0, 'grunt', 620 + i * 25, MID_Y);
    a.hp = 1; // plenty of headroom, so the cap never clips the measurement
    return a;
  });
  const before = allies.map((a) => a.hp);
  castUntil(g, driad, stats, () => allies.some((a, i) => a.hp > before[i]));
  const healed = allies.filter((a, i) => a.hp > before[i]).length;
  const amt = resolvedAbility('grovehealing').params.amount;
  check('vindecă mai mulți aliați dintr-o dată', healed >= 4, `${healed}/4 vindecați`);
  const got = allies.map((a, i) => a.hp - before[i]);
  check('fiecare primește suma configurată', got.every((d) => Math.abs(d - amt) < 1), `+${got[0].toFixed(0)} fiecare (setat ${amt})`);
}

// --------------------------------------------------------- 3. Pas prin Umbre
console.log('Pas prin Umbre (invizibil, aleargă în spate)');
{
  const { g, stats } = arena(13, 'shadowrun');
  const assassin = spawnUnit(g, 0, 'crab', 900, MID_Y);
  assassin.mana = 999; assassin.abilityCd = {};
  for (let i = 0; i < 4; i++) spawnUnit(g, 1, 'grunt', 1000 + i * 40, MID_Y); // the enemy line
  const startX = assassin.x;
  castUntil(g, assassin, stats, () => (assassin.stealthUntil || 0) > g.time);
  check('devine invizibil', (assassin.stealthUntil || 0) > g.time);
  const depth = resolvedAbility('shadowrun').params.depth;
  // the phase walker holds until the cast frame ends, so the caster must keep stepping
  for (let i = 0; i < 400 && (assassin.phaseUntil || 0) > 0; i++) { g.time += DT; stepCaster(g, assassin, stats, DT, false); updateAbilities(g, DT); }
  const moved = assassin.x - startX;
  check('a trecut prin linie spre spate', moved > depth * 0.8, `s-a deplasat ${moved.toFixed(0)} din ${depth}`);
  check('nu mai e invizibil după ce ajunge', !((assassin.stealthUntil || 0) > g.time), `stealth până la ${(assassin.stealthUntil || 0).toFixed(1)}, acum ${g.time.toFixed(1)}`);
}

// ------------------------------------------------------------ 4. Salvă de Țepi
console.log('Salvă de Țepi (49 de țepi în 7 ținte)');
{
  const { g, stats } = arena(14, 'thornvolley');
  const caster = spawnUnit(g, 0, 'lancer', 900, MID_Y);
  caster.mana = 999; caster.abilityCd = {};
  for (let i = 0; i < 9; i++) spawnUnit(g, 1, 'grunt', 980 + (i % 3) * 30, MID_Y - 40 + (i % 3) * 40);
  const p = resolvedAbility('thornvolley').params;
  let thorns = 0;
  // count from the cast tick onward — the first thorn leaves immediately
  for (let i = 0; i < 300 && !caster.volley; i++) {
    g.time += DT; stepCaster(g, caster, stats, DT, false);
    const n = g.projectiles.length; updateAbilities(g, DT);
    thorns += Math.max(0, g.projectiles.length - n); g.projectiles.length = 0;
  }
  check('salva pornește', !!caster.volley, caster.volley ? `${caster.volley.ids.length} ținte alese` : '');
  const picked = caster.volley ? caster.volley.ids.length : 0;
  for (let i = 0; i < 900 && caster.volley; i++) {
    g.time += DT;
    const n = g.projectiles.length;
    updateAbilities(g, DT);
    thorns += Math.max(0, g.projectiles.length - n);
    g.projectiles.length = 0; // drain so the count stays readable
  }
  check('se împarte pe numărul de ținte setat', picked === p.targets, `${picked} (setat ${p.targets})`);
  check('trimite toți țepii configurați', thorns === p.targets * p.perTarget, `${thorns} țepi (setat ${p.targets}×${p.perTarget})`);
  check('salva se încheie singură', !caster.volley);
}

// --------------------------------------------------------- 5. Rădăcini Adânci
console.log('Rădăcini Adânci (se înfige, −60% damage, atrage atacurile)');
{
  const { g, stats } = arena(15, 'deeproots');
  const guard = spawnUnit(g, 0, 'bruiser', 1000, MID_Y);
  guard.mana = 999; guard.abilityCd = {};
  const bait = spawnUnit(g, 0, 'grunt', 1040, MID_Y);       // juicier, closer to the foe
  const foe = spawnUnit(g, 1, 'grunt', 1080, MID_Y);
  castUntil(g, guard, stats, () => isRooted(guard, g.time));
  check('se înfige în pământ', isRooted(guard, g.time));
  const p = resolvedAbility('deeproots').params;
  check('primește reducerea de damage', effectVal(guard, 'dmgReduce', g.time) === p.dmgReduce, `${effectVal(guard, 'dmgReduce', g.time)}%`);

  // it must not move while rooted
  const x0 = guard.x;
  for (let i = 0; i < 30; i++) { g.time += DT; updateMovement(g, DT); }
  check('nu se mai mișcă', Math.abs(guard.x - x0) < 0.01, `Δx=${(guard.x - x0).toFixed(3)}`);

  // and the enemy must switch onto it, even though the bait is closer
  for (let i = 0; i < 20; i++) { g.time += DT; updateCombat(g, DT); }
  check('inamicul îl ia pe el ca țintă', foe.targetId === guard.id, `țintă=${foe.targetId === guard.id ? 'gardianul' : foe.targetId === bait.id ? 'momeala' : 'nimic'}`);

  // measured damage reduction
  const hp0 = guard.hp;
  applyDamage(g, guard, 100, 'normal');
  const took = hp0 - guard.hp;
  const g2 = new Game({ seed: 16 });
  const plain = spawnUnit(g2, 0, 'bruiser', 1000, MID_Y);
  const hp1 = plain.hp;
  applyDamage(g2, plain, 100, 'normal');
  const tookPlain = hp1 - plain.hp;
  const cut = 100 - (took / tookPlain) * 100;
  check('încasează cu ~60% mai puțin', Math.abs(cut - p.dmgReduce) < 1, `${cut.toFixed(1)}% mai puțin`);
}

// ---------------------------------------------------------- 6. Pană de Noapte
console.log('Pană de Noapte (nor care orbește)');
{
  const { g, stats } = arena(17, 'nightfeather');
  const owl = spawnUnit(g, 0, 'wasp', 900, MID_Y);
  owl.mana = 999; owl.abilityCd = {};
  const foe = spawnUnit(g, 1, 'grunt', 1050, MID_Y);
  castUntil(g, owl, stats, () => g.fireZones.length > 0);
  const z = g.fireZones[0];
  check('norul se lasă pe câmp', !!z, z ? `rază ${z.radius}` : '');
  check('norul nu face damage, doar orbește', !!z && !z.dps && z.blind > 0, z ? `blind=${z.blind}%` : '');
  check('prinde și zburătorii', !!z && z.hitsAir === true);

  for (let i = 0; i < 20; i++) { g.time += DT; updateCombat(g, DT); }
  const p = resolvedAbility('nightfeather').params;
  check('inamicul din nor e orbit', blindPct(foe, g.time) === p.missPct, `${blindPct(foe, g.time)}% (setat ${p.missPct})`);

  // the miss rate over many swings must land near the configured percentage
  const g3 = new Game({ seed: 18 });
  const atk = spawnUnit(g3, 0, 'grunt', 1000, MID_Y);
  const vic = spawnUnit(g3, 1, 'grunt', 1020, MID_Y);
  // BOTH must survive the whole sample: the victim fights back, and an attacker
  // that dies halfway turns the measurement into noise.
  vic.hp = vic.maxHp = 1e9;
  atk.hp = atk.maxHp = 1e9;
  g3.fireZones.push({ x: atk.x, y: atk.y, radius: 300, dps: 0, blind: p.missPct, hitsAir: true, feather: true, until: 1e9, team: 1, dmgType: 'normal' });
  let swings = 0, misses = 0;
  for (let i = 0; i < 6000; i++) {
    g3.time += DT;
    updateCombat(g3, DT);
    // count ONLY the blinded attacker's swings: the victim fights back and is
    // not in the cloud, so its hits would halve the apparent miss rate.
    for (const ev of g3.drainEvents()) {
      if (ev.type === 'miss' && ev.team === atk.team) { misses++; swings++; }
      else if (ev.type === 'hit' && Math.abs(ev.x - vic.x) < 6 && Math.abs(ev.y - vic.y) < 6) swings++;
    }
  }
  const rate = swings ? (misses / swings) * 100 : 0;
  check('rata de ratare e aproape de cea setată', swings > 80 && Math.abs(rate - p.missPct) < 10, `${misses}/${swings} = ${rate.toFixed(1)}% (setat ${p.missPct}%)`);
}

// ------------------------------------------------------------- determinism
console.log('determinism (lockstep)');
{
  const runOnce = () => {
    const g = new Game({ seed: 99 });
    g.abilityUsable = () => true;
    const owl = spawnUnit(g, 0, 'wasp', 900, MID_Y);
    owl.mana = 999; owl.abilityCd = {};
    for (let i = 0; i < 6; i++) spawnUnit(g, 1, 'grunt', 1000 + i * 20, MID_Y);
    const stats = { caster: true, autoAttackBetween: true, abilities: ['nightfeather'] };
    let acc = '';
    for (let i = 0; i < 600; i++) { g.time += DT; stepCaster(g, owl, stats, DT, false); updateAbilities(g, DT); updateCombat(g, DT); g.drainEvents(); }
    for (const e of g.entities) acc += `${e.id}:${e.hp.toFixed(3)};`;
    return acc;
  };
  const a = runOnce(), b = runOnce();
  check('două rulări identice dau exact aceeași stare', a === b, a === b ? `${a.length} caractere identice` : 'DIVERGENȚĂ');
}

console.log(failures ? `\n${failures} verificare(ări) au picat` : '\ntoate verificările au trecut');
process.exit(failures ? 1 : 0);
