-- supabase test db --stack qingshe-leaderboard-test; empty local project ONLY.
-- Apply ALL migrations, including 20261124000200_read_request_identity.sql.
begin;
set local request.jwt.claim.sub = '';
set local request.jwt.claims = '{}';
set local request.headers = '{}';
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
grant usage on schema extensions to anon, authenticated, service_role;
select no_plan();

do $$ begin
  if exists(select 1 from qingshe_private.leaderboard_entries) then
    raise exception 'Tests require an empty isolated leaderboard database; refusing to touch existing entries';
  end if;
end $$;

select ok(not (select submissions_enabled from qingshe_private.leaderboard_settings), 'migration defaults to writes disabled');
select is(jsonb_array_length(public.get_leaderboard()->'top10'), 0, 'new board is genuinely empty');
select is(public.get_leaderboard()->>'identity', 'unsubmitted', 'unidentified read creates no participant');
select is((select count(*) from qingshe_private.leaderboard_entries), 0::bigint, 'reading has no writes');
select is((select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'qingshe_private' and c.relkind = 'r' and c.relrowsecurity), 4::bigint, 'all four private tables have RLS');
select ok(not rolcanlogin and not rolsuper and not rolbypassrls, 'dedicated owner cannot log in or bypass non-owned RLS') from pg_roles where rolname = 'qingshe_leaderboard_owner';
select ok(not has_schema_privilege('anon', 'qingshe_private', 'USAGE'), 'anon cannot access private schema');
select ok(not has_schema_privilege('authenticated', 'qingshe_private', 'USAGE'), 'user cannot access private schema');
select ok(not has_schema_privilege('service_role', 'qingshe_private', 'USAGE'), 'service uses narrow RPC, not direct private tables');
select ok(not has_table_privilege(role_name, 'qingshe_private.leaderboard_entries', operation), role_name || ' lacks table ' || operation)
from unnest(array['anon','authenticated','service_role']) role_name cross join unnest(array['SELECT','INSERT','UPDATE','DELETE']) operation;
select ok(not has_function_privilege('anon', 'public.submit_score_internal(uuid,uuid,text,jsonb,text)', 'EXECUTE'), 'anon lacks write RPC');
select ok(not has_function_privilege('authenticated', 'public.submit_score_internal(uuid,uuid,text,jsonb,text)', 'EXECUTE'), 'user lacks write RPC');
select ok(has_function_privilege('service_role', 'public.submit_score_internal(uuid,uuid,text,jsonb,text)', 'EXECUTE'), 'server has write RPC');
select ok(prosecdef and proconfig @> array['search_path=""'], proname || ' has pinned empty search_path')
from pg_proc where oid in ('public.get_leaderboard()'::regprocedure, 'public.submit_score_internal(uuid,uuid,text,jsonb,text)'::regprocedure);

