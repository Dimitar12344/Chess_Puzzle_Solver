import { readFileSync, writeFileSync } from 'node:fs';
import { PUZZLES, rating } from '../src/ui/puzzles';

const quote = (s: string) => "'" + s.replaceAll("'", "''") + "'";
const rows = PUZZLES.map((p, index) =>
  '(' + [quote(p.fen), index + 1, quote(p.name), rating(p), p.mateIn ?? 'null', p.target ?? 'null'].join(', ') + ')'
);
if (!rows.length || new Set(PUZZLES.map(p => p.fen)).size !== rows.length) throw Error('Invalid puzzle catalog');

// Clear ranks before reordering. Retired FENs keep their IDs and player history.
const seed = `begin;
lock table chess.puzzles in share row exclusive mode;
update chess.puzzles set ladder_number = null where ladder_number is not null;
insert into chess.puzzles (fen, ladder_number, title, difficulty, mate_in, gain_cp) values
${rows.join(',\n')}
on conflict (fen) do update set
  ladder_number = excluded.ladder_number, title = excluded.title,
  difficulty = excluded.difficulty, mate_in = excluded.mate_in, gain_cp = excluded.gain_cp;
commit;
`;
const schema = readFileSync('supabase/migrations/20261222200000_chess.sql', 'utf8');
writeFileSync('supabase/seed.sql', seed);
writeFileSync('supabase/setup.sql', 'begin;\n' + schema + '\n' + seed.slice('begin;'.length));
console.log('Prepared database scripts for', rows.length, 'puzzles.');
