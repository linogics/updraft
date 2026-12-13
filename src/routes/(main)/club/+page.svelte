<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { replaceState } from '$app/navigation';
  import { page } from '$app/state';

  import { clubBadges } from '#lib/badges/club';
  import { formatBadgeValue, labelOf, TIER_LABELS } from '#lib/badges/labels';
  import { loadBadgeGroups } from '#lib/badges/registry';
  import { clubStudioHref, inviteToken, originalName, PENDING_JOIN, type ValidClubEntry } from '#lib/club';
  import { formatCategory } from '#lib/club/format';
  import { CATEGORIES, type Category, type Medal, rankings } from '#lib/club/rankings';
  import { loadServerBadges, type ServerBadgeRow } from '#lib/club/serverBadges';
  import TierMedal from '#lib/components/badges/TierMedal.svelte';
  import ClubDialog from '#lib/components/club/ClubDialog.svelte';
  import ClubFlyDays from '#lib/components/club/ClubFlyDays.svelte';
  import ClubLeaderboard from '#lib/components/club/ClubLeaderboard.svelte';
  import ClubManage from '#lib/components/club/ClubManage.svelte';
  import JoinClub from '#lib/components/club/JoinClub.svelte';
  import ClubComments from '#lib/components/social/ClubComments.svelte';
  import KudosButton from '#lib/components/social/KudosButton.svelte';
  import NotificationBell from '#lib/components/social/NotificationBell.svelte';
  import { m } from '#lib/paraglide/messages';
  import type { BadgeDef } from '#lib/plugins/badgeKind';
  import { pluginPrefs } from '#lib/plugins/pluginPrefs.svelte';
  import { unitPrefs } from '#lib/state/units.svelte';
  import { xcPrefs } from '#lib/state/xcPrefs.svelte';
  import { saveFile } from '#lib/storage/backup';
  import type { ClubMember } from '#lib/sync/api/http';
  import { syncClient } from '#lib/sync/client.svelte';
  import { formatAirtime, formatDate, formatNumber } from '#lib/ui/format';
  import { tagColor } from '#lib/ui/tagColor';
  import { formatDistance } from '#lib/ui/units';
  import { leagueLabel } from '#lib/xc/leagues';

  let entries = $state.raw<ValidClubEntry[]>([]);
  let loading = $state(true);
  let error = $state('');

  async function download(e: ValidClubEntry) {
    error = '';
    try {
      const { blob, name } = await syncClient.clubsApi().getClubOriginal(clubId, e.key);
      saveFile(blob, originalName(e.stats, name, blob.type));
    } catch (err) {
      error = m.club_error({ error: err instanceof Error ? err.message : String(err) });
    }
  }
  // The flight whose comments are open, and the members the comment box offers for mentions.
  let openKey = $state('');
  let members = $state.raw<ClubMember[]>([]);
  let membersOf = '';
  let view = $state<'rankings' | 'flights' | 'badges' | 'flydays' | 'manage'>('rankings');
  // The token of an invite link. A signed out pilot signs in in the logbook, so it waits in the session until then.
  let joinToken = $state('');
  let clubDialog: ClubDialog;
  // The club tags the Flights tab can filter by, next to the tags the flights carry.
  let clubTags = $state.raw<string[]>([]);
  let tag = $state('');
  // Owner id the Flights tab is limited to, empty for all pilots.
  let owner = $state('');
  // The club shown, the first one until the pilot picks another.
  let picked = $state('');
  const clubs = $derived(syncClient.clubs);
  const clubId = $derived(clubs.some((c) => c.id === picked) ? picked : (clubs[0]?.id ?? ''));
  const club = $derived(clubs.find((c) => c.id === clubId));

  const u = $derived(unitPrefs.units);
  const league = $derived(leagueLabel(xcPrefs.league));
  const ranks = $derived(rankings(entries, xcPrefs.league));
  const byKey = $derived(new Map(entries.map((e) => [e.key, e])));
  const mine = $derived(new Set(entries.filter((e) => e.mine).map((e) => e.owner)));
  // Newest flight first, the date alone is not unique, so the server order breaks ties.
  const newest = $derived(
    [...entries]
      .filter((e) => (!owner || e.owner === owner) && (!tag || e.tags.includes(tag)))
      .reverse()
      .sort((a, b) => b.stats.date.localeCompare(a.stats.date))
  );
  const tagChoices = $derived([...new Set([...clubTags, ...entries.flatMap((e) => e.tags)])].sort());
  const ownerName = $derived(entries.find((e) => e.owner === owner)?.stats.pilot ?? '');

  // Only the viewer's own badge plugins count, labels are translated for the bundled ones.
  let defs = $state.raw<BadgeDef[]>([]);
  const devicePilots = $derived(clubBadges(entries, defs));
  // The badges the server computed, null while the server does not offer them or the call failed.
  let serverPilots = $state.raw<ServerBadgeRow[] | null>(null);
  // The club the server badges belong to. A feed reload of the same club keeps them until the new ones arrive.
  let serverClub = '';
  const pilots = $derived(serverPilots ?? devicePilots);

  $effect(() => {
    const [id, ds, offered] = [clubId, defs, syncClient.hasBadges];
    // A share or unshare changes the badges, so they follow the feed.
    void entries;
    let current = true;
    if (id !== serverClub) serverPilots = null;

    if (!offered || !id || !ds.length) {
      serverPilots = null;
      return;
    }

    void loadServerBadges(syncClient.clubsApi(), id, syncClient.userId, ds).then(
      (r) => {
        if (!current) return;

        serverPilots = r;
        serverClub = id;
      },
      () => {
        // The device badges stay.
      }
    );
    return () => (current = false);
  });

  $effect(() => {
    let current = true;
    void loadBadgeGroups(pluginPrefs.list).then(
      (g) => current && (defs = g.flatMap((x) => x.badges.map((b) => ({ ...b, label: labelOf(x, b) }))))
    );
    return () => (current = false);
  });

  const TITLES: Record<Category, () => string> = {
    xcPoints: () => m.club_cat_xc_points({ league }),
    freeDistance: () => m.club_cat_free_distance(),
    xcSpeed: () => m.club_cat_xc_speed(),
    longestFlight: () => m.club_cat_longest_flight(),
    totalAirtime: () => m.club_cat_total_airtime(),
    mostFlights: () => m.club_cat_most_flights(),
    maxAltMsl: () => m.club_cat_max_alt(),
    maxGain: () => m.club_cat_max_gain(),
    maxAgl: () => m.club_cat_max_agl(),
    bestClimb: () => m.club_cat_best_climb(),
    bestThermalGain: () => m.club_cat_best_gain()
  };
  const MEDALS: Record<Medal, () => string> = {
    gold: () => m.club_medal_gold(),
    silver: () => m.club_medal_silver(),
    bronze: () => m.club_medal_bronze()
  };
  const VIEWS = {
    rankings: () => m.club_tab_rankings(),
    flights: () => m.club_tab_flights(),
    badges: () => m.club_tab_badges(),
    flydays: () => m.club_tab_fly_days(),
    manage: () => m.club_tab_manage()
  };

  // A slow answer of a club the pilot left again must not replace the current one.
  let run = 0;

  async function loadEntries(id: string, quiet = false) {
    const mine = ++run;
    // A change that arrives while the pilot reads comments must not replace the table with the loading text.
    loading = !quiet;
    error = '';

    try {
      const list = id && syncClient.hasClub ? await syncClient.clubEntries(id) : [];
      const tags = id && syncClient.hasClubTags ? await syncClient.clubsApi().listClubTags(id) : [];
      if (mine === run) {
        entries = list;
        clubTags = tags;
      }
    } catch (e) {
      if (mine === run) error = m.club_error({ error: e instanceof Error ? e.message : String(e) });
    } finally {
      if (mine === run) loading = false;
    }
  }

  async function refresh() {
    if (syncClient.hasClub) await syncClient.refreshClubs();
    await loadEntries(clubId);
  }

  function pickClub(id: string) {
    picked = id;
    owner = '';
    tag = '';
  }

  function created(c: { id: string }) {
    pickClub(c.id);
    view = 'manage';
  }

  // The token must not join again on a reload.
  function clearToken() {
    sessionStorage.removeItem(PENDING_JOIN);
    void replaceState(page.url.pathname, {});
  }

  // The card stays to show the result.
  function joined(id: string | null) {
    clearToken();
    if (id) pickClub(id);
  }

  function dismissJoin() {
    clearToken();
    joinToken = '';
  }

  async function reloadTags() {
    try {
      clubTags = await syncClient.clubsApi().listClubTags(clubId);
    } catch {
      // The filter keeps the tags it had.
    }
  }

  const toggleComments = (key: string) => (openKey = openKey === key ? '' : key);

  // The mention list of the open comment box. Mentions are optional, so a failed call only leaves it empty.
  $effect(() => {
    const id = clubId;
    // The list of another club must not offer its members.
    if (membersOf !== id && members.length) {
      members = [];
      membersOf = '';
    }

    if (!openKey || !id || !syncClient.hasSocial || membersOf === id) return;

    let current = true;
    void syncClient
      .clubsApi()
      .listMembers(id)
      .then(
        (list) => {
          if (!current) return;

          members = list;
          membersOf = id;
        },
        () => {}
      );
    return () => (current = false);
  });

  // A link of a notification names the club, the flight or the management view.
  $effect(() => {
    const q = page.url.searchParams;
    const [club, flight, v] = [q.get('club'), q.get('flight'), q.get('view')];
    if (!club) return;

    untrack(() => {
      picked = club;
      if (v === 'manage') view = 'manage';
      else if (flight) {
        view = 'flights';
        openKey = flight;
      }
    });
  });

  function showFlightsOf(o: string) {
    owner = o;
    view = 'flights';
  }

  // A tag that was deleted must not keep filtering the flights.
  $effect(() => {
    if (tag && !tagChoices.includes(tag)) tag = '';
  });

  // Reloads when the pilot picks, creates, joins or leaves a club, or signs in.
  $effect(() => {
    const id = clubId;
    void syncClient.hasClub;
    untrack(() => void loadEntries(id));
  });

  onMount(() => {
    joinToken = inviteToken(location.search) || sessionStorage.getItem(PENDING_JOIN) || '';
    if (joinToken) sessionStorage.setItem(PENDING_JOIN, joinToken);
    void syncClient.init().then(() => syncClient.refreshClubs());
    return syncClient.onClubChange((id) => {
      if (id === clubId) void loadEntries(id, true);
    });
  });