insert into auth.users (id, aud, role, is_anonymous, created_at, updated_at)
select ('10000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid, 'authenticated', 'authenticated', true, now(), now() from generate_series(1,20) i;
create function pg_temp.submit(i integer, receipt integer, score jsonb, nickname text default '同名小蛇') returns jsonb
language sql as $$
  select public.submit_score_internal(('10000000-0000-4000-8000-' || lpad(i::text,12,'0'))::uuid,
    ('20000000-0000-4000-8000-' || lpad(receipt::text,12,'0'))::uuid, 'classic-20-v1', score, nickname);
$$;
select is(pg_temp.submit(1,1,'0')->'error'->>'code', 'unavailable', 'disabled writes fail closed');
update qingshe_private.leaderboard_settings set submissions_enabled = true where singleton;

set local role anon;
select is(jsonb_array_length(public.get_leaderboard()->'top10'), 0, 'anon can read fixed board');
select throws_ok($$select * from qingshe_private.leaderboard_entries$$, '42501', null, 'anon cannot read bottom table');
select throws_ok($$select public.submit_score_internal('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','classic-20-v1','3','x')$$, '42501', null, 'anon cannot bypass Edge via RPC');
reset role;
set local role authenticated;
select throws_ok($$delete from qingshe_private.leaderboard_entries$$, '42501', null, 'user cannot delete scores');
select throws_ok($$update qingshe_private.leaderboard_entries set best_score = 397$$, '42501', null, 'user cannot change scores');
select throws_ok($$insert into qingshe_private.leaderboard_entries(user_id,ruleset,nickname,best_score) values ('10000000-0000-4000-8000-000000000001','classic-20-v1','x',397)$$, '42501', null, 'user cannot insert scores');
select throws_ok($$select public.submit_score_internal('10000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000001','classic-20-v1','3','x')$$, '42501', null, 'user cannot submit with someone else UID');
reset role;
set local role service_role;
select is(public.submit_score_internal('10000000-0000-4000-8000-000000000007','20000000-0000-4000-8000-000000000001','classic-20-v1','0','服务测试')->>'ok', 'true', 'service role actually executes write RPC');
reset role;

create temporary table first_result as select pg_temp.submit(1,1,'20') as data;
select is((select data->>'ok' from first_result), 'true', 'first score accepted');
select is(pg_temp.submit(1,1,'20'), (select data from first_result), 'exact retry replays same confirmation');
select is((select minute_count from qingshe_private.submission_rate_limits where user_id = '10000000-0000-4000-8000-000000000001'), 1, 'retry does not spend another new-submission slot');
select is(pg_temp.submit(1,1,'21')->'error'->>'code', 'submission_conflict', 'same id different payload conflicts');
select is(pg_temp.submit(1,2,'3','新昵称')->'result'->>'improved', 'false', 'lower score is acknowledged without changing best');
select is(pg_temp.submit(1,3,'20','另一昵称')->'result'->>'improved', 'false', 'tie does not improve');
select is((select nickname from qingshe_private.leaderboard_entries where user_id = '10000000-0000-4000-8000-000000000001'), '同名小蛇', 'low/tie retains nickname');
select is((select to_jsonb(achieved_at) from qingshe_private.leaderboard_entries where user_id = '10000000-0000-4000-8000-000000000001'), (select data->'result'->'remote_best'->'achieved_at' from first_result), 'low/tie retains time');
select is(pg_temp.submit(2,1,'20')->'result'->>'improved', 'true', 'same nickname and same submission id in another identity is independent');
select is((select count(*) from qingshe_private.leaderboard_entries where nickname = '同名小蛇'), 2::bigint, 'same names do not merge');
select is(pg_temp.submit(1,4,'397','满盘')->'result'->'remote_best'->>'score', '397', 'upper bound allowed');
select is(pg_temp.submit(3,1,'0')->'result'->'remote_best'->>'score', '0', 'zero is a score');
select is(pg_temp.submit(4,1,value)->'error'->>'code', 'invalid_payload', 'bad score rejected: ' || value::text)
from unnest(array['-1','398','0.5','"3"','null','true','1e30']::jsonb[]) value;
select is(public.submit_score_internal('10000000-0000-4000-8000-000000000004',gen_random_uuid(),'new-rules','0','x')->'error'->>'code', 'invalid_payload', 'unknown ruleset rejected');

select ok(qingshe_private.valid_nickname(nickname), 'valid Unicode: ' || nickname) from unnest(array['中文','<img>','é','👨‍👩‍👧‍👦',repeat('🐍',12)]) nickname;
select ok(not qingshe_private.valid_nickname(nickname), 'invalid nickname rejected') from unnest(array['',' ',repeat('🐍',13),E'a\n蛇',U&'a\202eb',U&'\200d',U&'\0301',U&'\00ad',U&'e\0301']) nickname;
select is(pg_temp.submit(4,2,'3',U&'a\202eb')->'error'->>'code', 'invalid_nickname', 'RPC independently rejects controls');

-- Six fresh requests in one UTC minute are allowed; the seventh must not mutate.
do $$ begin
  if extract(second from clock_timestamp()) > 55 then perform pg_sleep(6); end if;
end $$;
select is(pg_temp.submit(5,i,'1')->>'ok', 'true', 'limit request ' || i || ' accepted') from generate_series(1,6) i;
select is(pg_temp.submit(5,7,'397')->'error'->>'code', 'rate_limited', 'seventh rejected by database');
select ok((pg_temp.submit(5,7,'397')->'error'->>'retry_after')::integer between 1 and 60, 'retry-after reflects remaining fixed window');
select is((select best_score::integer from qingshe_private.leaderboard_entries where user_id = '10000000-0000-4000-8000-000000000005'), 1, 'rate limited score did not update');
update qingshe_private.submission_rate_limits set minute_bucket = minute_bucket-1, hour_count = 60 where user_id = '10000000-0000-4000-8000-000000000005';
select is(pg_temp.submit(5,8,'397')->'error'->>'code', 'rate_limited', 'hour limit also enforced');

update qingshe_private.leaderboard_entries set hidden = true, moderation_note = 'test private note' where user_id = '10000000-0000-4000-8000-000000000001';
select is(pg_temp.submit(1,1,'20')->'error'->>'code', 'participant_unavailable', 'hidden participant cannot replay old receipt');
select is(pg_temp.submit(1,5,'397')->'error'->>'code', 'participant_unavailable', 'hidden participant cannot resurface');

create function pg_temp.fail_receipt() returns trigger language plpgsql as $$ begin
  if new.user_id = '10000000-0000-4000-8000-000000000006' then raise exception 'test receipt failure'; end if;
  return new;
end $$;
create trigger test_receipt_failure before insert on qingshe_private.submission_receipts for each row execute function pg_temp.fail_receipt();
select throws_ok($$select pg_temp.submit(6,1,'397')$$, 'P0001', 'test receipt failure', 'receipt failure aborts entire write');
select is((select count(*) from qingshe_private.leaderboard_entries where user_id='10000000-0000-4000-8000-000000000006'),0::bigint,'failed receipt rolls back score');
select is((select count(*) from qingshe_private.submission_rate_limits where user_id='10000000-0000-4000-8000-000000000006'),0::bigint,'failed receipt rolls back rate counter');
drop trigger test_receipt_failure on qingshe_private.submission_receipts;

-- Ranking fixtures only; the empty-environment guard prevents touching real data.
delete from qingshe_private.leaderboard_entries where user_id in (select id from auth.users where id::text like '10000000-0000-4000-8000-%');
insert into qingshe_private.leaderboard_entries (id,user_id,ruleset,nickname,best_score,achieved_at)
select ('30000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid, ('10000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,
 'classic-20-v1','排名测试'||i,100-i,'2026-01-01T00:00:00Z' from generate_series(1,12) i;
select is(jsonb_array_length(public.get_leaderboard()->'top10'), 10, 'Top10 contains exactly ten');
set local request.jwt.claims = '{"sub":"10000000-0000-4000-8000-000000000011","role":"authenticated"}';
set local role authenticated;
select is(public.get_leaderboard()->'me'->>'rank', '11', 'server returns my rank outside Top10');
select is(public.get_leaderboard()->'me'->>'nickname', '排名测试11', 'me belongs to verified token UID');
select is(public.get_leaderboard()->>'identity', 'identified', 'known user identified');
select ok(not (public.get_leaderboard()::text ~ 'user_id|moderation|30000000|10000000'), 'public JSON excludes internal identifiers and moderation');
-- Request-context regression: read RPC must work without managed auth access.
-- Only the test administrator sets these claims, simulating verified PostgREST
-- context. This is not evidence of actual JWT signature verification.
set local request.jwt.claim.sub = '';
set local request.jwt.claims = '{"sub":"10000000-0000-4000-8000-000000000012","role":"authenticated"}';
set local request.headers = '{"x-user-id":"10000000-0000-4000-8000-000000000011"}';
select is(public.get_leaderboard()->'me'->>'rank', '12', 'changing verified identity changes me; arbitrary headers cannot override it');
set local request.jwt.claims = '{"role":"authenticated"}';
select is(public.get_leaderboard()->'me', 'null'::jsonb, 'missing subject never inherits previous participant');
select is(public.get_leaderboard()->>'identity', 'unsubmitted', 'missing subject is unsubmitted');
set local request.jwt.claims = '';
select is(public.get_leaderboard()->'me', 'null'::jsonb, 'empty request settings are safe after a transaction reset');
set local request.jwt.claims = '{"sub":""}';
select is(public.get_leaderboard()->'me', 'null'::jsonb, 'empty subject does not select a participant');
set local request.jwt.claim.sub = '10000000-0000-4000-8000-000000000011';
select is(public.get_leaderboard()->'me'->>'rank', '11', 'legacy verified subject remains supported');
set local request.jwt.claim.sub = '';
set local request.jwt.claims = '{"sub":"not-a-uuid"}';
select throws_ok($$select public.get_leaderboard()$$, '22P02', null, 'invalid subject fails closed');
set local request.jwt.claims = '{}';
set local request.headers = '{}';
reset role;
set local role anon;
select is(public.get_leaderboard()->'me', 'null'::jsonb, 'anonymous read of populated board has no personal record');
select is(jsonb_array_length(public.get_leaderboard()->'top10'), 10, 'anonymous read still returns real Top10');
reset role;
set local request.jwt.claims = '{}';
update qingshe_private.leaderboard_entries set best_score=100 where user_id in ('10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002');
select is(public.get_leaderboard()->'top10'->0->>'nickname','排名测试1','same score/time uses stable id');
update qingshe_private.leaderboard_entries set achieved_at='2025-01-01T00:00:00Z' where user_id='10000000-0000-4000-8000-000000000002';
select is(public.get_leaderboard()->'top10'->0->>'nickname','排名测试2','earlier achievement wins a tie');
update qingshe_private.leaderboard_entries set hidden=true where user_id='10000000-0000-4000-8000-000000000002';
select is(public.get_leaderboard()->'top10'->0->>'nickname','排名测试1','hidden entries leave public ordering');

-- A rank lookup fault preserves confirmed score with rank=null, never an invented rank.
create or replace function qingshe_private.rank_for(p_user_id uuid) returns bigint language plpgsql stable set search_path='' as $$ begin raise exception 'test rank failure'; end; $$;
select is(pg_temp.submit(20,1,'3')->'result'->'remote_best'->'rank', 'null'::jsonb, 'rank failure can still confirm stored score');
select is((select best_score::integer from qingshe_private.leaderboard_entries where user_id='10000000-0000-4000-8000-000000000020'),3,'score exists after rank failure');

select * from finish();
rollback;
