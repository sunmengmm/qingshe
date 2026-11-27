-- Apply only to a newly created, explicitly selected isolated environment first.
-- No DROP/reset, no changes to existing game data, and writes start DISABLED.
begin;

create role qingshe_leaderboard_owner nologin noinherit;
grant qingshe_leaderboard_owner to postgres;
create schema qingshe_private authorization qingshe_leaderboard_owner;
revoke all on schema qingshe_private from public, anon, authenticated, service_role;
grant usage on schema auth to qingshe_leaderboard_owner;
grant execute on function auth.uid() to qingshe_leaderboard_owner;
grant usage, create on schema public to qingshe_leaderboard_owner;

-- The codepoint sets below are generated from ECMAScript Unicode 17 properties.
-- No locale-dependent PostgreSQL character classes are used. See tests/unicode.unit.mjs.
create function qingshe_private.valid_nickname(value text) returns boolean
language plpgsql immutable strict set search_path = '' as $$
declare
  point integer;
  visible boolean := false;
  forbidden constant int4multirange := '{[0,32),[127,160),[173,174),[1536,1542),[1564,1565),[1757,1758),[1807,1808),[2192,2194),[2274,2275),[6158,6159),[8203,8205),[8206,8208),[8232,8239),[8288,8293),[8294,8304),[55296,57344),[65279,65280),[65529,65532),[69821,69822),[69837,69838),[78896,78912),[113824,113828),[119155,119163),[917505,917506),[917536,917632)}';
  printable constant int4multirange := '{[33,127),[161,173),[174,768),[880,888),[890,896),[900,907),[908,909),[910,930),[931,1155),[1162,1328),[1329,1367),[1369,1419),[1421,1424),[1470,1471),[1472,1473),[1475,1476),[1478,1479),[1488,1515),[1519,1525),[1542,1552),[1563,1564),[1565,1611),[1632,1648),[1649,1750),[1758,1759),[1765,1767),[1769,1770),[1774,1806),[1808,1809),[1810,1840),[1869,1958),[1969,1970),[1984,2027),[2036,2043),[2046,2070),[2074,2075),[2084,2085),[2088,2089),[2096,2111),[2112,2137),[2142,2143),[2144,2155),[2160,2192),[2208,2250),[2308,2362),[2365,2366),[2384,2385),[2392,2402),[2404,2433),[2437,2445),[2447,2449),[2451,2473),[2474,2481),[2482,2483),[2486,2490),[2493,2494),[2510,2511),[2524,2526),[2527,2530),[2534,2558),[2565,2571),[2575,2577),[2579,2601),[2602,2609),[2610,2612),[2613,2615),[2616,2618),[2649,2653),[2654,2655),[2662,2672),[2674,2677),[2678,2679),[2693,2702),[2703,2706),[2707,2729),[2730,2737),[2738,2740),[2741,2746),[2749,2750),[2768,2769),[2784,2786),[2790,2802),[2809,2810),[2821,2829),[2831,2833),[2835,2857),[2858,2865),[2866,2868),[2869,2874),[2877,2878),[2908,2910),[2911,2914),[2918,2936),[2947,2948),[2949,2955),[2958,2961),[2962,2966),[2969,2971),[2972,2973),[2974,2976),[2979,2981),[2984,2987),[2990,3002),[3024,3025),[3046,3067),[3077,3085),[3086,3089),[3090,3113),[3114,3130),[3133,3134),[3160,3163),[3164,3166),[3168,3170),[3174,3184),[3191,3201),[3204,3213),[3214,3217),[3218,3241),[3242,3252),[3253,3258),[3261,3262),[3292,3295),[3296,3298),[3302,3312),[3313,3315),[3332,3341),[3342,3345),[3346,3387),[3389,3390),[3406,3408),[3412,3415),[3416,3426),[3430,3456),[3461,3479),[3482,3506),[3507,3516),[3517,3518),[3520,3527),[3558,3568),[3572,3573),[3585,3633),[3634,3636),[3647,3655),[3663,3676),[3713,3715),[3716,3717),[3718,3723),[3724,3748),[3749,3750),[3751,3761),[3762,3764),[3773,3774),[3776,3781),[3782,3783),[3792,3802),[3804,3808),[3840,3864),[3866,3893),[3894,3895),[3896,3897),[3898,3902),[3904,3912),[3913,3949),[3973,3974),[3976,3981),[4030,4038),[4039,4045),[4046,4059),[4096,4139),[4159,4182),[4186,4190),[4193,4194),[4197,4199),[4206,4209),[4213,4226),[4238,4239),[4240,4250),[4254,4294),[4295,4296),[4301,4302),[4304,4681),[4682,4686),[4688,4695),[4696,4697),[4698,4702),[4704,4745),[4746,4750),[4752,4785),[4786,4790),[4792,4799),[4800,4801),[4802,4806),[4808,4823),[4824,4881),[4882,4886),[4888,4955),[4960,4989),[4992,5018),[5024,5110),[5112,5118),[5120,5760),[5761,5789),[5792,5881),[5888,5906),[5919,5938),[5941,5943),[5952,5970),[5984,5997),[5998,6001),[6016,6068),[6100,6109),[6112,6122),[6128,6138),[6144,6155),[6160,6170),[6176,6265),[6272,6277),[6279,6313),[6314,6315),[6320,6390),[6400,6431),[6464,6465),[6468,6510),[6512,6517),[6528,6572),[6576,6602),[6608,6619),[6622,6679),[6686,6741),[6784,6794),[6800,6810),[6816,6830),[6917,6964),[6981,6989),[6990,7019),[7028,7040),[7043,7073),[7086,7142),[7164,7204),[7227,7242),[7245,7307),[7312,7355),[7357,7368),[7379,7380),[7401,7405),[7406,7412),[7413,7415),[7418,7419),[7424,7616),[7680,7958),[7960,7966),[7968,8006),[8008,8014),[8016,8024),[8025,8026),[8027,8028),[8029,8030),[8031,8062),[8064,8117),[8118,8133),[8134,8148),[8150,8156),[8157,8176),[8178,8181),[8182,8191),[8208,8232),[8240,8287),[8304,8306),[8308,8335),[8336,8349),[8352,8386),[8448,8588),[8592,9258),[9280,9291),[9312,11124),[11126,11503),[11506,11508),[11513,11558),[11559,11560),[11565,11566),[11568,11624),[11631,11633),[11648,11671),[11680,11687),[11688,11695),[11696,11703),[11704,11711),[11712,11719),[11720,11727),[11728,11735),[11736,11743),[11776,11870),[11904,11930),[11931,12020),[12032,12246),[12272,12288),[12289,12330),[12336,12352),[12353,12439),[12443,12544),[12549,12592),[12593,12687),[12688,12774),[12783,12831),[12832,42125),[42128,42183),[42192,42540),[42560,42607),[42611,42612),[42622,42654),[42656,42736),[42738,42744),[42752,42973),[42993,43010),[43011,43014),[43015,43019),[43020,43043),[43048,43052),[43056,43066),[43072,43128),[43138,43188),[43214,43226),[43250,43263),[43264,43302),[43310,43335),[43359,43389),[43396,43443),[43457,43470),[43471,43482),[43486,43493),[43494,43519),[43520,43561),[43584,43587),[43588,43596),[43600,43610),[43612,43643),[43646,43696),[43697,43698),[43701,43703),[43705,43710),[43712,43713),[43714,43715),[43739,43755),[43760,43765),[43777,43783),[43785,43791),[43793,43799),[43808,43815),[43816,43823),[43824,43884),[43888,44003),[44011,44012),[44016,44026),[44032,55204),[55216,55239),[55243,55292),[63744,64110),[64112,64218),[64256,64263),[64275,64280),[64285,64286),[64287,64311),[64312,64317),[64318,64319),[64320,64322),[64323,64325),[64326,64976),[65008,65024),[65040,65050),[65072,65107),[65108,65127),[65128,65132),[65136,65141),[65142,65277),[65281,65471),[65474,65480),[65482,65488),[65490,65496),[65498,65501),[65504,65511),[65512,65519),[65532,65534),[65536,65548),[65549,65575),[65576,65595),[65596,65598),[65599,65614),[65616,65630),[65664,65787),[65792,65795),[65799,65844),[65847,65935),[65936,65949),[65952,65953),[66000,66045),[66176,66205),[66208,66257),[66273,66300),[66304,66340),[66349,66379),[66384,66422),[66432,66462),[66463,66500),[66504,66518),[66560,66718),[66720,66730),[66736,66772),[66776,66812),[66816,66856),[66864,66916),[66927,66939),[66940,66955),[66956,66963),[66964,66966),[66967,66978),[66979,66994),[66995,67002),[67003,67005),[67008,67060),[67072,67383),[67392,67414),[67424,67432),[67456,67462),[67463,67505),[67506,67515),[67584,67590),[67592,67593),[67594,67638),[67639,67641),[67644,67645),[67647,67670),[67671,67743),[67751,67760),[67808,67827),[67828,67830),[67835,67868),[67871,67898),[67903,67930),[67968,68024),[68028,68048),[68050,68097),[68112,68116),[68117,68120),[68121,68150),[68160,68169),[68176,68185),[68192,68256),[68288,68325),[68331,68343),[68352,68406),[68409,68438),[68440,68467),[68472,68498),[68505,68509),[68521,68528),[68608,68681),[68736,68787),[68800,68851),[68858,68900),[68912,68922),[68928,68966),[68974,68998),[69006,69008),[69216,69247),[69248,69290),[69293,69294),[69296,69298),[69314,69320),[69328,69337),[69376,69416),[69424,69446),[69457,69466),[69488,69506),[69510,69514),[69552,69580),[69600,69623),[69635,69688),[69703,69710),[69714,69744),[69745,69747),[69749,69750),[69763,69808),[69819,69821),[69822,69826),[69840,69865),[69872,69882),[69891,69927),[69942,69957),[69959,69960),[69968,70003),[70004,70007),[70019,70067),[70081,70089),[70093,70094),[70096,70112),[70113,70133),[70144,70162),[70163,70188),[70200,70206),[70207,70209),[70272,70279),[70280,70281),[70282,70286),[70287,70302),[70303,70314),[70320,70367),[70384,70394),[70405,70413),[70415,70417),[70419,70441),[70442,70449),[70450,70452),[70453,70458),[70461,70462),[70480,70481),[70493,70498),[70528,70538),[70539,70540),[70542,70543),[70544,70582),[70583,70584),[70609,70610),[70611,70614),[70615,70617),[70656,70709),[70727,70748),[70749,70750),[70751,70754),[70784,70832),[70852,70856),[70864,70874),[71040,71087),[71105,71132),[71168,71216),[71233,71237),[71248,71258),[71264,71277),[71296,71339),[71352,71354),[71360,71370),[71376,71396),[71424,71451),[71472,71495),[71680,71724),[71739,71740),[71840,71923),[71935,71943),[71945,71946),[71948,71956),[71957,71959),[71960,71984),[71999,72000),[72001,72002),[72004,72007),[72016,72026),[72096,72104),[72106,72145),[72161,72164),[72192,72193),[72203,72243),[72250,72251),[72255,72263),[72272,72273),[72284,72330),[72346,72355),[72368,72441),[72448,72458),[72640,72674),[72688,72698),[72704,72713),[72714,72751),[72768,72774),[72784,72813),[72816,72848),[72960,72967),[72968,72970),[72971,73009),[73030,73031),[73040,73050),[73056,73062),[73063,73065),[73066,73098),[73112,73113),[73120,73130),[73136,73180),[73184,73194),[73440,73459),[73463,73465),[73474,73475),[73476,73489),[73490,73524),[73539,73562),[73648,73649),[73664,73714),[73727,74650),[74752,74863),[74864,74869),[74880,75076),[77712,77811),[77824,78896),[78913,78919),[78944,82939),[82944,83527),[90368,90398),[90416,90426),[92160,92729),[92736,92767),[92768,92778),[92782,92863),[92864,92874),[92880,92910),[92917,92918),[92928,92976),[92983,92998),[93008,93018),[93019,93026),[93027,93048),[93053,93072),[93504,93562),[93760,93851),[93856,93881),[93883,93908),[93952,94027),[94032,94033),[94099,94112),[94176,94180),[94194,94199),[94208,101590),[101631,101663),[101760,101875),[110576,110580),[110581,110588),[110589,110591),[110592,110883),[110898,110899),[110928,110931),[110933,110934),[110948,110952),[110960,111356),[113664,113771),[113776,113789),[113792,113801),[113808,113818),[113820,113821),[113823,113824),[117760,118013),[118016,118452),[118458,118481),[118496,118513),[118608,118724),[118784,119030),[119040,119079),[119081,119141),[119146,119149),[119171,119173),[119180,119210),[119214,119275),[119296,119362),[119365,119366),[119488,119508),[119520,119540),[119552,119639),[119648,119673),[119808,119893),[119894,119965),[119966,119968),[119970,119971),[119973,119975),[119977,119981),[119982,119994),[119995,119996),[119997,120004),[120005,120070),[120071,120075),[120077,120085),[120086,120093),[120094,120122),[120123,120127),[120128,120133),[120134,120135),[120138,120145),[120146,120486),[120488,120780),[120782,121344),[121399,121403),[121453,121461),[121462,121476),[121477,121484),[122624,122655),[122661,122667),[122928,122990),[123136,123181),[123191,123198),[123200,123210),[123214,123216),[123536,123566),[123584,123628),[123632,123642),[123647,123648),[124112,124140),[124144,124154),[124368,124398),[124400,124411),[124415,124416),[124608,124639),[124640,124643),[124644,124646),[124647,124654),[124656,124661),[124670,124672),[124896,124903),[124904,124908),[124909,124911),[124912,124927),[124928,125125),[125127,125136),[125184,125252),[125259,125260),[125264,125274),[125278,125280),[126065,126133),[126209,126270),[126464,126468),[126469,126496),[126497,126499),[126500,126501),[126503,126504),[126505,126515),[126516,126520),[126521,126522),[126523,126524),[126530,126531),[126535,126536),[126537,126538),[126539,126540),[126541,126544),[126545,126547),[126548,126549),[126551,126552),[126553,126554),[126555,126556),[126557,126558),[126559,126560),[126561,126563),[126564,126565),[126567,126571),[126572,126579),[126580,126584),[126585,126589),[126590,126591),[126592,126602),[126603,126620),[126625,126628),[126629,126634),[126635,126652),[126704,126706),[126976,127020),[127024,127124),[127136,127151),[127153,127168),[127169,127184),[127185,127222),[127232,127406),[127462,127491),[127504,127548),[127552,127561),[127568,127570),[127584,127590),[127744,128729),[128732,128749),[128752,128765),[128768,128986),[128992,129004),[129008,129009),[129024,129036),[129040,129096),[129104,129114),[129120,129160),[129168,129198),[129200,129212),[129216,129218),[129232,129241),[129280,129624),[129632,129646),[129648,129661),[129664,129675),[129678,129735),[129736,129737),[129741,129757),[129759,129771),[129775,129785),[129792,129939),[129940,130043),[131072,173792),[173824,178206),[178208,183982),[183984,191457),[191472,192094),[194560,195102),[196608,201547),[201552,210042)}';
  whitespace constant int4multirange := '{[9,14),[32,33),[160,161),[5760,5761),[8192,8203),[8232,8234),[8239,8240),[8287,8288),[12288,12289),[65279,65280)}';
