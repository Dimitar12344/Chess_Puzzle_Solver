import { TACTICS } from '../src/ui/generated-tactics';
import { verifyMaterial } from './verify-material';
import { solveTactic } from '../src/solver/tactics';

for (const { fen, target } of TACTICS) {
  if (!verifyMaterial(fen) || solveTactic(fen).gain !== target) throw Error('Unverified tactic: ' + fen);
}
console.log('Verified', TACTICS.length, 'material puzzles.');