</script>

<svelte:head>
  <title>{m.club_title()} | updraft</title>
</svelte:head>

<div class="club">
  <header>
    <h1 class="sr">{m.club_title()}</h1>
    {#if syncClient.hasClub}
      <div class="bar">
        {#if clubs.length}
          <div class="seg" role="group" aria-label={m.club_views()}>
            {#each ['rankings', 'flights', 'badges', 'flydays', 'manage'] as const as k (k)}
              {#if k !== 'flydays' || syncClient.hasFlyDays}<button
                  aria-pressed={view === k}
                  onclick={() => (view = k)}
                >
                  {VIEWS[k]()}
                </button>{/if}
            {/each}
          </div>
        {/if}
        {#if clubs.length > 1}
          <span class="clubs">
            <label for="club-pick">{m.club_pick()}</label>
            <select id="club-pick" value={clubId} disabled={loading} onchange={(e) => pickClub(e.currentTarget.value)}>
              {#each clubs as c (c.id)}
                <option value={c.id}>{c.name}</option>
              {/each}
            </select>
          </span>
        {/if}
        {#if syncClient.hasNotifications}<NotificationBell
            hasTrack={(id, key) => id === clubId && !!byKey.get(key)?.hasTrack}
          />{/if}
        <button onclick={refresh} disabled={loading}>{m.club_refresh()}</button>
        <button onclick={() => clubDialog.open()} disabled={syncClient.readOnly}>{m.club_new()}</button>
      </div>
    {/if}
  </header>

  <div role="alert">{error}</div>

  {#if joinToken}<JoinClub token={joinToken} ondone={joined} onclear={clearToken} ondismiss={dismissJoin} />{/if}

  {#if !syncClient.ready || loading}
    <p class="muted" role="status">{m.club_loading()}</p>
  {:else if !syncClient.hasClub}
    <p class="muted">{m.club_about()}</p>
    <p class="muted"><a href="/">{m.club_about_link()}</a></p>
  {:else if !clubs.length}
    <p class="muted">{m.club_none()}</p>
  {:else if view === 'manage' && club}
    <ClubManage {club} onedit={() => clubDialog.open(club)} ontags={reloadTags} />
  {:else if view === 'flydays' && syncClient.hasFlyDays}
    <ClubFlyDays {clubId} />
  {:else if !entries.length}
    <p class="muted">{m.club_empty()}</p>
  {:else if view === 'rankings'}
    {#if syncClient.hasLeague}
      <ClubLeaderboard {clubId} onpilot={showFlightsOf} />
      <h2>{m.club_device_rankings()}</h2>
    {/if}
    <p class="muted">{m.club_all_time()}</p>
    <div class="cards">
      {#each CATEGORIES.filter((c) => ranks[c].length) as cat (cat)}
        <section aria-labelledby="cat-{cat}">
          <h2 id="cat-{cat}">{TITLES[cat]()}</h2>
          <ol>
            {#each ranks[cat] as r (r.owner)}
              {@const e = r.entryKey ? byKey.get(r.entryKey) : undefined}
              <li>
                <span class="medal {r.medal}" role="img" aria-label={MEDALS[r.medal]()} title={MEDALS[r.medal]()}
                ></span>
                <span class="who">
                  <span>
                    {#if e}
                      <a href={clubStudioHref(clubId, e.key)}>{r.pilot}<span class="sr"> {e.stats.date}</span></a>
                    {:else}
                      <button class="link" onclick={() => showFlightsOf(r.owner)}>{r.pilot}</button>
                    {/if}{#if mine.has(r.owner)}<em>{m.club_you()}</em>{/if}
                  </span>
                  {#if e}<span class="muted">{formatDate(e.stats.date)}</span>{/if}
                </span>
                <strong>{formatCategory(cat, r.value, u)}</strong>
              </li>
            {/each}
          </ol>
        </section>
      {/each}
    </div>
  {:else if view === 'badges'}
    <p class="muted">{m.club_badges_note()}</p>
    <ol class="pilots">
      {#each pilots as p (p.owner)}
        <li>
          <span>
            <button class="link" onclick={() => showFlightsOf(p.owner)}>{p.pilot}</button>{#if p.mine}<em>
                {m.club_you()}
              </em>{/if}
          </span>
          <ul class="medals">
            {#each p.badges as b (b.def)}
              {@const text = `${b.def.label}: ${TIER_LABELS[b.tier]()} (${formatBadgeValue(b.def.unit, b.value, u)})`}
              <li title={text}><TierMedal tier={b.tier} role="img" aria-label={text} /></li>
            {/each}
          </ul>
        </li>
      {/each}
    </ol>
  {:else}
    {#if owner}
      <p class="filter">
        <span>{m.club_filter_pilot({ pilot: ownerName })}</span>
        <button onclick={() => (owner = '')}>{m.club_filter_clear()}</button>
      </p>
    {/if}
    {#if syncClient.hasClubTags && tagChoices.length}
      <p class="filter">
        <label for="club-tag">{m.club_tag_filter()}</label>
        <select id="club-tag" bind:value={tag}>
          <option value="">{m.club_tag_all()}</option>
          {#each tagChoices as t (t)}<option value={t}>{t}</option>{/each}
        </select>
      </p>
    {/if}
    <table>
      <thead>
        <tr>
          <th>{m.export_row_pilot()}</th><th>{m.export_row_date()}</th><th class="hide">{m.export_row_site()}</th>
          <th class="num">{m.export_row_duration()}</th><th class="num hide">{m.logbook_col_distance()}</th>
          <th class="num hide">{m.logbook_col_points()}</th><th class="hide">{m.logbook_tags()}</th>
          {#if syncClient.hasSocial}<th>{m.social_comments()}</th>{/if}
        </tr>
      </thead>
      <tbody>
        {#each newest as e (e.key)}
          <tr>
            <td>
              <a href={clubStudioHref(clubId, e.key)}>
                {e.stats.pilot}<span class="sr"> {e.stats.date}</span>
              </a>{#if e.mine}<em>
                  {m.club_you()}
                </em>{/if}
              {#if e.allowOriginal}
                <button
                  class="download"
                  onclick={() => download(e)}
                  aria-label={m.club_download_original_aria({ pilot: e.stats.pilot, date: e.stats.date })}
                >
                  {m.club_download_original()}
                </button>
              {/if}
            </td>
            <td>{formatDate(e.stats.date)}</td>
            <td class="muted hide">{e.stats.site ?? '–'}</td>
            <td class="num">{formatAirtime(e.stats.durationS * 1000)}</td>
            <td class="num hide">{formatDistance(e.stats.freeDistanceKm * 1000, u)}</td>
            <td class="num hide">
              {e.stats.xc?.league === xcPrefs.league ? formatNumber(e.stats.xc.points, 2) : '–'}
            </td>
            <td class="hide">
              {#each e.tags as t (t)}<span class="tag" style:--tag={tagColor(t)}>{t}</span>{/each}
            </td>
            {#if syncClient.hasSocial}
              <td class="social">
                <KudosButton
                  {clubId}
                  flightKey={e.key}
                  pilot={e.stats.pilot}
                  count={e.kudosCount}
                  given={e.kudosGiven}
                  onerror={(msg) => (error = msg)}
                />
                <button
                  aria-expanded={openKey === e.key}
                  aria-label={m.social_comments_aria({ pilot: e.stats.pilot, count: e.commentCount })}
                  onclick={() => toggleComments(e.key)}
                >
                  {m.social_comments_toggle({ count: e.commentCount })}
                </button>
              </td>
            {/if}
          </tr>
          {#if syncClient.hasSocial && openKey === e.key && club}
            <tr>
              <td colspan="8" class="comments">
                <ClubComments
                  {clubId}
                  flightKey={e.key}
                  role={club.role}
                  flightOwner={e.mine}
                  members={members.map((x) => ({ id: x.id, name: x.name }))}
                  onchange={() => void loadEntries(clubId, true)}
                />
              </td>
            </tr>
          {/if}
        {/each}
      </tbody>
    </table>
  {/if}
</div>

<ClubDialog bind:this={clubDialog} onsaved={created} />

<style>
  .club {
    display: grid;
    gap: var(--space-4);
  }
  header {
    display: flex;
    align-items: end;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: var(--space-3);
  }
  .filter {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    margin: 0;
  }
  .sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  h2 {
    margin: 0 0 var(--space-2);
    font: 600 18px/1.1 var(--display);
  }
  .bar {
    display: flex;
    gap: var(--space-2);
    flex-wrap: wrap;
  }
  .clubs select {
    min-width: 120px;
  }
  .clubs {
    display: flex;
    gap: var(--space-2);
    align-items: center;
  }
  .seg {
    display: flex;
  }
  .seg button {
    border-radius: 0;
  }
  .seg button:first-child {
    border-radius: var(--radius) 0 0 var(--radius);
  }
  .seg button:last-child {
    border-radius: 0 var(--radius) var(--radius) 0;
  }
  [role='alert'] {
    color: var(--danger);
  }
  [role='alert']:empty {
    display: none;
  }
  .muted {
    color: var(--muted);
    margin: 0;
  }
  .cards {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr));
    gap: var(--space-3);
  }
  section {
    padding: var(--space-4);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    background: var(--surface);
  }
  ol {
    display: grid;
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto auto;
    align-items: center;
    gap: var(--space-3);
  }
  .who {
    display: grid;
    min-width: 0;
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  .who .muted {
    font-size: var(--text-sm);
    font-weight: 400;
  }
  strong {
    font: 500 16px/1 var(--display);
    font-variant-numeric: tabular-nums;
  }
  .download {
    margin-left: var(--space-2);
  }
  em {
    margin-left: var(--space-2);
    padding: 1px var(--space-2);
    border: 1px solid var(--primary-hi);
    border-radius: 999px;
    color: var(--primary-hi);
    font-size: var(--text-xs);
    font-style: normal;
    font-weight: 500;
  }
  /* The label carries the meaning, the color only decorates. */
  .medal {
    width: 18px;
    height: 18px;
    border: 2px solid var(--surface);
    border-radius: 50%;
    outline: 1px solid var(--border-hi);
  }
  .gold {
    background: var(--needle);
  }
  .silver {
    background: color-mix(in srgb, var(--text) 70%, var(--surface));
  }
  .bronze {
    background: color-mix(in srgb, var(--warn) 55%, #5a3418);
  }
  .pilots li {
    grid-template-columns: minmax(0, 12rem) 1fr;
    padding: var(--space-2) 0;
    border-bottom: 1px solid var(--border);
  }
  .medals {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .medals li {
    display: block;
    padding: 0;
    border: 0;
  }
  table {
    width: 100%;
    border-collapse: collapse;
  }
  th {
    text-align: left;
    font-weight: 500;
    color: var(--muted);
    font-size: var(--text-sm);
  }
  th,
  td {
    padding: var(--space-2) var(--space-2);
    border-bottom: 1px solid var(--border);
  }
  .tag {
    margin-right: var(--space-1);
    padding: 0 var(--space-2);
    border: 1px solid var(--tag);
    border-radius: 999px;
    background: color-mix(in srgb, var(--tag) 18%, transparent);
    font-size: var(--text-sm);
  }
  .social {
    white-space: nowrap;
  }
  .comments {
    padding: var(--space-3);
    background: var(--surface);
  }
  .num {
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  .sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
  @media (forced-colors: active) {
    .medal {
      forced-color-adjust: none;
    }
  }
  @media (max-width: 700px) {
    .hide {
      display: none;
    }
  }
</style>