begin
  if char_length(value) not between 1 and 12 or not (value is nfc normalized) then return false; end if;
  if ascii(left(value, 1)) <@ whitespace or ascii(right(value, 1)) <@ whitespace then return false; end if;
  for i in 1..char_length(value) loop
    point := ascii(substr(value, i, 1));
    if point <@ forbidden then return false; end if;
    visible := visible or point <@ printable;
  end loop;
  return visible;
end;
$$;
alter function qingshe_private.valid_nickname(text) owner to qingshe_leaderboard_owner;

create table qingshe_private.leaderboard_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  ruleset text not null check (ruleset = 'classic-20-v1'),
  nickname text not null check (qingshe_private.valid_nickname(nickname)),
  best_score smallint not null check (best_score between 0 and 397),
  achieved_at timestamptz not null default clock_timestamp(),
  created_at timestamptz not null default clock_timestamp(),
  hidden boolean not null default false,
  moderation_note text,
  moderated_at timestamptz,
  unique (user_id, ruleset)
);
create index leaderboard_rank_idx on qingshe_private.leaderboard_entries
  (ruleset, best_score desc, achieved_at asc, id asc) where not hidden;

create table qingshe_private.submission_receipts (
  user_id uuid not null references auth.users(id) on delete cascade,
  submission_id uuid not null,
  payload_hash bytea not null,
  confirmation jsonb not null,
  expires_at timestamptz not null,
  primary key (user_id, submission_id)
);
create index submission_receipts_expiry_idx on qingshe_private.submission_receipts (expires_at);

