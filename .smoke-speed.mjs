// scratch: unit tests for Speed's clock and combo rules, plus a simulated run
// to prove the two together can't produce an endless game or a negative clock.
import {
  COMBO_EVERY, COMBO_MAX, SPEED_BONUS, SPEED_BONUS_FLOOR, SPEED_FLOOR, SPEED_START, SPEED_STEP, TICK,
  comboMultiplier, speedBonus, speedLimit, speedNext
} from './src/modules/vocab/games.js';

let failed = 0;
const ok = (cond, name) => { if (!cond) { failed++; console.log('FAIL  ' + name); } else console.log('ok    ' + name); };
const eq = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), `${name}  (${JSON.stringify(a)} vs ${JSON.stringify(b)})`);

// --- the allowance ---------------------------------------------------------
eq(speedLimit(0), SPEED_START, 'the first word gets the full allowance');
eq(speedLimit(1), SPEED_START - SPEED_STEP, 'and it tightens by a step per word');
eq(speedLimit(10), SPEED_START - 10 * SPEED_STEP, 'ten words in, ten steps tighter');
eq(speedLimit(1000), SPEED_FLOOR, 'but never past the floor');
ok(speedLimit(1000) > 2000, 'and the floor is still answerable');
for (let n = 1; n < 200; n++) ok(speedLimit(n) <= speedLimit(n - 1), `the allowance never widens (${n})`);

// --- time handed back ------------------------------------------------------
eq(speedNext(0, 1), Math.min(speedLimit(1), speedBonus(1)), 'answering on the buzzer still buys time');
eq(speedBonus(0), SPEED_BONUS, 'the first right answer is worth the full bonus');
ok(speedBonus(10) < speedBonus(0), 'and later ones are worth less');
eq(speedBonus(9999), SPEED_BONUS_FLOOR, 'down to a floor');
ok(SPEED_BONUS_FLOOR > 0, 'which is still worth having');
for (let n = 1; n < 200; n++) ok(speedBonus(n) <= speedBonus(n - 1), `the bonus never grows (${n})`);
ok(speedNext(3000, 1) > 3000, 'a right answer adds to what is left');
eq(speedNext(speedLimit(1), 1), speedLimit(1), 'a full clock stays full — time cannot be banked');
ok(speedNext(999999, 5) <= speedLimit(5), 'and is capped at the allowance however much is left');
ok(speedNext(-500, 3) >= 0, 'a negative clock cannot leak through');
for (let n = 0; n < 60; n++) {
  ok(speedNext(0, n) > 0, `a right answer always leaves something on the clock (${n})`);
  ok(speedNext(speedLimit(n), n + 1) <= speedLimit(n + 1), `never over the next allowance (${n})`);
}

// --- the combo -------------------------------------------------------------
eq(comboMultiplier(0), 1, 'no streak, no multiplier');
eq(comboMultiplier(1), 1, 'one right answer is not a combo');
eq(comboMultiplier(COMBO_EVERY), 2, 'three in a row doubles it');
eq(comboMultiplier(COMBO_EVERY * 2), 3, 'six trebles it');
eq(comboMultiplier(999), COMBO_MAX, 'and it caps');
eq(comboMultiplier(-5), 1, 'a nonsense streak is just no streak');
for (let n = 1; n < 100; n++) ok(comboMultiplier(n) >= comboMultiplier(n - 1), `the multiplier never falls mid-streak (${n})`);

// --- a whole run, played out -----------------------------------------------
// Answering perfectly must still end: the allowance has to shrink faster than
// a right answer can refill it, or Speed is not a game but a treadmill.
{
  const run = think => {
    let clock = speedLimit(0), cleared = 0, points = 0, streak = 0;
    while (cleared < 1000) {
      clock -= think;
      if (clock <= 0) break;
      cleared++; streak++;
      points += comboMultiplier(streak);
      clock = speedNext(clock, cleared);
      if (clock > speedLimit(cleared)) { failed++; console.log('FAIL  clock over the allowance at ' + cleared); }
    }
    return { cleared, points };
  };
  const quick = run(900);
  console.log(`      a 0.9s-per-answer player clears ${quick.cleared} words for ${quick.points} points`);
  ok(quick.cleared > 15, 'a quick player gets a run worth having');
  ok(quick.cleared < 200, 'but a perfect player still runs out — the ramp is not decoration');
  ok(quick.points > quick.cleared, 'and the combo makes the points outrun the words');
  const brisk = run(1600);
  console.log(`      a 1.6s-per-answer player clears ${brisk.cleared}`);
  ok(brisk.cleared < quick.cleared, 'thinking longer clears fewer');
  ok(brisk.cleared >= 3, 'but is not punished instantly');

  // a slow player runs out almost at once
  let slow = speedLimit(0), n = 0;
  while (n < 100) {
    slow -= 5000;
    if (slow <= 0) break;
    n++;
    slow = speedNext(slow, n);
  }
  ok(n <= 3, `a five-seconds-a-word player is out inside three words (${n})`);
  ok(n >= 1, 'but gets at least one');
}

// the clock can never go up on its own
{
  let clock = speedLimit(0);
  for (let t = 0; t < 100; t++) {
    const before = clock;
    clock = Math.max(0, clock - TICK);
    ok(clock <= before, `tick ${t} drains rather than fills`);
    if (clock === 0) break;
  }
  eq(clock, 0, 'left alone, the clock reaches exactly zero');
}

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
