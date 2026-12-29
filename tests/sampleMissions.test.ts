import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { exportMissionText, readMissionDocument } from '../src/missions/missionFiles';

const folder = new URL('../sample_missions/', import.meta.url);

test('every sample mission can be imported and uploaded', () => {
  const files = readdirSync(folder);
  assert.ok(files.length > 0);
  for (const file of files) {
    const missions = readMissionDocument(readFileSync(new URL(file, folder), 'utf8'));
    assert.ok(missions.length > 0, file);
    for (const mission of missions) assert.match(exportMissionText(mission), /^(LINE|ARC) /m, file);
  }
});
