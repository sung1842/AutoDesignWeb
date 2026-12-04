-- 0010 KPI(00장 8.5, 06장 6.12.3 "KPI는 8.5 쿼리를 뷰로", ASM-178). 정의는 8.5 문장 그대로, 매개변수 쿼리는 함수로.
-- 사용자 쪽 노출 없음: anon·authenticated EXECUTE·SELECT 회수(service만).

create or replace view ev as
select e.*, coalesce(e.user_id::text, il.user_id::text, e.anon_id::text) as actor
from events e left join identity_links il on il.anon_id = e.anon_id
where e.is_internal = false;

-- North Star: 주간 채택 시안 수(KST ISO 주)
create or replace function kpi_wam()
returns table (week_kst timestamp, wam bigint, wam_fallback bigint) language sql stable as $$
  select date_trunc('week', ts at time zone 'Asia/Seoul') as week_kst,
         count(distinct props->>'mockup_id') as wam,
         count(distinct props->>'mockup_id') filter (where (props->>'is_fallback')::bool) as wam_fallback
    from ev where name = 'mockup_adopted'
   group by 1 order by 1
$$;

-- 퍼널 F1·F2·F5·F6·F7(공유 열람 제외, 베타 기간 F6·F7 분모는 초대 사용 주체만, S-17)
create or replace function kpi_funnel(p_from timestamptz, p_to timestamptz, p_beta boolean)
returns table (f1_start_rate float8, f2_complete_rate float8, f5_share_rate float8, f6_login_rate float8, f7_generate_rate float8)
language sql stable as $$
  with s as (
    select actor,
      bool_or(name = 'landing_view')      as landing,
      bool_or(name = 'survey_start')      as started,
      bool_or(name = 'survey_complete')   as completed,
      bool_or(name = 'result_view' and not coalesce((props->>'is_shared_view')::bool, false)) as result,
      bool_or(name = 'result_share')      as shared,
      bool_or(name = 'login_prompt_view') as prompted,
      bool_or(name = 'login_success')     as logged_in,
      bool_or(name = 'generate_request')  as generated
    from ev where ts >= p_from and ts < p_to group by actor),
  invited as (select distinct user_id::text as actor from invite_redemptions)
  select
    (avg(started::int) filter (where landing))::float8,
    (avg(completed::int) filter (where started))::float8,
    (avg(shared::int) filter (where result))::float8,
    (avg(logged_in::int) filter (where prompted and (not p_beta or actor in (select actor from invited))))::float8,
    (avg(generated::int) filter (where result and (not p_beta or actor in (select actor from invited))))::float8
  from s
$$;

-- F3 진단 소요 중앙값
create or replace function kpi_f3(p_from timestamptz, p_to timestamptz)
returns float8 language sql stable as $$
  select percentile_cont(0.5) within group (order by (props->>'duration_s')::int)
    from ev where name = 'survey_complete' and ts >= p_from and ts < p_to
$$;

-- F4 결과 공감(result_id마다 마지막 평가만, S-17)
create or replace function kpi_f4(p_from timestamptz, p_to timestamptz)
returns table (f4_top2 float8, f4_mean float8) language sql stable as $$
  with last_rating as (
    select distinct on (props->>'result_id') (props->>'score')::int as score
      from ev where name = 'result_rating' and ts >= p_from and ts < p_to
     order by props->>'result_id', ts desc)
  select avg((score >= 4)::int)::float8, avg(score)::float8 from last_rating
$$;

-- F8 시안 선택률(7일 코호트), F9 채택률
create or replace function kpi_f8_f9(p_from timestamptz, p_to timestamptz)
returns table (f8 float8, f9 float8) language sql stable as $$
  with done as (select props->>'job_id' as job_id, ts as t_done from ev
                 where name = 'generate_complete' and props->>'status' in ('succeeded','partial','fallback')
                   and ts >= p_from and ts < p_to)
  select
    (select avg(exists(select 1 from ev m where m.name = 'mockup_select' and m.props->>'job_id' = d.job_id
                        and m.ts >= d.t_done and m.ts < d.t_done + interval '7 day')::int)::float8 from done d),
    (select count(distinct props->>'mockup_id') from ev where name = 'mockup_adopted' and ts >= p_from and ts < p_to)::float8
    / nullif((select count(distinct props->>'mockup_id') from ev where name = 'mockup_select' and ts >= p_from and ts < p_to), 0)
