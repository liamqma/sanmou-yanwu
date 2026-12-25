import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { researchDir, DB_PATH } from './load.mjs';
import { FITTED_PATH } from './model.mjs';
import { isDate } from './cohorts.mjs';

const { values } = parseArgs({ options: { through: { type: 'string' }, check: { type: 'boolean' } } });
const { through } = values;
if (!isDate(through)) {
  throw new Error('Usage: node refit.mjs --through YYYY-MM-DD [--check]');
}
const source = researchDir();
const reports = path.join(source, 'reports');
const folders = fs.readdirSync(reports).filter((name) => /^\d{4}-\d{2}-\d{2}-/.test(name)
  && name.slice(0, 10) <= through && fs.existsSync(path.join(reports, name, 'details')));
if (!folders.length) throw new Error('No reports through the requested date');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yanwu-fit-'));
const sim = path.join(tmp, 'sim');
try {
  fs.mkdirSync(path.join(tmp, 'reports'));
  for (const name of folders) fs.symlinkSync(path.join(reports, name), path.join(tmp, 'reports', name), 'dir');
  fs.symlinkSync(path.join(source, 'tools'), path.join(tmp, 'tools'), 'dir');
  fs.mkdirSync(path.join(tmp, 'web/public'), { recursive: true });
  fs.symlinkSync(path.dirname(DB_PATH), path.join(tmp, 'web/public/game-data'), 'dir');
  fs.cpSync(path.dirname(fileURLToPath(import.meta.url)), sim, { recursive: true });
  for (const entry of ['fit.mjs', 'calibrate.mjs']) {
    execFileSync(process.execPath, [entry], { cwd: sim, env: { ...process.env, SGMDTX_RESEARCH: tmp }, stdio: 'inherit' });
  }
  const result = fs.readFileSync(path.join(sim, 'fitted.json'));
  const { trainedThrough, trainingSet, calibration } = JSON.parse(result);
  if (!trainingSet?.reports || !trainedThrough || trainedThrough > through) throw new Error('Training cutoff mismatch');
  if (calibration?.n !== trainingSet.reports) throw new Error('Fitting and calibration used different report counts');
  if (values.check) {
    if (!result.equals(fs.readFileSync(FITTED_PATH))) throw new Error('The checked-in model differs from this fit');
  } else {
    fs.writeFileSync(FITTED_PATH, result);
  }
  console.log(`${folders.length} report folder${folders.length === 1 ? '' : 's'}, ${trainingSet.reports} training report${trainingSet.reports === 1 ? '' : 's'}, last training date ${trainedThrough}`);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