create table qingshe_private.submission_rate_limits (
  user_id uuid primary key references auth.users(id) on delete cascade,
  minute_bucket bigint not null,
  minute_count integer not null check (minute_count between 0 and 6),
  hour_bucket bigint not null,
  hour_count integer not null check (hour_count between 0 and 60),
  updated_at timestamptz not null
);
create table qingshe_private.leaderboard_settings (
  singleton boolean primary key default true check (singleton),
  submissions_enabled boolean not null default false
);
insert into qingshe_private.leaderboard_settings (singleton) values (true);

alter table qingshe_private.leaderboard_entries owner to qingshe_leaderboard_owner;
alter table qingshe_private.submission_receipts owner to qingshe_leaderboard_owner;
alter table qingshe_private.submission_rate_limits owner to qingshe_leaderboard_owner;
alter table qingshe_private.leaderboard_settings owner to qingshe_leaderboard_owner;
alter table qingshe_private.leaderboard_entries enable row level security;
alter table qingshe_private.submission_receipts enable row level security;
alter table qingshe_private.submission_rate_limits enable row level security;
alter table qingshe_private.leaderboard_settings enable row level security;
-- There are deliberately NO client RLS policies. Access is via the two narrow RPCs.
-- The dedicated NOLOGIN table/function owner bypasses owner RLS, not a public user.
revoke all on all tables in schema qingshe_private from public, anon, authenticated, service_role;
revoke all on all sequences in schema qingshe_private from public, anon, authenticated, service_role;

