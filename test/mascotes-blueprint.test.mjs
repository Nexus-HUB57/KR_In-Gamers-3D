import {test} from 'node:test'; import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs'; import {dirname,join} from 'node:path'; import {fileURLToPath} from 'node:url';
const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const bp=JSON.parse(readFileSync(join(root,'assets/mascotes-guilda/blueprint.json'),'utf8'));
test('blueprint mascotes: rig/clipes/colisão/gates honestos',()=>{
 assert.equal(bp.export.format,'glb'); assert.equal(bp.export.unitMeters,1);
 assert.deepEqual(Object.keys(bp.species).sort(),['aguia_americana','gorila_costas_brancas','pastor_alemao']);
 for(const s of Object.values(bp.species)){assert.ok(s.bones.length>=25);assert.ok(s.clips.length>=8);assert.ok(s.collision.length>=2);
  for(const c of s.clips) assert.ok(c.markers.length>=1,c.name);}
 assert.equal(bp.gates.rigSkinAnimation,'not-yet-proved');
 assert.equal(bp.gates.cloudRelay,'not-proved');
 const doc=readFileSync(join(root,'docs/EVA_MISSAO_PHD_3D.md'),'utf8');
 assert.match(doc,/Zero Roblox/); assert.match(doc,/Não provado/);
});