$$;

-- Q5·Q6·GR-4·GR-5 생성 품질
create or replace function kpi_quality(p_from timestamptz, p_to timestamptz)
returns table (q5_success float8, q6_full3 float8, first_p50_ms float8, g5_fail float8, p50_ms float8, p95_ms float8, max_cost float8)
language sql stable as $$
  select avg((props->>'status' in ('succeeded','partial'))::int)::float8,
         avg((props->>'status' = 'succeeded')::int)::float8,
         percentile_cont(0.5)  within group (order by (props->>'first_shown_ms')::int),
         avg((props->>'status' = 'failed')::int)::float8,
         percentile_cont(0.5)  within group (order by (props->>'duration_ms')::int),
         percentile_cont(0.95) within group (order by (props->>'duration_ms')::int),
         max((props->>'cost_usd')::numeric)::float8
    from ev where name = 'generate_complete' and ts >= p_from and ts < p_to
$$;

-- F11 D14 리텐션(첫 생성 후 1~14일 재활동). 8.5의 now()는 인자로 받는다(가짜 시계 테스트)
create or replace function kpi_f11(p_now timestamptz)
returns float8 language sql stable as $$
  with first_gen as (select actor, min(ts) t0 from ev where name = 'generate_request' group by actor)
  select avg(exists(select 1 from ev e2 where e2.actor = f.actor
           and e2.name in ('generate_request','mockup_edit','survey_start')
           and e2.ts >= f.t0 + interval '1 day' and e2.ts < f.t0 + interval '15 day')::int)::float8
    from first_gen f where f.t0 < p_now - interval '15 day'
$$;

-- A5 실제 사용(T-22): 응답 시안 기준, n ≥ 15일 때만 판정
create or replace function kpi_a5()
returns table (a5_used float8, a5_n bigint, a5_response_rate float8) language sql stable as $$
  with adopted as (select id from mockups where adopted_at is not null and adopted_at < now() - interval '7 day'),
       ans as (select props->>'mockup_id' as mockup_id, props->>'answer' as answer from ev where name = 'adoption_followup_answer')
  select count(*) filter (where answer in ('deployed','handed_off'))::float8 / nullif(count(*), 0),
         count(*),
         count(*)::float8 / nullif((select count(*) from adopted), 0)
    from ans
$$;

-- A7 지불 의향(T-22)
create or replace function kpi_a7(p_from timestamptz, p_to timestamptz)
returns table (a7_interest float8) language sql stable as $$
  select count(distinct actor) filter (where name = 'paywall_interest')::float8
         / nullif(count(distinct actor) filter (where name = 'paywall_view'), 0)
    from ev where name in ('paywall_view','paywall_interest') and ts >= p_from and ts < p_to
$$;

-- A1b·A2·A3(블라인드 평가, 07장 7.8): 프로토콜별 판정 수·tie·system 선택 비율·AI 느낌 체크 비율
create or replace function kpi_blind(p_protocol text)
returns table (eval_set_id uuid, n bigint, ties bigint, system_rate float8, ai_like_rate float8)
language sql stable as $$
  select j.eval_set_id,
         count(*) filter (where j.chosen <> 'tie'),
         count(*) filter (where j.chosen = 'tie'),
         (count(*) filter (where (j.chosen = 'left' and j.left_ref in ('system','candidate'))
                              or (j.chosen = 'right' and j.right_ref in ('system','candidate'))))::float8
           / nullif(count(*) filter (where j.chosen <> 'tie'), 0),
         avg(((j.ai_like_left and j.left_ref in ('system','candidate')) or (j.ai_like_right and j.right_ref in ('system','candidate')))::int)::float8
    from eval_judgments j join eval_sets s on s.id = j.eval_set_id
   where s.protocol = p_protocol
   group by j.eval_set_id
$$;

revoke all on ev from anon, authenticated;
revoke execute on function kpi_wam(), kpi_funnel(timestamptz, timestamptz, boolean), kpi_f3(timestamptz, timestamptz),
  kpi_f4(timestamptz, timestamptz), kpi_f8_f9(timestamptz, timestamptz), kpi_quality(timestamptz, timestamptz),
  kpi_f11(timestamptz), kpi_a5(), kpi_a7(timestamptz, timestamptz), kpi_blind(text) from public, anon, authenticated;
