-- Follow-up to the already applied 20261124000100 migration.
-- Hosted postgres cannot grant USAGE on managed auth to a custom role.
-- Read the same platform-verified request identity without accessing auth.
-- Run the WHOLE transaction in the isolated test project. No table data changes.
-- https://supabase.com/kb/troubleshooting/permission-errors-when-granting-custom-roles-access-to-the-auth-schema-9e32e7
begin;

-- This repair is for the empty, disabled phase-2 environment only.
do $$ begin
  if to_regprocedure('public.get_leaderboard()') is null then
    raise exception 'Initial leaderboard migration must already be applied';
  end if;
  if (select proowner from pg_catalog.pg_proc
      where oid = 'public.get_leaderboard()'::regprocedure)
      is distinct from 'qingshe_leaderboard_owner'::regrole then
    raise exception 'Unexpected read RPC owner; inspect before applying repair';
  end if;
  if exists(select 1 from qingshe_private.leaderboard_entries)
    or (select count(*) from qingshe_private.leaderboard_settings) <> 1
    or (select submissions_enabled from qingshe_private.leaderboard_settings where singleton)
      is distinct from false then
    raise exception 'Repair requires the empty, disabled isolated leaderboard';
  end if;
end $$;

-- CREATE OR REPLACE preserves the existing owner and EXECUTE grants.
-- These settings are populated by PostgREST after JWT verification; they are
-- NOT request body parameters, headers, localStorage or decoded client tokens.
create or replace function public.get_leaderboard() returns jsonb
language sql stable security definer set search_path = '' as $$
  with requester as materialized (
    select coalesce(
      nullif(pg_catalog.current_setting('request.jwt.claim.sub', true), ''),
      nullif((nullif(pg_catalog.current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'), '')
    )::uuid as user_id
  ), ranked as materialized (
    select user_id, nickname, best_score as score, achieved_at,
      row_number() over (order by best_score desc, achieved_at asc, id asc) as rank
    from qingshe_private.leaderboard_entries where ruleset = 'classic-20-v1' and not hidden
  ), mine as (
    select jsonb_build_object('nickname', nickname, 'score', score, 'rank', rank, 'achieved_at', achieved_at) as item
    from ranked where user_id = (select user_id from requester)
  )
  select jsonb_build_object(
    'top10', coalesce((select jsonb_agg(jsonb_build_object('nickname', nickname, 'score', score, 'rank', rank, 'achieved_at', achieved_at) order by rank) from ranked where rank <= 10), '[]'::jsonb),
    'me', (select item from mine),
    'identity', case when exists(select 1 from mine) then 'identified'
      when exists(select 1 from qingshe_private.leaderboard_entries where user_id = (select user_id from requester) and hidden) then 'unrecognized'
      else 'unsubmitted' end,
    'as_of', statement_timestamp()
  );
$$;

-- Execute the repaired SECURITY DEFINER function before committing. Any runtime
-- permission failure aborts the replacement; no partially applied repair.
do $$ declare result jsonb; begin
  result := public.get_leaderboard();
  if jsonb_array_length(result->'top10') is distinct from 0
    or result->'me' is distinct from 'null'::jsonb
    or result->>'identity' is distinct from 'unsubmitted' then
    raise exception 'Repaired read RPC did not return the expected empty board';
  end if;
end $$;

commit;
