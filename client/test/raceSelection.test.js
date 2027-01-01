import assert from 'node:assert/strict';
import * as THREE from 'three';
import { pickRaceAthlete, orderChronoBoard, moveRaceAthlete } from '../src/raceSelection.js';
const scene = new THREE.Scene();
const group = new THREE.Group(); group.userData.raceAthleteKey = 'a';
const body = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1), new THREE.MeshBasicMaterial());
group.add(body); scene.add(group);
const behind = group.clone(); behind.userData.raceAthleteKey = 'b'; behind.position.z = -3; scene.add(behind);
scene.updateMatrixWorld(true);
const ray = new THREE.Raycaster(new THREE.Vector3(0, 0, 5), new THREE.Vector3(0, 0, -1));
assert.equal(pickRaceAthlete(ray, [group, behind]), 'a');
body.visible = false;
assert.equal(pickRaceAthlete(ray, [group, behind]), 'b', 'ignorer le modèle masqué');
behind.visible = false;
assert.equal(pickRaceAthlete(ray, [group, behind]), null, 'ne pas sélectionner les groupes masqués');
ray.set(new THREE.Vector3(10, 0, 5), new THREE.Vector3(0, 0, -1));
assert.equal(pickRaceAthlete(ray, [group]), null);
console.log('✓ Sélection 3D : athlète au premier plan, modèles masqués et clic hors des athlètes');

const rows = [
  { key: 'c', rank: 1, meta: { startAt: 60, bib: 3 } },
  { key: 'b', rank: 2, meta: { startAt: 30, bib: 2 } },
  { key: 'a', rank: 3, meta: { startAt: 0, bib: 1 } },
];
const keys = (rows) => rows.map((row) => row.key);
assert.deepEqual(keys(orderChronoBoard(rows)), ['a', 'b', 'c']);
const newRanks = rows.map((r, i) => ({ ...r, rank: i + 2 }));
assert.deepEqual(keys(orderChronoBoard(newRanks)), ['a', 'b', 'c'], 'les pointages ne déplacent pas les lignes');
const custom = moveRaceAthlete(['a', 'b', 'c'], 'a', 'b');
assert.deepEqual(custom, ['b', 'a', 'c']);
assert.deepEqual(keys(orderChronoBoard(newRanks, custom)), custom, 'conserver le choix du joueur après une mise à jour');
assert.deepEqual(moveRaceAthlete(custom, 'a', 'b'), ['a', 'b', 'c'], 'remonter une ligne');
assert.deepEqual(keys(rows), ['c', 'b', 'a'], 'ne pas modifier les données du classement');
assert.deepEqual(keys(orderChronoBoard(rows.map((r) => ({ ...r, meta: { ...r.meta, startAt: 0 } })))), ['a', 'b', 'c'], 'départages au dossard');
console.log('✓ Chronos : ordre de départ stable, dossards et réorganisation manuelle conservée');
