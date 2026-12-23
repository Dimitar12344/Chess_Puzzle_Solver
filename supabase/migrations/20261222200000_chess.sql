-- Private until an API is added. Supabase owns auth.users.
create schema chess;
revoke all on schema chess from public, anon, authenticated;

create table chess.puzzles (
  id bigint generated always as identity primary key,
  fen text not null unique check (btrim(fen) <> ''),
  ladder_number integer unique check (ladder_number > 0),
  title text not null check (btrim(title) <> ''),
  difficulty numeric not null check (difficulty between 0 and 10 and mod(difficulty, 0.5) = 0),
  mate_in smallint check (mate_in > 0),
  gain_cp integer check (gain_cp > 0),
  check (num_nonnulls(mate_in, gain_cp) = 1)
);

create table chess.attempts (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  puzzle_id bigint not null references chess.puzzles(id),
  played_at timestamptz not null default now(),
  solved boolean not null,
  elapsed_ms integer check (elapsed_ms >= 0)
);
create index attempts_user_time on chess.attempts(user_id, played_at desc);
create index attempts_puzzle on chess.attempts(puzzle_id);

-- A completion can also come from the existing local list without an attempt log.
create table chess.completions (
  user_id uuid not null references auth.users(id) on delete cascade,
  puzzle_id bigint not null references chess.puzzles(id),
  recorded_at timestamptz not null default now(),
  primary key (user_id, puzzle_id)
);
create index completions_puzzle on chess.completions(puzzle_id);

alter table chess.puzzles enable row level security;
alter table chess.attempts enable row level security;
alter table chess.completions enable row level security;
revoke all on all tables in schema chess from public, anon, authenticated;
revoke all on all sequences in schema chess from public, anon, authenticated;
