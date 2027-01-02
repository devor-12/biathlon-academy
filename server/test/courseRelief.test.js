import assert from 'node:assert/strict';
import { boundedCourseProfile, COURSE_ELEVATION_SCALE, MAX_COURSE_GRADE, MIN_COURSE_GRADE, BRIDGE_CLEARANCE } from '../../shared/courseProfile.js';
import { courseRelief } from '../../shared/courseRelief.js';
import { VENUE_LAYOUTS } from '../../shared/venues.js';
import { generateCourse } from '../engine/course.js';
import { createRng } from '../engine/rng.js';

function checkProfile(profile, lap) {
  assert(profile, 'un profil praticable existe');
  for (let i = 1; i < profile.distances.length; i++) {
    const a = profile.distances[i - 1], b = profile.distances[i];
    const grade = (profile.heightAt(b) - profile.heightAt(a)) / (b - a) / COURSE_ELEVATION_SCALE * 100;
    assert(grade <= MAX_COURSE_GRADE + 1e-5 && grade >= MIN_COURSE_GRADE - 1e-5,
      `pente géométrique hors limites : ${grade}`);
  }
  assert.equal(profile.heightAt(0), profile.heightAt(lap), 'boucle fermée en altitude');
}

// Une rampe proche du stade ne dispose pas de la longueur nécessaire pour un
// pont surélevé de 6,5 m : le passage inférieur doit réellement être abaissé.
const reserved = [[0, 150], [600, 700], [850, 1000]];
const bridge = { upper: 530, lower: 300, halfSpan: 20 };
const cut = boundedCourseProfile(1000, () => 0, [bridge], reserved);
checkProfile(cut, 1000);
assert(cut.heightAt(bridge.lower) < -0.1, 'passage bas creusé pour allonger les approches du pont');
assert(cut.heightAt(bridge.upper) - cut.heightAt(bridge.lower) >= BRIDGE_CLEARANCE - 1e-6);
for (const [a, b] of reserved) for (let d = a; d <= b; d++) assert.equal(cut.heightAt(d), 0, 'stade et zones neutres inchangés');

// Le relief lui-même doit être corrigé, même si le profil de départ dépassait
// largement 100 %. Une simple limitation du nombre affiché échouerait ici.
const cliff = (d) => d <= 150 || d >= 600 ? 0 : Math.max(0, 180 - Math.abs(d - 375) * 1.2);
const repaired = boundedCourseProfile(1000, cliff, [], reserved);
checkProfile(repaired, 1000);
assert(repaired.heightAt(375) < cliff(375) - 30, 'la falaise est réellement remodelée');
assert.equal(boundedCourseProfile(1000, () => 0, [{ upper: 50, lower: 900, halfSpan: 10 }], reserved), null,
  'un franchissement impossible est détecté sans boucle infinie');

// Sites réels, plusieurs reliefs et les cinq formats : inclure les anciens
// parcours en passant par le même calcul à la lecture que la course en direct.
let tested = 0;
for (let seed = 1; seed <= 12; seed++) for (const [venue, layout] of Object.entries(VENUE_LAYOUTS)) {
  for (const type of ['sprint', 'pursuit', 'mass', 'relay', 'individual']) {
    const course = generateCourse(createRng(seed), type, layout.kind, venue), relief = courseRelief(course);
    for (let d = 0; d < course.lapLen; d += 1) {
      const geometricGrade = (relief.heightAt(d + 0.25) - relief.heightAt(d)) / 0.25 / COURSE_ELEVATION_SCALE * 100;
      const grade = relief.gradeAt(d);
      assert(geometricGrade <= 25 + 1e-5 && geometricGrade >= -20 - 1e-5, `${venue}/${type}/${seed} : relief ${geometricGrade}`);
      assert(grade <= 25 + 1e-5 && grade >= -20 - 1e-5, `${venue}/${type}/${seed} : pente ${grade}`);
    }
    for (const bridge of relief.bridges) {
      const low = Math.max(...[-1, 0, 1].map((s) => relief.heightAt(bridge.lower + s * bridge.halfSpan)));
      const high = Math.min(...[-1, 0, 1].map((s) => relief.heightAt(bridge.upper + s * bridge.halfSpan)));
      assert(high - low >= BRIDGE_CLEARANCE - 1e-5, `${venue}/${type}/${seed} : dégagement du pont`);
    }
    assert(Math.abs(relief.heightAt(0) - relief.heightAt(course.lapLen)) < 1e-8);
    tested++;
  }
}
console.log(`✓ ${tested} parcours : montées ≤25 %, descentes ≥−20 %, ponts dégagés, stade préservé et relief réellement adapté`);
