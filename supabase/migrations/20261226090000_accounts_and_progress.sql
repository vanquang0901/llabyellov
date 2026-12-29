-- Tài khoản người chơi: hồ sơ, kết quả trận và điểm kinh nghiệm.
--
-- Trình duyệt chỉ được ĐỌC hồ sơ và kết quả trận của chính mình, và đổi tên hiển thị. Điểm kinh nghiệm chỉ tăng qua
-- hàm record_match: hàm tự kiểm tỉ số có đúng thể thức không, thành tích có khớp nổi với tỉ số không, tự tính điểm
-- và không cho ghi hai trận quá sát nhau. Mỗi máy tự mô phỏng trận đấu nên máy chủ không thể biết trận có thật hay
-- không; các mức chặn này chỉ bảo đảm điểm không tăng nhanh hơn tốc độ chơi thật.

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 2 and 24),
  xp integer not null default 0 check (xp >= 0),
  matches_played integer not null default 0 check (matches_played >= 0),
  matches_won integer not null default 0 check (matches_won >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.profiles is 'Hồ sơ người chơi. xp chỉ tăng qua hàm record_match.';

create table public.match_results (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  -- Mã do trình duyệt sinh lúc bắt đầu trận: gửi lại nhiều lần thì vẫn chỉ có một dòng.
  match_id uuid not null,
  mode text not null check (mode in ('solo', 'online')),
  bot_level text check (bot_level in ('easy', 'normal', 'hard')),
  format text not null check (format in ('quick', 'single', 'full', 'bestOf3', 'bestOf5')),
  team_size smallint not null check (team_size in (2, 3, 4, 6)),
  -- Điểm từng set: [[điểm đội mình, điểm đối phương], ...].
  sets jsonb not null,
  is_win boolean not null,
  touches integer not null check (touches >= 0),
  perfects integer not null check (perfects >= 0),
  kills integer not null check (kills >= 0),
  aces integer not null check (aces >= 0),
  blocks integer not null check (blocks >= 0),
  faults integer not null check (faults >= 0),
  xp integer not null check (xp >= 0),
  created_at timestamptz not null default now(),
  unique (user_id, match_id),
  check ((mode = 'online') = (bot_level is null))
);
create index match_results_user_created_at on public.match_results (user_id, created_at desc);
comment on table public.match_results is 'Mỗi dòng là một trận đã đánh xong của một người chơi, do hàm record_match ghi.';

-- ───── Quyền ─────

alter table public.profiles enable row level security;
alter table public.match_results enable row level security;

-- Dự án có thể đang tự cấp mọi quyền trên bảng mới cho anon và authenticated: thu hết về rồi chỉ cấp lại phần cần.
revoke all on public.profiles, public.match_results from anon, authenticated;
grant select on public.profiles, public.match_results to authenticated;
grant update (display_name) on public.profiles to authenticated;

create policy "Xem hồ sơ của chính mình" on public.profiles
  for select to authenticated using ((select auth.uid()) = id);
create policy "Đổi tên hiển thị của chính mình" on public.profiles
  for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);
create policy "Xem kết quả trận của chính mình" on public.match_results
  for select to authenticated using ((select auth.uid()) = user_id);

-- ───── Hồ sơ tự có khi đăng ký ─────

create function public.clean_display_name(p_name text) returns text
language sql immutable set search_path = '' as $$
  select case
    when char_length(btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'))) < 2 then 'Người chơi'
    else left(btrim(regexp_replace(p_name, '\s+', ' ', 'g')), 24)
  end;
$$;

create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, public.clean_display_name(new.raw_user_meta_data ->> 'display_name'))
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Những tài khoản đã có từ trước.
insert into public.profiles (id, display_name)
select id, public.clean_display_name(raw_user_meta_data ->> 'display_name') from auth.users
on conflict (id) do nothing;

create function public.touch_profile() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.display_name := public.clean_display_name(new.display_name);
  new.updated_at := now();
  return new;
end;
$$;

create trigger on_profile_updated
  before update on public.profiles
  for each row execute function public.touch_profile();

-- ───── Ghi một trận và cấp điểm kinh nghiệm ─────

create function public.record_match(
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
  c_hard_percent constant integer := 80;
  c_normal_percent constant integer := 60;
  c_easy_percent constant integer := 40;
  c_loss_percent constant integer := 50;
  c_max_set_points constant integer := 99;
  c_max_touches_per_point constant integer := 12;
  c_min_seconds_per_point constant integer := 5;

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

  insert into public.match_results (user_id, match_id, mode, bot_level, format, team_size, sets, is_win, touches, perfects, kills, aces, blocks, faults, xp)
  values (v_user, p_match_id, p_mode, p_bot_level, p_format, p_team_size, p_sets, v_is_win, v_touches, v_perfects, v_kills, v_aces, v_blocks, v_faults, v_xp);

  update public.profiles
  set xp = xp + v_xp, matches_played = matches_played + 1, matches_won = matches_won + (case when v_is_win then 1 else 0 end)
  where id = v_user;

  return jsonb_build_object('xp', v_xp, 'total_xp', v_previous + v_xp, 'previous_xp', v_previous, 'is_win', v_is_win, 'is_new', true);
end;
$$;

-- Hàm chạy với quyền của chủ hàm nên phải tự giới hạn người gọi: chỉ người đã đăng nhập.
revoke execute on function public.record_match(uuid, text, text, text, integer, jsonb, jsonb) from public, anon;
grant execute on function public.record_match(uuid, text, text, text, integer, jsonb, jsonb) to authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.touch_profile() from public, anon, authenticated;