create function public.get_leaderboard() returns jsonb
language sql stable security definer set search_path = '' as $$
  with ranked as materialized (
    select user_id, nickname, best_score as score, achieved_at,
      row_number() over (order by best_score desc, achieved_at asc, id asc) as rank
    from qingshe_private.leaderboard_entries where ruleset = 'classic-20-v1' and not hidden
  ), mine as (
    select jsonb_build_object('nickname', nickname, 'score', score, 'rank', rank, 'achieved_at', achieved_at) as item
    from ranked where user_id = auth.uid()
  )
  select jsonb_build_object(
    'top10', coalesce((select jsonb_agg(jsonb_build_object('nickname', nickname, 'score', score, 'rank', rank, 'achieved_at', achieved_at) order by rank) from ranked where rank <= 10), '[]'::jsonb),
    'me', (select item from mine),
    'identity', case when exists(select 1 from mine) then 'identified'
      when exists(select 1 from qingshe_private.leaderboard_entries where user_id = auth.uid() and hidden) then 'unrecognized'
      else 'unsubmitted' end,
    'as_of', statement_timestamp()
  );
$$;
alter function public.get_leaderboard() owner to qingshe_leaderboard_owner;
revoke all on function public.get_leaderboard() from public, anon, authenticated, service_role;
grant execute on function public.get_leaderboard() to anon, authenticated;

