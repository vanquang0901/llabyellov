-- Thêm cấp độ máy "Hell": đấu thắng máy cấp này được tính trọn điểm kinh nghiệm như một trận với người thật.
--
-- 1. Bảng match_results nhận thêm giá trị 'hell' cho cột bot_level.
-- 2. Hàm record_match là nguyên hàm ở bản 20261226120000, thêm hằng số c_hell_percent (khớp với
--    XP_RULES.modePercent.hell trong src/features/progress/match-xp.ts) và nhánh chọn mức đó. Quyền gọi hàm không đổi.

alter table public.match_results drop constraint if exists match_results_bot_level_check;
alter table public.match_results add constraint match_results_bot_level_check check (bot_level in ('easy', 'normal', 'hard', 'hell'));

create or replace function public.record_match(
  p_match_id uuid,
  p_mode text,
  p_bot_level text,
  p_format text,
  p_team_size integer,
  p_sets jsonb,
  p_stats jsonb
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  -- Hằng số tính điểm. PHẢI khớp với XP_RULES trong src/features/progress/match-xp.ts (có bài test kiểm việc này).
  c_per_point constant integer := 2;
  c_kill constant integer := 6;
  c_ace constant integer := 10;
  c_block constant integer := 8;
  c_touch constant integer := 1;
  c_perfect constant integer := 1;
  c_fault constant integer := 3;
  c_online_percent constant integer := 100;
  c_hell_percent constant integer := 100;
  c_hard_percent constant integer := 80;
  c_normal_percent constant integer := 60;
  c_easy_percent constant integer := 40;
  c_loss_percent constant integer := 50;
  c_max_set_points constant integer := 99;
  c_max_touches_per_point constant integer := 12;
  c_min_seconds_per_point constant integer := 5;
  c_min_touches constant integer := 1;

  v_user uuid := auth.uid();
  v_points integer;
  v_sets_to_win integer;
  v_deciding integer;
  v_mode_percent integer;
  v_set jsonb;
  v_key text;
  v_own integer;
  v_opp integer;
  v_target integer;
  v_won_own integer := 0;
  v_won_opp integer := 0;
  v_total_own integer := 0;
  v_total_opp integer := 0;
  v_touches integer;
  v_perfects integer;
  v_kills integer;
  v_aces integer;
  v_blocks integer;
  v_faults integer;
  v_base integer;
  v_performance integer;
  v_is_win boolean;
  v_xp integer;
  v_previous integer;
  v_last timestamptz;
  v_existing public.match_results;
begin
  if v_user is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if p_match_id is null then
    raise exception 'invalid_match' using errcode = '22023', detail = 'match_id';
  end if;

  -- Thể thức. PHẢI khớp với FORMATS trong src/features/match/match-rules.ts.
  case p_format
    when 'quick' then v_points := 7; v_sets_to_win := 1; v_deciding := 7;
    when 'single' then v_points := 15; v_sets_to_win := 1; v_deciding := 15;
    when 'full' then v_points := 25; v_sets_to_win := 1; v_deciding := 25;
    when 'bestOf3' then v_points := 25; v_sets_to_win := 2; v_deciding := 15;
    when 'bestOf5' then v_points := 25; v_sets_to_win := 3; v_deciding := 15;
    else raise exception 'invalid_match' using errcode = '22023', detail = 'format';
  end case;

  if p_mode = 'online' and p_bot_level is null then
    v_mode_percent := c_online_percent;
  elsif p_mode = 'solo' and p_bot_level = 'hell' then
    v_mode_percent := c_hell_percent;
  elsif p_mode = 'solo' and p_bot_level = 'hard' then
    v_mode_percent := c_hard_percent;
  elsif p_mode = 'solo' and p_bot_level = 'normal' then
    v_mode_percent := c_normal_percent;
  elsif p_mode = 'solo' and p_bot_level = 'easy' then
    v_mode_percent := c_easy_percent;
  else
    raise exception 'invalid_match' using errcode = '22023', detail = 'mode';
  end if;

  if p_team_size is null or p_team_size not in (2, 3, 4, 6) then
    raise exception 'invalid_match' using errcode = '22023', detail = 'team_size';
  end if;

  -- Tỉ số: từng set phải đủ điểm và hơn hai điểm, trận phải kết thúc đúng lúc có đội thắng đủ số set.
  if p_sets is null or jsonb_typeof(p_sets) <> 'array' or jsonb_array_length(p_sets) not between 1 and 2 * v_sets_to_win - 1 then
    raise exception 'invalid_match' using errcode = '22023', detail = 'sets';
  end if;
  for v_set in select value from jsonb_array_elements(p_sets) with ordinality as item (value, position) order by position loop
    if v_won_own = v_sets_to_win or v_won_opp = v_sets_to_win
      or jsonb_typeof(v_set) <> 'array' or jsonb_array_length(v_set) <> 2
      or coalesce(v_set ->> 0, '') !~ '^[0-9]{1,2}$' or coalesce(v_set ->> 1, '') !~ '^[0-9]{1,2}$' then
      raise exception 'invalid_match' using errcode = '22023', detail = 'sets';
    end if;
    v_own := (v_set ->> 0)::integer;
    v_opp := (v_set ->> 1)::integer;
    v_target := case when v_sets_to_win > 1 and v_won_own = v_sets_to_win - 1 and v_won_opp = v_sets_to_win - 1 then v_deciding else v_points end;
    if greatest(v_own, v_opp) > c_max_set_points
      or greatest(v_own, v_opp) < v_target
      or abs(v_own - v_opp) < 2
      or (greatest(v_own, v_opp) > v_target and abs(v_own - v_opp) <> 2) then
      raise exception 'invalid_match' using errcode = '22023', detail = 'sets';
    end if;
    if v_own > v_opp then v_won_own := v_won_own + 1; else v_won_opp := v_won_opp + 1; end if;
    v_total_own := v_total_own + v_own;
    v_total_opp := v_total_opp + v_opp;
  end loop;
  if v_won_own <> v_sets_to_win and v_won_opp <> v_sets_to_win then
    raise exception 'invalid_match' using errcode = '22023', detail = 'sets';
  end if;

  -- Thành tích: số nguyên không âm, và không vượt quá những gì tỉ số cho phép.
  if p_stats is null or jsonb_typeof(p_stats) <> 'object' then
    raise exception 'invalid_match' using errcode = '22023', detail = 'stats';
  end if;
  foreach v_key in array array['touches', 'perfects', 'kills', 'aces', 'blocks', 'faults'] loop
    if jsonb_typeof(p_stats -> v_key) is distinct from 'number' or (p_stats ->> v_key) !~ '^[0-9]{1,5}$' then
      raise exception 'invalid_match' using errcode = '22023', detail = 'stats';
    end if;
  end loop;
  v_touches := (p_stats ->> 'touches')::integer;
  v_perfects := (p_stats ->> 'perfects')::integer;
  v_kills := (p_stats ->> 'kills')::integer;
  v_aces := (p_stats ->> 'aces')::integer;
  v_blocks := (p_stats ->> 'blocks')::integer;
  v_faults := (p_stats ->> 'faults')::integer;
  if v_kills + v_aces + v_blocks > v_total_own
    or v_faults > v_total_opp
    or v_touches > (v_total_own + v_total_opp) * c_max_touches_per_point
    or v_perfects > v_touches then
    raise exception 'invalid_match' using errcode = '22023', detail = 'stats';
  end if;

  -- Khoá hồ sơ để hai lần gọi cùng lúc không cùng lọt qua các bước kiểm bên dưới.
  insert into public.profiles (id, display_name) values (v_user, public.clean_display_name(null)) on conflict (id) do nothing;
  select xp into v_previous from public.profiles where id = v_user for update;

  -- Trận này đã được ghi rồi: trả lại đúng kết quả cũ, không cộng thêm.
  select * into v_existing from public.match_results where user_id = v_user and match_id = p_match_id;
  if found then
    return jsonb_build_object('xp', v_existing.xp, 'total_xp', v_previous, 'previous_xp', v_previous - v_existing.xp, 'is_win', v_existing.is_win, 'is_new', false);
  end if;

  -- Một trận dài chừng này điểm không thể đánh xong nhanh hơn thế kể từ trận được ghi trước đó.
  select max(created_at) into v_last from public.match_results where user_id = v_user;
  if v_last is not null and clock_timestamp() - v_last < make_interval(secs => (v_total_own + v_total_opp) * c_min_seconds_per_point) then
    raise exception 'too_soon' using errcode = 'P0001';
  end if;

  v_base := c_per_point * (v_total_own + v_total_opp);
  v_performance := least(v_base, greatest(0,
    c_kill * v_kills + c_ace * v_aces + c_block * v_blocks + c_touch * v_touches + c_perfect * v_perfects - c_fault * v_faults));
  v_is_win := v_won_own > v_won_opp;
  v_xp := ((v_base + v_performance) * v_mode_percent * (case when v_is_win then 100 else c_loss_percent end)) / 10000;
  -- Cả trận gần như không chạm bóng: trận vẫn được ghi vào lịch sử nhưng không có điểm, để treo máy chờ thua không kiếm được gì.
  if v_touches < c_min_touches then
    v_xp := 0;
  end if;

  insert into public.match_results (user_id, match_id, mode, bot_level, format, team_size, sets, is_win, touches, perfects, kills, aces, blocks, faults, xp)
  values (v_user, p_match_id, p_mode, p_bot_level, p_format, p_team_size, p_sets, v_is_win, v_touches, v_perfects, v_kills, v_aces, v_blocks, v_faults, v_xp);

  update public.profiles
  set xp = xp + v_xp, matches_played = matches_played + 1, matches_won = matches_won + (case when v_is_win then 1 else 0 end)
  where id = v_user;

  return jsonb_build_object('xp', v_xp, 'total_xp', v_previous + v_xp, 'previous_xp', v_previous, 'is_win', v_is_win, 'is_new', true);
end;
$$;

revoke execute on function public.record_match(uuid, text, text, text, integer, jsonb, jsonb) from public, anon;
grant execute on function public.record_match(uuid, text, text, text, integer, jsonb, jsonb) to authenticated;