create function qingshe_private.rank_for(p_user_id uuid) returns bigint
language sql stable set search_path = '' as $$
  select rank from (
    select user_id, row_number() over (order by best_score desc, achieved_at asc, id asc) as rank
    from qingshe_private.leaderboard_entries where ruleset = 'classic-20-v1' and not hidden
  ) ranked where user_id = p_user_id;
$$;
alter function qingshe_private.rank_for(uuid) owner to qingshe_leaderboard_owner;

-- p_user_id is server-only: only service_role may execute, and Edge derives it
-- from Auth's validated user response. A client JWT cannot call this function.
create function public.submit_score_internal(
  p_user_id uuid, p_submission_id uuid, p_ruleset text, p_score jsonb, p_nickname text
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  score_value numeric;
  v_now timestamptz;
  minute_now bigint;
  hour_now bigint;
  v_hash bytea;
  v_receipt qingshe_private.submission_receipts%rowtype;
  v_limit qingshe_private.submission_rate_limits%rowtype;
  v_entry qingshe_private.leaderboard_entries%rowtype;
  v_improved boolean := false;
  v_rank bigint;
  v_result jsonb;
  retry_seconds integer;
begin
  if p_user_id is null or p_submission_id is null or p_ruleset is distinct from 'classic-20-v1'
    or jsonb_typeof(p_score) is distinct from 'number' then
    return jsonb_build_object('ok', false, 'error', jsonb_build_object('code', 'invalid_payload'));
  end if;
  score_value := p_score::text::numeric;
  if score_value < 0 or score_value > 397 or score_value <> trunc(score_value) then
    return jsonb_build_object('ok', false, 'error', jsonb_build_object('code', 'invalid_payload'));
  end if;
  if p_nickname is null or not qingshe_private.valid_nickname(p_nickname) then
    return jsonb_build_object('ok', false, 'error', jsonb_build_object('code', 'invalid_nickname'));
  end if;
  if not coalesce((select submissions_enabled from qingshe_private.leaderboard_settings where singleton), false) then
    return jsonb_build_object('ok', false, 'error', jsonb_build_object('code', 'unavailable'));
  end if;
  -- All submissions for a UID serialize, including its first row and duplicate IDs.
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 71337));
  v_now := clock_timestamp();
  select * into v_entry from qingshe_private.leaderboard_entries where user_id = p_user_id and ruleset = p_ruleset for update;
  if v_entry.hidden then
    return jsonb_build_object('ok', false, 'error', jsonb_build_object('code', 'participant_unavailable'));
  end if;
  v_hash := sha256(convert_to(jsonb_build_object('ruleset', p_ruleset, 'score', score_value::integer, 'nickname', p_nickname)::text, 'UTF8'));
  select * into v_receipt from qingshe_private.submission_receipts where user_id = p_user_id and submission_id = p_submission_id;
  if found and v_receipt.expires_at > v_now then
    if v_receipt.payload_hash <> v_hash then
      return jsonb_build_object('ok', false, 'error', jsonb_build_object('code', 'submission_conflict'));
    end if;
    return jsonb_build_object('ok', true, 'result', v_receipt.confirmation);
  end if;
  minute_now := floor(extract(epoch from v_now) / 60)::bigint;
  hour_now := floor(extract(epoch from v_now) / 3600)::bigint;
  insert into qingshe_private.submission_rate_limits values (p_user_id, minute_now, 0, hour_now, 0, v_now) on conflict (user_id) do nothing;
  select * into v_limit from qingshe_private.submission_rate_limits where user_id = p_user_id for update;
  if v_limit.minute_bucket <> minute_now then v_limit.minute_count := 0; end if;
  if v_limit.hour_bucket <> hour_now then v_limit.hour_count := 0; end if;
  retry_seconds := 0;
  if v_limit.minute_count >= 6 then retry_seconds := ceil((minute_now + 1) * 60 - extract(epoch from v_now))::integer; end if;
  if v_limit.hour_count >= 60 then retry_seconds := greatest(retry_seconds, ceil((hour_now + 1) * 3600 - extract(epoch from v_now))::integer); end if;
  if retry_seconds > 0 then
    return jsonb_build_object('ok', false, 'error', jsonb_build_object('code', 'rate_limited', 'retry_after', retry_seconds));
  end if;
  update qingshe_private.submission_rate_limits set minute_bucket = minute_now, minute_count = v_limit.minute_count + 1,
    hour_bucket = hour_now, hour_count = v_limit.hour_count + 1, updated_at = v_now where user_id = p_user_id;

  if v_entry.id is null then
    insert into qingshe_private.leaderboard_entries (user_id, ruleset, nickname, best_score, achieved_at, created_at)
      values (p_user_id, p_ruleset, p_nickname, score_value::smallint, v_now, v_now) returning * into v_entry;
    v_improved := true;
  elsif score_value > v_entry.best_score then
    update qingshe_private.leaderboard_entries set best_score = score_value::smallint, nickname = p_nickname, achieved_at = v_now
      where id = v_entry.id returning * into v_entry;
    v_improved := true;
  end if;
  -- Rank failure must not turn a committed score into a fabricated placement.
  begin
    v_rank := qingshe_private.rank_for(p_user_id);
  exception when others then v_rank := null;
  end;
  v_result := jsonb_build_object('accepted', true, 'submission_id', p_submission_id, 'ruleset', p_ruleset,
    'round_score', score_value::integer, 'improved', v_improved,
    'remote_best', jsonb_build_object('nickname', v_entry.nickname, 'score', v_entry.best_score, 'rank', v_rank, 'achieved_at', v_entry.achieved_at));
  insert into qingshe_private.submission_receipts values (p_user_id, p_submission_id, v_hash, v_result, v_now + interval '7 days')
    on conflict (user_id, submission_id) do update set payload_hash = excluded.payload_hash, confirmation = excluded.confirmation, expires_at = excluded.expires_at;
  return jsonb_build_object('ok', true, 'result', v_result);
end;
$$;
alter function public.submit_score_internal(uuid, uuid, text, jsonb, text) owner to qingshe_leaderboard_owner;
revoke all on function public.submit_score_internal(uuid, uuid, text, jsonb, text) from public, anon, authenticated, service_role;
grant execute on function public.submit_score_internal(uuid, uuid, text, jsonb, text) to service_role;
revoke all on all functions in schema qingshe_private from public, anon, authenticated, service_role;
revoke create on schema public from qingshe_leaderboard_owner;
-- Restrict future objects owned by this dedicated role inside the private schema.
alter default privileges for role qingshe_leaderboard_owner in schema qingshe_private revoke all on tables from public, anon, authenticated, service_role;
alter default privileges for role qingshe_leaderboard_owner in schema qingshe_private revoke execute on functions from public, anon, authenticated, service_role;
commit;
