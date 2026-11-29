import {
  fetchClassement,
  fetchEpfKinMatchDetails,
  fetchEpfKinStandings,
  fetchEpfKinTopScorers,
  fetchHistoricalMatchConfrontation,
  fetchLocalMatchDetails,
  fetchMatchDetails,
  fetchMatchsEpfKin,
  fetchMatchsInternationaux,
  fetchMatchsLeopards,
  fetchMatchsLocaux,
  normalizeCompetition,
  subscribeClassementsLocaux,
  subscribeMatchsLocaux,
  unsubscribeMatchsLocaux
} from "./services/sportsService.js";
import {
  fetchTopButeurs,
  getClassement,
  subscribeButeurs,
  unsubscribeButeurs
} from "./services/linafootService.js";
import { supabase } from "./supabaseClient.js";
import { shareLink } from "./share.js";

const loadPlayersService = () => import("./services/leopardsPlayersService.js");

const escapeHtml = (value) => String(value ?? "").replace(/[&<>'"]/g, (character) => ({
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  "'": "&#39;",
  '"': "&quot;"
}[character]));

const formatKickoff = (date) => {
  if (!date) return "Heure à confirmer";
  const parsed = new Date(date);
  return Number.isNaN(parsed.getTime())
    ? escapeHtml(date)
    : new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }).format(parsed);
};

const formatKickoffParts = (date) => {
  const parsed = date ? new Date(date) : null;
  if (!parsed || Number.isNaN(parsed.getTime())) return null;
  return {
    time: new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit" }).format(parsed),
    day: new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "short" }).format(parsed).replace(".", "")
  };
};

const formatMatchDate = (date) => {
  if (!date) return "Date à confirmer";
  const parsed = new Date(date);
  return Number.isNaN(parsed.getTime())
    ? String(date)
    : new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(parsed);
};

const formatMatchDateShort = (date) => {
  if (!date) return "Date à confirmer";
  const parsed = new Date(date);
  return Number.isNaN(parsed.getTime())
    ? String(date)
    : new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "2-digit", year: "2-digit" }).format(parsed);
};

const matchStatusLabel = (match) => {
  if (match.statut === "live") return match.minute ? `${match.minute}'` : "En cours";
  if (match.statut === "finished") return "Terminé";
  return formatKickoff(match.date_match);
};

const renderTeamMark = (team, logo, clickable = false) => {
  const initials = escapeHtml(team.slice(0, 1).toUpperCase());
  const attributes = clickable
    ? ` role="button" tabindex="0" data-club-filter="${escapeHtml(team)}" aria-label="Voir les matchs de ${escapeHtml(team)}" title="Voir les matchs de ${escapeHtml(team)}"`
    : ' aria-hidden="true"';
  return `<span class="team-mark"${attributes}><span class="team-mark-fallback"${logo ? " hidden" : ""}>${initials}</span>${logo ? `<img class="club-logo" src="${escapeHtml(logo)}" alt="" loading="lazy">` : ""}</span>`;
};

const clubLinkAttrs = (team) => ` role="button" tabindex="0" data-club-open="${escapeHtml(team)}" aria-label="Voir les matchs de ${escapeHtml(team)}" title="Voir les matchs de ${escapeHtml(team)}"`;

const renderClubLogo = (team, logo) => {
  const initials = escapeHtml(team.slice(0, 1).toUpperCase());
  return `<span class="club-logo-slot" aria-hidden="true"><span class="club-logo-placeholder"${logo ? " hidden" : ""}>${initials}</span>${logo ? `<img class="club-logo" src="${escapeHtml(logo)}" alt="" loading="lazy">` : ""}</span>`;
};

const renderMatch = (match, { clubFilter = false, pwaLayout = false } = {}) => {
  const sourceLabel = match.source === "local"
    ? (match.competition_category === "linafoot_l2" ? "Linafoot L2" : "Linafoot L1")
    : match.source === "epf_kin"
      ? `EPF-KIN · Série ${match.serie}`
      : ({
        leopards: "Léopards",
        interclubs: "Interclubs (CAF)",
        basketball: "Basketball",
        judo: "Judo",
        omnisports: "Omnisports",
        echo242: "Écho 242"
      }[match.competition_category] || "International");
  const isLive = match.statut === "live";
  const hasScore = match.score_domicile !== null && match.score_visiteur !== null;
  const score = hasScore
    ? `<strong class="match-score">${match.score_domicile}<span>–</span>${match.score_visiteur}</strong>`
    : (() => {
      const parts = formatKickoffParts(match.date_match);
      return parts
        ? `<strong class="match-kickoff"><span class="ko-time">${parts.time}</span><small class="ko-date">${escapeHtml(parts.day)}</small></strong>`
        : `<strong class="match-kickoff">${formatKickoff(match.date_match)}</strong>`;
    })();
  const pwaStatusClass = isLive ? "is-live" : match.statut === "finished" ? "is-finished" : "is-upcoming";
  const pwaStatusLabel = isLive
    ? (match.minute ? `${match.minute}'` : "En direct")
    : match.statut === "finished"
      ? "FT"
      : formatKickoffParts(match.date_match)?.time || "À venir";
  const pwaTeamRow = (team, logo, teamScore, side) => {
    const visibleScore = hasScore ? escapeHtml(teamScore) : "—";
    const scoreLabel = hasScore ? `Score : ${teamScore}` : "Score non disponible";
    return `<div class="pwa-match-team-row is-${side}">
      <div class="pwa-match-team">${renderTeamMark(team, logo, clubFilter)}<strong class="pwa-match-team-name" title="${escapeHtml(team)}">${escapeHtml(team)}</strong></div>
      <strong class="pwa-match-team-score${hasScore ? "" : " is-pending"}" aria-label="${scoreLabel}">${visibleScore}</strong>
    </div>`;
  };
  const pwaScoreboard = `<div class="pwa-match-topline">
      <span class="pwa-match-competition" title="${escapeHtml(match.competition || sourceLabel)}">${escapeHtml(match.competition || sourceLabel)}</span>
      <div class="pwa-match-meta">
        <time class="pwa-match-date"${match.date_match ? ` datetime="${escapeHtml(match.date_match)}"` : ""}>${escapeHtml(formatMatchDateShort(match.date_match))}</time>
        <span class="pwa-match-state ${pwaStatusClass}">${isLive ? '<span class="pwa-match-live-dot" aria-hidden="true"></span>' : ""}${escapeHtml(pwaStatusLabel)}</span>
      </div>
    </div>
    <div class="pwa-match-scoreboard">${pwaTeamRow(match.equipe_domicile, match.logo_domicile, match.score_domicile, "home")}${pwaTeamRow(match.equipe_visiteur, match.logo_visiteur, match.score_visiteur, "away")}</div>`;

  const cardClass = `match-card${isLive ? " is-live" : ""}${pwaLayout ? " pwa-score-card" : ""}`;
  const cardContent = pwaLayout ? pwaScoreboard : `<div class="match-card-top">
      <span class="source-badge ${match.source === "local" || match.source === "epf_kin" ? "source-local" : "source-international"}">${sourceLabel}</span>
      <span class="match-competition">${escapeHtml(match.competition)}</span>
      ${isLive ? `<span class="live-match-badge"><span class="live-pulse" aria-hidden="true"></span>${escapeHtml(matchStatusLabel(match))}</span>` : `<span class="match-status">${escapeHtml(matchStatusLabel(match))}</span>`}
    </div>
    <div class="match-teams">
      <div class="match-team home-team">${renderTeamMark(match.equipe_domicile, match.logo_domicile, clubFilter)}<strong>${escapeHtml(match.equipe_domicile)}</strong></div>
      <div class="match-result">${score}</div>
      <div class="match-team away-team">${renderTeamMark(match.equipe_visiteur, match.logo_visiteur, clubFilter)}<strong>${escapeHtml(match.equipe_visiteur)}</strong></div>
    </div>`;

  return `<article class="${cardClass}" data-match-id="${escapeHtml(match.id)}" data-match-detail="${escapeHtml(match.id)}" role="button" tabindex="0" aria-haspopup="dialog" aria-label="Détails du match : ${escapeHtml(match.equipe_domicile)} contre ${escapeHtml(match.equipe_visiteur)}">${cardContent}</article>`;
};

const EMPTY_EVENTS_MESSAGE = "Aucun événement n'est disponible pour le moment.";
const EMPTY_DATA_MESSAGE = "Aucune donnée n'est disponible pour le moment.";
const EMPTY_PLAYERS_MESSAGE = "Aucun joueur n'est disponible pour le moment.";

const normalizeSearch = (value) => String(value ?? "")
  .normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "")
  .toLowerCase()
  .trim();

const formatStat = (value) => {
  const number = Number(value);
  return value === null || value === undefined || value === "" || !Number.isFinite(number) ? "—" : String(number);
};

const playerAge = (birthDate) => {
  const birth = new Date(birthDate);
  if (!birthDate || Number.isNaN(birth.getTime())) return null;
  const now = new Date();
  let age = now.getFullYear() - birth.getFullYear();
  const monthGap = now.getMonth() - birth.getMonth();
  if (monthGap < 0 || (monthGap === 0 && now.getDate() < birth.getDate())) age -= 1;
  return age;
};

const PLAYER_POSITIONS = [
  ["gardien", "Gardiens"],
  ["defenseur", "Défenseurs"],
  ["milieu", "Milieux"],
  ["attaquant", "Attaquants"]
];

const playerPositionKey = (position) => {
  const normalized = normalizeSearch(position);
  return PLAYER_POSITIONS.find(([key]) => normalized.startsWith(key))?.[0] || "autre";
};

const renderPlayerAvatar = (player, extraClass = "") => {
  const name = player.nom || "Joueur";
  const initials = escapeHtml(name.split(/\s+/).map((part) => part[0]).slice(0, 2).join("").toUpperCase());
  return `<span class="player-avatar ${extraClass}" aria-hidden="true"><span class="player-avatar-fallback"${player.photo_url ? " hidden" : ""}>${initials}</span>${player.photo_url ? `<img class="player-avatar-img" src="${escapeHtml(player.photo_url)}" alt="" loading="lazy">` : ""}</span>`;
};

const FOOTBALL_CATEGORIES = ["linafoot_l1", "linafoot_l2", "epf_kin", "leopards", "interclubs", "international"];
const MATCH_CATEGORY_LABELS = {
  linafoot_l1: "Linafoot L1",
  linafoot_l2: "Linafoot L2",
  epf_kin: "EPF-KIN",
  leopards: "Léopards",
  interclubs: "Interclubs · CAF",
  international: "International",
  basketball: "Basketball",
  judo: "Judo",
  omnisports: "Omnisports",
  echo242: "Écho 242"
};
const MATCH_CATEGORY_ORDER = [...FOOTBALL_CATEGORIES, "basketball", "judo", "omnisports", "echo242"];
const FOOTBALL_SCOPES = [
  ["all", "Tout le football"],
  ["linafoot_l1", "Linafoot L1"],
  ["linafoot_l2", "Linafoot L2"],
  ["epf_kin", "EPF-KIN"],
  ["leopards", "Léopards"],
  ["interclubs", "Interclubs"],
  ["international", "International"]
];
const SPORT_CHIPS = [
  ["football", "Football"],
  ["basketball", "Basketball"],
  ["judo", "Judo"],
  ["omnisports", "Omnisports"],
  ["echo242", "Écho 242"]
];

const MATCH_SKELETONS = '<div class="match-skeleton"></div><div class="match-skeleton"></div><div class="match-skeleton"></div>';

let matchesCache = null;
const scoreOf = (match) => `${match.score_domicile ?? ""}:${match.score_visiteur ?? ""}`;

const ROUND_FIELDS = ["journee", "numero_journee", "journee_numero", "matchday", "round"];
const ROUND_GAP_MS = 4 * 24 * 60 * 60 * 1000;
const PENDING_GRACE_MS = 36 * 60 * 60 * 1000;
const teamKey = (name) => normalizeSearch(name);
const matchTime = (match) => {
  if (!match.date_match) return null;
  const time = new Date(match.date_match).getTime();
  return Number.isFinite(time) ? time : null;
};
const roundNumberOf = (match) => {
  for (const field of ROUND_FIELDS) {
    const raw = match[field];
    if (raw === null || raw === undefined || raw === "") continue;
    const parsed = Number.parseInt(String(raw).replace(/\D+/g, ""), 10);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return null;
};
const byDateAsc = (a, b) => (matchTime(a) ?? Infinity) - (matchTime(b) ?? Infinity);

const buildRounds = (items) => {
  if (!items.length) return [];
  let rounds;
  if (items.every((match) => roundNumberOf(match) !== null)) {
    const byNumber = new Map();
    items.forEach((match) => {
      const number = roundNumberOf(match);
      if (!byNumber.has(number)) byNumber.set(number, { number, matches: [] });
      byNumber.get(number).matches.push(match);
    });
    rounds = [...byNumber.values()].sort((a, b) => a.number - b.number);
  } else {
    rounds = [];
    let current = null;
    let seen = new Set();
    let lastTime = 0;
    items.filter((match) => matchTime(match) !== null).sort(byDateAsc).forEach((match) => {
      const time = matchTime(match);
      const home = teamKey(match.equipe_domicile);
      const away = teamKey(match.equipe_visiteur);
      if (!current || seen.has(home) || seen.has(away) || time - lastTime > ROUND_GAP_MS) {
        current = { number: null, matches: [] };
        rounds.push(current);
        seen = new Set();
      }
      current.matches.push(match);
      seen.add(home);
      seen.add(away);
      lastTime = time;
    });
  }
  rounds.forEach((round) => {
    const times = round.matches.map(matchTime).filter((time) => time !== null);
    round.start = times.length ? Math.min(...times) : null;
    round.end = times.length ? Math.max(...times) : null;
  });
  return rounds;
};

const pickRoundWindow = (rounds, now = Date.now()) => {
  if (!rounds.length) return [];
  const isPending = (match) => match.statut === "live"
    || (match.statut !== "finished" && (matchTime(match) ?? -Infinity) >= now - PENDING_GRACE_MS);
  const pivot = rounds.findIndex((round) => round.matches.some(isPending));
  if (pivot === -1) return [{ round: rounds[rounds.length - 1], role: "previous" }];
  const picked = [];
  if (pivot > 0) picked.push({ round: rounds[pivot - 1], role: "previous" });
  picked.push({ round: rounds[pivot], role: rounds[pivot].matches.some((match) => match.statut === "finished") ? "current" : "next" });
  return picked;
};

const formatRoundRange = (round) => {
  if (round.start === null) return "";
  const day = (time) => new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short" }).format(new Date(time));
  const first = day(round.start);
  const last = day(round.end);
  return first === last ? first : `${first} – ${last}`;
};

const roundTitle = ({ round, role }) => {
  const label = { previous: "Journée précédente", current: "Journée en cours", next: "Journée suivante" }[role];
  const parts = [label];
  if (round.number) parts.push(`J${round.number}`);
  const range = formatRoundRange(round);
  if (range) parts.push(range);
  return parts.join(" · ");
};

// ---- Navigation par jour (page Rencontres) : helpers en heure locale ----
const DAY_MS = 24 * 60 * 60 * 1000;
const startOfDay = (value) => {
  const date = new Date(value);
  date.setHours(0, 0, 0, 0);
  return date;
};
const dayKey = (value) => {
  const date = new Date(value);
  const pad = (number) => String(number).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};
const parseDayKey = (key) => {
  const [year, month, day] = String(key).split("-").map(Number);
  return new Date(year, month - 1, day);
};
const dayOffset = (value) => Math.round((startOfDay(value) - startOfDay(new Date())) / DAY_MS);
const longDayLabel = (value) => {
  const label = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(value);
  return label.charAt(0).toUpperCase() + label.slice(1);
};
const shortDayLabel = (key) => new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", month: "short" })
  .format(parseDayKey(key)).replace(/\./g, "");
const STANDINGS_CATEGORIES = ["linafoot_l1", "linafoot_l2", "epf_kin"];

export const mountResults = (root, competitionPage = null) => {
  if (!root) return () => {};
  root.dataset.initialized = "true";

  const controller = new AbortController();
  const { signal } = controller;
  root.addEventListener("error", (event) => {
    const image = event.target;
    if (image instanceof HTMLImageElement && (image.classList.contains("club-logo") || image.classList.contains("player-avatar-img"))) {
      image.hidden = true;
      const fallback = image.previousElementSibling;
      if (fallback) fallback.hidden = false;
    }
  }, { capture: true, signal });
  const list = root.querySelector("#matchList");
  const notice = root.querySelector("#resultsNotice");
  const count = root.querySelector("#liveMatchCount");
  const resultsTitle = root.querySelector("#resultsTitle");
  const resultsSubtitle = root.querySelector(".live-center-subtitle");
  const detailPage = document.getElementById("matchDetailPage");
  const detailPageContent = detailPage?.querySelector(".match-detail-page-content");
  const detailModal = detailPage;
  const detailDialog = detailPageContent;
  const matchesTab = root.querySelector("#matchesTab");
  const standingsTab = root.querySelector("#standingsTab");
  const matchesPanel = root.querySelector("#matchesPanel");
  const standingsPanel = root.querySelector("#standingsPanel");
  const topScorersView = root.querySelector("#topScorersView");
  const standingsCompetition = root.querySelector("#standingsCompetition");
  const standingsGroup = root.querySelector("#standingsGroup");
  const standingsContainer = root.querySelector("#standingsContainer");
  const topScorersContainer = root.querySelector("#topScorersContainer");
  const standingsToolbar = root.querySelector(".standings-toolbar");
  const linafootLeague = root.querySelector("#linafootLeague");
  const linafootLeagueLabel = root.querySelector('label[for="linafootLeague"]');
  const linafootGroup = root.querySelector("#linafootGroup");
  const linafootControls = root.querySelector(".linafoot-controls");
  const epfKinControls = root.querySelector("#epfKinControls");
  const epfKinSeries = root.querySelector("#epfKinSeries");
  const disciplineCompetitionControls = root.querySelector("#disciplineCompetitionControls");
  const playersTab = root.querySelector("#playersTab");
  const playersPanel = root.querySelector("#playersPanel");
  const playersContainer = root.querySelector("#playersContainer");
  const playersSearch = root.querySelector("#playersSearch");
  const playersPosition = root.querySelector("#playersPosition");
  const statusFilters = root.querySelector(".match-status-filters");
  const liveFilterButton = root.querySelector('[data-status="live"]');
  const playerModal = document.getElementById("playerModal");
  const playerModalBody = document.getElementById("playerModalBody");
  
  const layout = competitionPage?.layout || (competitionPage ? "events" : "live");
  const isLiveCenter = layout === "live";
  const isAllLayout = layout === "rencontres";
  const isPwaRencontres = isAllLayout && document.body.classList.contains("pwa-standalone");
  root.classList.toggle("is-rencontres", isAllLayout);
  root.classList.toggle("is-live-center", isLiveCenter);
  root.classList.toggle("is-compact", !isLiveCenter);
  const allTabs = [matchesTab, standingsTab, topScorersView, playersTab];
  const markTab = (active) => allTabs.forEach((tab) => {
    const isActive = tab === active;
    tab.classList.toggle("is-active", isActive);
    tab.setAttribute("aria-selected", String(isActive));
  });
  const showPanel = (panel) => [matchesPanel, standingsPanel, playersPanel].forEach((item) => { item.hidden = item !== panel; });
  let players = [];
  let playersLoaded = false;
  let playerReturnFocus;
  let activePlayerId;
  let matches = [];
  let standings = [];
  let standingsMode = "teams";
  let competitionFilter = isAllLayout ? "linafoot_l1" : (competitionPage?.competition || "linafoot_l1");
  let selectedDisciplineCompetition = "";
  let sportFilter = "football";
  let footballScope = "all";
  let sportSwitchEl = null;
  let statusFilter = "all";
  let clubFilter = null;
  const roundMode = layout === "league";
  let activeView = "matches";
  let realtimeChannel;
  let standingsChannel;
  let buteursChannel;
  let refreshTimer;
  let stopped = false;
  const previousLocalScores = new Map();
  const recentGoalIds = new Set();
  const matchDetailsCache = new Map();
  let matchDetailReturnFocus;
  let previousPageScrollY = 0;
  let activeDetailMatchId;

  // Navigation par date (page Rencontres uniquement)
  let selectedDay = startOfDay(new Date());
  let dateNavEl = null;

  const syncDateNav = () => {
    if (!dateNavEl) return;
    const offset = dayOffset(selectedDay);
    dateNavEl.querySelector("#matchDatepicker").value = dayKey(selectedDay);
    const dateLabel = offset === 0
      ? "Aujourd’hui"
      : offset === -1
        ? "Hier"
        : offset === 1
          ? "Demain"
          : longDayLabel(selectedDay);
    dateNavEl.querySelector("#matchDateLabel").textContent = dateLabel;
    dateNavEl.querySelector("#matchDateLabel").setAttribute("aria-label", `Choisir une date, ${dateLabel}`);
  };

  const setSelectedDay = (day) => {
    selectedDay = startOfDay(day);
    clubFilter = null;
    syncDateNav();
    renderMatches();
  };

  root.querySelectorAll("#matchDateNavigation").forEach((element) => element.remove());
  if (isAllLayout && matchesPanel && statusFilters) {
    dateNavEl = document.createElement("div");
    dateNavEl.id = "matchDateNavigation";
    dateNavEl.className = "match-date-navigation";
    dateNavEl.setAttribute("role", "group");
    dateNavEl.setAttribute("aria-label", "Naviguer par date");
    dateNavEl.innerHTML = `
      <div class="date-nav-row">
        <button type="button" class="date-nav-arrow" data-date-step="-1" aria-label="Jour précédent">&#8249;</button>
        <div class="date-nav-quick">
          <button type="button" class="date-nav-label" id="matchDateLabel" aria-live="polite"></button>
          <input type="date" id="matchDatepicker" class="date-nav-picker" tabindex="-1" aria-label="Choisir une date" />
        </div>
        <button type="button" class="date-nav-arrow" data-date-step="1" aria-label="Jour suivant">&#8250;</button>
      </div>
      `;
    matchesPanel.insertBefore(dateNavEl, statusFilters);
    syncDateNav();

    dateNavEl.addEventListener("click", (event) => {
      const step = event.target.closest("[data-date-step]");
      if (step) {
        setSelectedDay(new Date(selectedDay.getFullYear(), selectedDay.getMonth(), selectedDay.getDate() + Number(step.dataset.dateStep)));
        return;
      }
      if (event.target.closest("#matchDateLabel")) {
        const picker = dateNavEl.querySelector("#matchDatepicker");
        if (typeof picker.showPicker === "function") picker.showPicker();
        else picker.click();
      }
    }, { signal });
    dateNavEl.querySelector("#matchDatepicker").addEventListener("change", (event) => {
      if (event.target.value) setSelectedDay(parseDayKey(event.target.value));
    }, { signal });
    list.addEventListener("click", (event) => {
      const jump = event.target.closest("[data-date-jump]");
      if (jump) setSelectedDay(parseDayKey(jump.dataset.dateJump));
    }, { signal });
  }

    const setDetailRank = (element, position, total) => {
    if (!Number.isFinite(position) || position < 1) {
      element.textContent = "Rang indisponible";
      element.className = "match-rank-badge";
      return;
    }
    element.textContent = `${position}${position === 1 ? "er" : "e"}`;
    const rankClass = position <= 4 ? "is-positive" : total >= 4 && position >= total - 3 ? "is-negative" : "";
    element.className = `match-rank-badge ${rankClass}`;
  };

  const normalizeDetailStandings = (rows) => rows.map((row) => ({
    team_id: row.club?.id ?? row.club_id ?? row.equipe_id ?? null,
    team: row.club?.nom || row.equipe || row.equipe_nom || row.team || row.nom || "",
    logo: row.club?.logo_url || row.logo_url || "",
    group: row.groupe || row.serie || "",
    position: row.position ?? row.rang ?? null,
    played: row.joues ?? row.matches_played ?? null,
    won: row.gagnes ?? row.victoires ?? row.wins ?? null,
    draw: row.nuls ?? row.draws ?? null,
    lost: row.defaites ?? row.losses ?? null,
    goal_difference: row.difference_buts ?? row.goal_difference ?? null,
    points: row.points ?? row.pts ?? null
  }));

  const fetchSupabaseMatchStandings = async (match) => {
    const rows = match.source === "epf_kin"
      ? await fetchEpfKinStandings("2026-2027", match.serie)
      : ["linafoot_l1", "linafoot_l2"].includes(match.competition_category)
        ? await getClassement(match.ligue || (match.competition_category === "linafoot_l2" ? "L2" : "L1"), match.groupe || linafootGroup.value)
        : await fetchClassement(match.competition, match.groupe || "");
    return normalizeDetailStandings(rows);
  };

  const addSupabaseMatchStandings = async (match, details) => {
    try {
      return { ...details, rankings: await fetchSupabaseMatchStandings(match) };
    } catch (error) {
      console.error("Impossible de charger le classement associé au match.", error);
      return { ...details, rankings: [], warnings: [...(details.warnings || []), "standings"] };
    }
  };

  const loadMatchDetails = (match) => {
    if (!matchDetailsCache.has(match.id)) {
      const providerDetailsRequest = match.source === "local"
        ? fetchLocalMatchDetails(match).then((details) => addSupabaseMatchStandings(match, details))
        : match.source === "epf_kin"
          ? fetchEpfKinMatchDetails(match).then((details) => addSupabaseMatchStandings(match, details))
          : fetchMatchDetails(match.id);
      const detailsRequest = Promise.allSettled([
        providerDetailsRequest,
        fetchHistoricalMatchConfrontation(match)
      ]).then(([providerResult, historyResult]) => {
        const history = historyResult.status === "fulfilled" ? historyResult.value : {
          history: [],
          history_summary: null,
          history_source: "Base de données Historical Matches",
          history_updated_through: "",
          history_verification_status: "unverified",
          history_scope: ""
        };
        if (historyResult.status === "rejected") {
          console.warn("Impossible de charger les confrontations depuis Historical Matches.", historyResult.reason);
        }
        if (providerResult.status === "rejected") {
          if (historyResult.status === "rejected") throw providerResult.reason;
          console.warn("Détails du fournisseur indisponibles ; affichage des confrontations de Historical Matches.", providerResult.reason);
          return {
            venue: match.stade || "",
            referee: "",
            events: [],
            scorers: [],
            scorers_status: "pending",
            lineups: { home: null, away: null },
            rankings: [],
            highlights_url: "",
            highlights_thumbnail_url: "",
            warnings: ["provider-details-unavailable"],
            ...history
          };
        }
        return {
          ...providerResult.value,
          ...history,
          warnings: [
            ...(providerResult.value.warnings || []),
            ...(historyResult.status === "rejected" ? ["historical-matches-unavailable"] : [])
          ]
        };
      });
      matchDetailsCache.set(match.id, detailsRequest);
    }
    return matchDetailsCache.get(match.id);
  };

  const eventMinuteLabel = (event) => {
    if (!Number.isFinite(event.elapsed)) return "";
    return `${event.elapsed}${Number.isFinite(event.extra) && event.extra > 0 ? `+${event.extra}` : ""}'`;
  };

  const normalizeTeamName = (name) => String(name || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\b(fc|cf|afc|sc|ac)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .sort()
    .join(" ");

  const renderScorers = (match, scorers, status, loading = false) => {
    const homeElement = detailModal.querySelector("#matchDetailHomeScorers");
    const awayElement = detailModal.querySelector("#matchDetailAwayScorers");
    const statusElement = detailModal.querySelector("#matchDetailScorerText");
    const homeName = normalizeTeamName(match.equipe_domicile);
    const awayName = normalizeTeamName(match.equipe_visiteur);
    const homeScorers = [];
    const awayScorers = [];
    for (const scorer of scorers) {
      const team = normalizeTeamName(scorer.team || scorer.equipe);
      const label = `${scorer.joueur || scorer.player || "Buteur"}${eventMinuteLabel(scorer) ? ` ${eventMinuteLabel(scorer)}` : ""}`;
      if (team && team === homeName) homeScorers.push(label);
      else if (team && team === awayName) awayScorers.push(label);
    }
    homeElement.innerHTML = homeScorers.map((scorer) => `<span>${escapeHtml(scorer)}</span>`).join("");
    awayElement.innerHTML = awayScorers.map((scorer) => `<span>${escapeHtml(scorer)}</span>`).join("");
    const hasScorers = homeScorers.length > 0 || awayScorers.length > 0;
    statusElement.hidden = hasScorers;
    statusElement.textContent = hasScorers
      ? ""
      : loading
        ? "Chargement des buteurs…"
        : status === "none"
          ? "Aucun but inscrit dans ce match."
          : status === "unavailable"
            ? "Le fournisseur n’a pas transmis les noms des buteurs."
            : status === "pending"
              ? "Les buteurs ne sont pas encore disponibles."
              : "Buteurs non renseignés par le fournisseur pour ce match.";
  };

  const renderMatchEvent = (event) => {
    const minute = eventMinuteLabel(event);
    const labels = {
      goal: "But",
      Goal: "But",
      booking: "Carton",
      Card: "Carton",
      substitution: "Remplacement",
      subst: "Remplacement"
    };
    const description = [
      labels[event.type] || event.type || "Événement",
      event.player,
      event.detail,
      event.assist ? `Passe décisive : ${event.assist}` : ""
    ].filter(Boolean).join(" · ");
    return `<li>${minute ? `<strong>${escapeHtml(minute)}</strong> ` : ""}${escapeHtml(description)}${event.team ? ` <span>— ${escapeHtml(event.team)}</span>` : ""}</li>`;
  };

  const lineupPositionLabel = (position) => ({
    G: "Gardien",
    GK: "Gardien",
    D: "Défenseur",
    DF: "Défenseur",
    M: "Milieu de terrain",
    MF: "Milieu de terrain",
    F: "Attaquant",
    FW: "Attaquant"
  }[String(position || "").toUpperCase()] || position || "Poste non renseigné");

  const renderLineup = (lineup, events = [], teamName = "") => {
    if (!lineup) return `<p class="match-detail-empty">La composition n’a pas été communiquée.</p>`;
    const players = Array.isArray(lineup.players) ? lineup.players : [];
    const teamKey = normalizeTeamName(teamName);
    const statusIcons = (player) => {
      const playerKey = normalizeTeamName(player.name);
      const related = events.filter((event) => normalizeTeamName(event.player) === playerKey
        && (!event.team || !teamKey || normalizeTeamName(event.team) === teamKey));
      const statuses = new Map();
      related.forEach((event) => {
        const type = String(event.type || "").toLowerCase();
        const detail = String(event.detail || "").toLowerCase();
        const status = type.includes("goal") ? ["⚽", "But"]
          : type.includes("card") || type.includes("booking")
            ? /red|rouge/.test(`${type} ${detail}`) ? ["🟥", "Carton rouge"] : ["🟨", "Carton jaune"]
            : type.includes("sub") ? ["↕", "Remplacement"]
              : type.includes("injur") || detail.includes("injur") ? ["✚", "Blessure"] : null;
        if (status) statuses.set(status[1], status[0]);
      });
      return [...statuses].map(([label, icon]) => `<span class="match-player-status" role="img" aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}">${icon}</span>`).join("");
    };
    const playerList = (items) => items.length
      ? `<ul class="match-detail-player-list">${items.map((player) => {
        const name = player.name || "Joueur";
        const photo = safeHttpUrl(player.photo_url || player.photo || player.image);
        const position = lineupPositionLabel(player.position);
        const number = player.number === null || player.number === undefined || player.number === "" ? "" : ` n°${player.number}`;
        return `<li class="match-player-row">
          <span class="match-player-avatar">${photo ? `<img src="${escapeHtml(photo)}" alt="" loading="lazy">` : `<span aria-hidden="true">${escapeHtml(name.slice(0, 1).toUpperCase())}</span>`}</span>
          <span class="match-player-copy"><strong>${escapeHtml(name)}</strong><small>${escapeHtml(`${position}${number}`)}</small></span>
          <span class="match-player-statuses">${statusIcons(player)}</span>
        </li>`;
      }).join("")}</ul>`
      : `<p class="match-detail-empty">Aucun joueur communiqué.</p>`;
    const starters = players.filter((player) => !player.substitute);
    const substitutes = players.filter((player) => player.substitute);
    return `${lineup.formation ? `<p class="match-detail-formation">Formation <strong>${escapeHtml(lineup.formation)}</strong></p>` : ""}
      <section class="match-lineup-group"><h5>Titulaires</h5>${playerList(starters)}</section>
      <section class="match-lineup-group"><h5>Banc</h5>${playerList(substitutes)}</section>
      <section class="match-lineup-coach"><h5>Entraîneur</h5><p>${escapeHtml(lineup.coach || "Non renseigné")}</p></section>`;
  };

  const normalizeHistoryTeam = (team) => {
    const normalized = String(team || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
    if (/^(daring club motema pembe( de kinshasa)?|dc motema pembe|dcmp)$/.test(normalized)) return "dcmp";
    if (/^(oc|olympique club) renaissance( du congo)?$/.test(normalized)) return "oc renaissance";
    return ["congo dr", "congo dem rep", "congo democratic republic", "democratic republic of congo", "democratic republic of the congo", "congo kinshasa", "drc", "zaire"].includes(normalized)
      ? "dr congo"
      : normalized;
  };

  const historyFlagCodes = new Map(Object.entries({
    "argentina": "AR", "australia": "AU", "belgium": "BE", "brazil": "BR", "bresil": "BR",
    "cameroon": "CM", "cameroun": "CM", "canada": "CA", "chile": "CL", "china": "CN",
    "colombia": "CO", "congo": "CG", "dr congo": "CD", "cote d ivoire": "CI", "ivory coast": "CI",
    "croatia": "HR", "democratic republic of congo": "CD", "egypt": "EG", "england": "GB",
    "france": "FR", "germany": "DE", "ghana": "GH", "italy": "IT", "japan": "JP",
    "kenya": "KE", "mali": "ML", "mexico": "MX", "morocco": "MA", "maroc": "MA",
    "netherlands": "NL", "nigeria": "NG", "portugal": "PT", "senegal": "SN", "south africa": "ZA",
    "south korea": "KR", "spain": "ES", "tunisia": "TN", "united states": "US", "usa": "US",
    "uruguay": "UY", "zambia": "ZM", "zimbabwe": "ZW"
  }));
  const historyTeamMark = (team, logo = "") => {
    const normalized = normalizeHistoryTeam(team);
    const code = historyFlagCodes.get(normalized);
    const safeLogo = safeHttpUrl(logo);
    const fallback = code
      ? [...code].map((letter) => String.fromCodePoint(letter.charCodeAt(0) + 127397)).join("")
      : escapeHtml(String(team || "?").slice(0, 1).toUpperCase());
    const flagClass = code && !safeLogo ? " is-flag" : "";
    return `<span class="match-history-team-mark${flagClass}" aria-hidden="true"><span class="match-history-team-fallback"${safeLogo ? " hidden" : ""}>${fallback}</span>${safeLogo ? `<img class="club-logo match-detail-club-logo" src="${escapeHtml(safeLogo)}" alt="" loading="lazy">` : ""}</span>`;
  };

  const renderHistory = (history, match) => history.length
    ? [...history].sort((first, second) => String(second.date || "").localeCompare(String(first.date || ""))).map((item) => {
      const date = item.date ? formatMatchDate(item.date) : "Date non renseignée";
      const hasScore = item.home_score !== null && item.home_score !== undefined
        && item.away_score !== null && item.away_score !== undefined;
      const isDraw = hasScore && Number(item.home_score) === Number(item.away_score);
      const selectedHome = normalizeHistoryTeam(match.equipe_domicile);
      const recordHome = normalizeHistoryTeam(item.home);
      const recordAway = normalizeHistoryTeam(item.away);
      const selectedHomeWon = hasScore && !isDraw && (
        (recordHome === selectedHome && Number(item.home_score) > Number(item.away_score))
        || (recordAway === selectedHome && Number(item.away_score) > Number(item.home_score))
      );
      const resultClass = !hasScore ? "" : isDraw ? "is-draw" : selectedHomeWon ? "is-home-win" : "is-away-win";
      const resultLabel = !hasScore ? "Score indisponible" : isDraw ? "Match nul" : selectedHomeWon
        ? `Victoire ${match.equipe_domicile}`
        : `Victoire ${match.equipe_visiteur}`;
      const home = item.home || "Équipe à confirmer";
      const away = item.away || "Équipe à confirmer";
      return `<li class="match-history-card ${resultClass}">
        <div class="match-history-meta"><time>${escapeHtml(date)}</time>${item.competition ? `<span>${escapeHtml(item.competition)}</span>` : ""}</div>
        <div class="match-history-scoreline"><strong><span class="match-history-team-name">${escapeHtml(home)}</span>${historyTeamMark(home, item.home_logo)}</strong><span class="match-history-score">${hasScore ? `${escapeHtml(item.home_score)} <i>–</i> ${escapeHtml(item.away_score)}` : "– : –"}</span><strong>${historyTeamMark(away, item.away_logo)}<span class="match-history-team-name">${escapeHtml(away)}</span></strong></div>
        <span class="match-history-outcome">${escapeHtml(resultLabel)}</span>
      </li>`;
    }).join("")
    : `<li class="match-detail-empty match-history-empty">Aucune confrontation antérieure n’est recensée dans les archives pour ces équipes.</li>`;

  const renderHistorySummary = (summary, match, details) => {
    const verificationLabels = {
      verified: "confirmé dans l’archive",
      single_source: "source unique dans l’archive",
      unverified: "non vérifié dans l’archive",
      conflict: "en conflit dans l’archive"
    };
    const historySourceNote = details.history_source === "Base de données Historical Matches"
      ? ""
      : `<small>Source : ${escapeHtml(details.history_source || "Open Football")}${details.history_verification_status ? ` · ${escapeHtml(verificationLabels[details.history_verification_status] || "statut non vérifié")}` : ""} · données jusqu’au ${escapeHtml(details.history_updated_through || "date non renseignée")}.</small>${details.history_scope ? `<small>${escapeHtml(details.history_scope)}</small>` : ""}`;
    const played = Number(summary?.played);
    if (!Number.isFinite(played) || played <= 0) {
      return `<div class="match-history-overview is-empty">
        <div><span class="match-history-kicker">HISTORIQUE FACE-À-FACE</span><h4>Bilan face-à-face</h4>
        <p>${details.history.length
          ? `${details.history.length} confrontation${details.history.length === 1 ? "" : "s"} affichée${details.history.length === 1 ? "" : "s"} ; le bilan global n’est pas disponible.`
          : "Aucune rencontre antérieure entre ces équipes n’est recensée dans l’archive."}</p></div>
        ${historySourceNote}
      </div>`;
    }
    const plural = (count, singular, pluralForm) => `${count} ${count === 1 ? singular : pluralForm}`;
    const toCount = (value) => {
      const count = Number(value);
      return Number.isFinite(count) ? Math.max(0, count) : 0;
    };
    const metrics = [
      { label: `Victoires ${match.equipe_domicile}`, count: toCount(summary.home_wins), className: "is-home" },
      { label: "Matchs nuls", count: toCount(summary.draws), className: "is-draw" },
      { label: `Victoires ${match.equipe_visiteur}`, count: toCount(summary.away_wins), className: "is-away" }
    ];
    const homeWins = metrics[0].count;
    const draws = metrics[1].count;
    const awayWins = metrics[2].count;
    return `<div class="match-history-overview">
      <div class="match-history-overview-heading"><div><span class="match-history-kicker">HISTORIQUE FACE-À-FACE</span><h4>Historique des matchs</h4><span class="match-history-total">${plural(played, "match", "matchs")}</span></div></div>
      <div class="match-history-score-summary">
        <div><strong class="match-history-summary-team">${historyTeamMark(match.equipe_domicile, match.logo_domicile)}<span>${escapeHtml(match.equipe_domicile)}</span></strong><span>${homeWins} victoire${homeWins > 1 ? "s" : ""}</span></div>
        <div class="match-history-draw-count"><strong>${draws}</strong><span>Matchs nuls</span></div>
        <div><strong class="match-history-summary-team">${historyTeamMark(match.equipe_visiteur, match.logo_visiteur)}<span>${escapeHtml(match.equipe_visiteur)}</span></strong><span>${awayWins} victoire${awayWins > 1 ? "s" : ""}</span></div>
      </div>
      <div class="match-history-comparison" role="img" aria-label="${homeWins} victoire(s) ${match.equipe_domicile}, ${draws} match(s) nul(s), ${awayWins} victoire(s) ${match.equipe_visiteur}">
        <span class="is-home" style="flex-grow:${homeWins}"></span><span class="is-draw" style="flex-grow:${draws}"></span><span class="is-away" style="flex-grow:${awayWins}"></span>
      </div>
      <p class="match-history-source">Les ${details.history.length} confrontations les plus récentes sont affichées.</p>
      ${historySourceNote}
    </div>`;
  };

  const renderCompetitionStandings = (rankings, match) => {
    if (!rankings.length) {
      return `<p class="match-detail-empty">Le classement de cette compétition n’est pas disponible auprès de l’API pour le moment.</p>`;
    }
    const grouped = rankings.some((row) => row.group);
    const normalizeName = (value) => String(value || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/\b(fc|cf|afc|sc|ac)\b/g, " ")
      .replace(/[^a-z0-9]+/g, " ")
      .trim()
      .split(/\s+/)
      .sort()
      .join(" ");
    const sortedRankings = [...rankings].sort((first, second) => {
      const groupOrder = String(first.group || "").localeCompare(String(second.group || ""));
      if (groupOrder) return groupOrder;
      const firstPosition = Number(first.position);
      const secondPosition = Number(second.position);
      if (Number.isFinite(firstPosition) && Number.isFinite(secondPosition)) return firstPosition - secondPosition;
      if (Number.isFinite(firstPosition)) return -1;
      if (Number.isFinite(secondPosition)) return 1;
      return String(first.team || "").localeCompare(String(second.team || ""));
    });
    const isMatchTeam = (row, side) => (
      (row.team_id !== null && row.team_id !== undefined
        && String(row.team_id) === String(match[`${side}_team_id`]))
      || normalizeName(row.team) === normalizeName(match[side === "home" ? "equipe_domicile" : "equipe_visiteur"])
    );
    return `<div class="match-detail-standings-scroll"><table class="match-detail-standings">
      <thead><tr><th>#</th>${grouped ? "<th>Groupe</th>" : ""}<th>Équipe</th><th>MJ</th><th>V</th><th>N</th><th>D</th><th>Diff.</th><th>Pts</th></tr></thead>
      <tbody>${sortedRankings.map((row, index) => {
        const team = row.team || "Équipe";
        const position = Number(row.position);
        const rank = Number.isFinite(position) && position > 0 ? position : index + 1;
        const initials = escapeHtml(team.slice(0, 1).toUpperCase());
        const logo = `<span class="match-detail-standings-logo-slot"><span class="match-detail-standings-logo-fallback"${row.logo ? " hidden" : ""}>${initials}</span>${row.logo ? `<img class="club-logo match-detail-standings-logo" src="${escapeHtml(row.logo)}" alt="" loading="lazy">` : ""}</span>`;
        const rowClass = isMatchTeam(row, "home") || isMatchTeam(row, "away") ? "match-detail-standings-match-team" : "";
        return `<tr class="${rowClass}">
          <td><span class="match-detail-standings-position">${rank}</span></td>
          ${grouped ? `<td>${escapeHtml(row.group || "—")}</td>` : ""}
          <th scope="row"><span class="match-detail-standings-team club-link"${clubLinkAttrs(team)}>${logo}<span>${escapeHtml(team)}</span></span></th>
          <td>${formatStandingNumber(row.played)}</td>
          <td>${formatStandingNumber(row.won)}</td>
          <td>${formatStandingNumber(row.draw)}</td>
          <td>${formatStandingNumber(row.lost)}</td>
          <td>${formatStandingNumber(row.goal_difference)}</td>
          <td><strong>${formatStandingNumber(row.points)}</strong></td>
        </tr>`;
      }).join("")}</tbody>
    </table></div>`;
  };

  const formatStandingNumber = (value) => {
    const number = Number(value);
    return value === null || value === undefined || value === "" || !Number.isFinite(number)
      ? "—"
      : String(number);
  };

  const safeHttpUrl = (value) => {
    if (typeof value !== "string" || !value.trim()) return "";
    try {
      const url = new URL(value, window.location.origin);
      return ["http:", "https:"].includes(url.protocol) ? url.href : "";
    } catch {
      return "";
    }
  };

  const videoThumbnailFromUrl = (value) => {
    const safeUrl = safeHttpUrl(value);
    if (!safeUrl) return "";
    try {
      const url = new URL(safeUrl);
      let videoId = "";
      if (url.hostname === "youtu.be" || url.hostname.endsWith(".youtu.be")) {
        videoId = url.pathname.split("/").filter(Boolean)[0] || "";
      } else if (url.hostname === "youtube.com" || url.hostname.endsWith(".youtube.com")) {
        videoId = url.searchParams.get("v")
          || url.pathname.match(/^\/(?:embed|shorts|live)\/([^/]+)/)?.[1]
          || "";
      }
      return /^[A-Za-z0-9_-]{11}$/.test(videoId)
        ? `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`
        : "";
    } catch {
      return "";
    }
  };

  let matchVideoRequestId = 0;
  const renderMatchHighlights = async (match, details = {}) => {
    const requestId = ++matchVideoRequestId;
    const highlightLink = detailModal.querySelector("#matchDetailHighlightLink");
    const highlightImage = detailModal.querySelector("#matchDetailHighlightImage");
    const fallback = detailModal.querySelector("#matchDetailHighlightFallback");
    const videoUrl = safeHttpUrl(details.highlights_url || match.resume_video_url);
    const action = detailModal.querySelector("#matchDetailHighlightAction");
    highlightLink.hidden = true;
    highlightLink.removeAttribute("href");
    highlightLink.removeAttribute("target");
    delete highlightLink.dataset.tvLiveId;
    highlightImage.hidden = true;
    highlightImage.removeAttribute("src");
    fallback.hidden = true;

    let liveContent = null;
    if (supabase) {
      try {
        const { data, error } = await supabase
          .from("tv_contenus")
          .select("id,miniature_url")
          .eq("match_id", String(match.id))
          .eq("type", "direct")
          .eq("statut", "en_direct")
          .eq("publie", true)
          .order("debut", { ascending: false, nullsFirst: false })
          .order("created_at", { ascending: false })
          .limit(1);
        if (error) console.error("Impossible de vérifier le direct Masano TV lié au match.", error);
        else liveContent = data?.[0] || null;
      } catch (error) {
        console.error("Impossible de vérifier le direct Masano TV lié au match.", error);
      }
    }
    if (requestId !== matchVideoRequestId || activeDetailMatchId !== match.id || detailModal.hidden) return;

    const isLive = Boolean(liveContent);
    const thumbnailUrl = isLive
      ? safeHttpUrl(liveContent.miniature_url)
      : safeHttpUrl(details.highlights_thumbnail_url || details.thumbnail_url || match.resume_video_thumbnail)
        || videoThumbnailFromUrl(videoUrl);
    const displayUrl = isLive ? "#tv" : videoUrl;
    if (!displayUrl) return;

    highlightLink.href = displayUrl;
    if (isLive) {
      highlightLink.dataset.tvLiveId = String(liveContent.id);
      highlightLink.setAttribute("aria-label", `Regarder le match : ${match.equipe_domicile} contre ${match.equipe_visiteur}`);
      action.textContent = "Regarder le match";
    } else {
      highlightLink.target = "_blank";
      highlightLink.setAttribute("rel", "noopener noreferrer");
      highlightLink.setAttribute("aria-label", "Ouvrir le résumé du match");
      action.textContent = "Voir le résumé du match";
    }
    highlightImage.hidden = !thumbnailUrl;
    if (thumbnailUrl) highlightImage.src = thumbnailUrl;
    fallback.hidden = Boolean(thumbnailUrl);
    fallback.textContent = `${match.equipe_domicile} · ${match.equipe_visiteur}`;
    highlightLink.hidden = false;
  };

  const hasScoreValue = (value) => value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value));

  const teamResults = (teamName, match) => {
    const key = normalizeTeamName(teamName);
    const limit = matchTime(match) ?? Infinity;
    return matches
      .filter((item) => String(item.id) !== String(match.id)
        && item.statut === "finished"
        && hasScoreValue(item.score_domicile) && hasScoreValue(item.score_visiteur)
        && (matchTime(item) ?? Infinity) < limit
        && (normalizeTeamName(item.equipe_domicile) === key || normalizeTeamName(item.equipe_visiteur) === key))
      .sort((first, second) => -byDateAsc(first, second))
      .map((item) => {
        const isHome = normalizeTeamName(item.equipe_domicile) === key;
        const own = Number(isHome ? item.score_domicile : item.score_visiteur);
        const other = Number(isHome ? item.score_visiteur : item.score_domicile);
        return {
          code: own > other ? "V" : own < other ? "D" : "N",
          opponent: isHome ? item.equipe_visiteur : item.equipe_domicile,
          score: `${item.score_domicile} – ${item.score_visiteur}`,
          home: isHome,
          date: item.date_match,
          competition: item.competition || ""
        };
      });
  };

  const renderFormStats = (match) => {
    const dotClass = { V: "is-win", N: "is-draw", D: "is-loss" };
    const dotLabel = { V: "Victoire", N: "Match nul", D: "Défaite" };
    const shortDate = (date) => {
      const parsed = new Date(date);
      return Number.isNaN(parsed.getTime()) ? "" : new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short" }).format(parsed);
    };
    const block = (teamName) => {
      const results = teamResults(teamName, match);
      if (!results.length) {
        return `<section class="match-form-team"><h4>${escapeHtml(teamName)}</h4><p class="match-detail-empty">Aucun match joué n’est enregistré pour cette équipe.</p></section>`;
      }
      const form = results.slice(0, 5);
      const count = (code) => results.filter((item) => item.code === code).length;
      const wins = count("V");
      const draws = count("N");
      const losses = count("D");
      const total = results.length;
      const segment = (value, cls, label) => value ? `<span class="match-record-seg ${cls}" style="flex-grow:${value}" title="${label} : ${value}"></span>` : "";
      const dots = [...form].reverse()
        .map((item) => `<span class="match-form-dot ${dotClass[item.code]}" title="${dotLabel[item.code]}">${item.code}</span>`).join("");
      const rows = form.map((item) => `<li>
        <span class="match-form-dot ${dotClass[item.code]}" title="${dotLabel[item.code]}">${item.code}</span>
        <span class="match-form-opponent"><strong>${item.home ? "" : "@ "}${escapeHtml(item.opponent)}</strong><small>${escapeHtml([shortDate(item.date), item.competition].filter(Boolean).join(" · "))}</small></span>
        <span class="match-form-score">${escapeHtml(item.score)}</span>
      </li>`).join("");
      return `<section class="match-form-team">
        <header><h4>${escapeHtml(teamName)}</h4><span class="match-form-tally">${total} match${total > 1 ? "s" : ""} joué${total > 1 ? "s" : ""}</span></header>
        <div class="match-record" role="img" aria-label="${wins} victoire${wins > 1 ? "s" : ""}, ${draws} nul${draws > 1 ? "s" : ""}, ${losses} défaite${losses > 1 ? "s" : ""}">
          <div class="match-record-bar">${segment(wins, "is-win", "Victoires")}${segment(draws, "is-draw", "Nuls")}${segment(losses, "is-loss", "Défaites")}</div>
          <dl class="match-record-legend">
            <div class="is-win"><dd>${wins}</dd><dt>Victoires</dt></div>
            <div class="is-draw"><dd>${draws}</dd><dt>Nuls</dt></div>
            <div class="is-loss"><dd>${losses}</dd><dt>Défaites</dt></div>
          </dl>
        </div>
        <h5 class="match-form-subtitle">5 derniers matchs</h5>
        <div class="match-form-dots" role="img" aria-label="Résultats des ${form.length} derniers matchs, du plus ancien au plus récent">${dots}</div>
        <ul class="match-form-list">${rows}</ul>
      </section>`;
    };
    return `<div class="match-form-grid">${block(match.equipe_domicile)}${block(match.equipe_visiteur)}</div>
      <p class="match-form-note">Bilan calculé sur les matchs enregistrés dans la base Masano243. Forme : du plus ancien (gauche) au plus récent (droite). @ = match à l’extérieur.</p>`;
  };

  const renderMatchDetails = (match, details) => {
    const venue = details.venue || match.stade;
    detailModal.querySelector("#matchDetailVenue").textContent = venue || "Lieu non renseigné";
    const events = details.events;
    detailModal.querySelector("#matchDetailTimeline").innerHTML = events.length
      ? events.map(renderMatchEvent).join("")
      : `<li class="match-detail-empty">${match.statut === "upcoming" ? "Le match n’a pas encore commencé." : "Les événements chronologiques ne sont pas disponibles pour ce match."}</li>`;
    const scorers = details.scorers.length ? details.scorers : match.buteurs;
    renderScorers(match, scorers, details.scorers_status);
    detailModal.querySelector("#matchDetailHomeLineup").innerHTML = renderLineup(details.lineups?.home, events, match.equipe_domicile);
    detailModal.querySelector("#matchDetailAwayLineup").innerHTML = renderLineup(details.lineups?.away, events, match.equipe_visiteur);
    detailModal.querySelector("#matchDetailHistorySummary").innerHTML = renderHistorySummary(details.history_summary, match, details);
    detailModal.querySelector("#matchDetailHistory").innerHTML = renderHistory(details.history, match);
    const standingsPanel = detailModal.querySelector("#matchDetailStandings");
    const standings = Array.isArray(details.rankings) ? details.rankings : [];
    standingsPanel.innerHTML = renderCompetitionStandings(standings, match);
    detailModal.querySelector("#matchDetailStandingsTitle").textContent = `Classement · ${match.competition}`;
    detailModal.querySelector("#matchDetailStats").innerHTML = renderFormStats(match);
    void renderMatchHighlights(match, details);
    const homeRank = detailModal.querySelector("#matchDetailHomeRank");
    const awayRank = detailModal.querySelector("#matchDetailAwayRank");
    const rankings = details.rankings || [];
    const normalizeTeam = (name) => String(name || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\b(fc|cf|afc|sc|ac)\b/g, " ").replace(/[^a-z0-9]+/g, " ").trim().split(/\s+/).sort().join(" ");
    const homeRanking = rankings.find((row) => row.team_id === match.home_team_id)
      || rankings.find((row) => normalizeTeam(row.team) === normalizeTeam(match.equipe_domicile));
    const awayRanking = rankings.find((row) => row.team_id === match.away_team_id)
      || rankings.find((row) => normalizeTeam(row.team) === normalizeTeam(match.equipe_visiteur));
    if (rankings.length) {
      const total = rankings.length;
      setDetailRank(homeRank, Number(homeRanking?.position), total);
      setDetailRank(awayRank, Number(awayRanking?.position), total);
    } else if (["international", "leopards", "interclubs"].includes(match.competition_category)) {
      setDetailRank(homeRank, null, 0);
      setDetailRank(awayRank, null, 0);
    }
    const warning = detailModal.querySelector("#matchDetailApiNotice");
    const visibleWarnings = (details.warnings || []).filter((key) => key !== "api-football-fallback");
    warning.hidden = !visibleWarnings.length;
    warning.textContent = visibleWarnings.length
      ? `Informations indisponibles auprès du fournisseur : ${visibleWarnings.map((key) => ({
        events: "événements",
        lineups: "compositions",
        "head-to-head": "confrontations",
        "historical-matches-unavailable": "confrontations (base de données Historical Matches)",
        standings: "classement",
        "api-football-key-required": "buteurs (clé API-Football à configurer dans Vercel)",
        "api-football-fallback": "buteurs (correspondance API-Football impossible)",
        "goal-scorers": "noms des buteurs",
        "thesportsdb-fallback": "détails TheSportsDB",
        "lookuplineup.php": "compositions (TheSportsDB)",
        "lookuptimeline.php": "chronologie (TheSportsDB)",
        "lookupeventstats.php": "statistiques du match (TheSportsDB)",
        "provider-details-unavailable": "détails du fournisseur (confrontations de Historical Matches affichées)"
      })[key] || key).join(", ")}.`
      : "";
  };

  const TOTAL_ROUND_FIELDS = ["journees_total", "total_journees", "nombre_journees", "nb_journees", "rounds_total", "matchdays_total"];
  // « Saison régulière · Journée 15 sur 30 » : la journée vient des données du match,
  // le total vient d'un champ dédié ou, à défaut, du nombre d'équipes (matchs aller-retour).
  const matchSubtitle = (match) => {
    const isLeague = match.source === "local" || match.source === "epf_kin";
    const phase = match.phase || match.stage || match.etape
      || (match.groupe === "PO" ? "Play-offs" : match.source === "local" ? "Saison régulière" : "");
    const round = isLeague ? roundNumberOf(match) : null;
    let total = null;
    for (const field of TOTAL_ROUND_FIELDS) {
      const value = Number.parseInt(match[field], 10);
      if (value > 0) {
        total = value;
        break;
      }
    }
    if (round && !total && match.source === "local" && match.groupe !== "PO") {
      const teams = new Set();
      matches
        .filter((item) => item.source === "local"
          && item.competition === match.competition
          && (item.ligue || "") === (match.ligue || "")
          && (item.groupe || "") === (match.groupe || ""))
        .forEach((item) => {
          teams.add(teamKey(item.equipe_domicile));
          teams.add(teamKey(item.equipe_visiteur));
        });
      if (teams.size >= 4) total = (teams.size - 1) * 2;
    }
    const roundLabel = round ? `Journée ${round}${total && total >= round ? ` sur ${total}` : ""}` : "";
    return [phase, roundLabel].filter(Boolean).join(" · ");
  };

  const openMatchDetail = (match, trigger) => {
    if (!detailModal || !detailDialog) return;
    if (detailModal.hidden) matchDetailReturnFocus = trigger;
    activeDetailMatchId = match.id;
    const standingsTab = detailModal.querySelector("#matchTabStandings");
    standingsTab.hidden = false;
    detailModal.querySelector("#matchDetailStandings").innerHTML = `<p class="match-detail-empty">Chargement du classement…</p>`;
    const homeLogo = detailModal.querySelector("#matchDetailHomeLogo");
    const awayLogo = detailModal.querySelector("#matchDetailAwayLogo");
    const logoMarkup = (name, url) => {
      const initials = escapeHtml(name.slice(0, 1).toUpperCase());
      return `<span aria-hidden="true"${url ? " hidden" : ""}>${initials}</span>${url ? `<img class="match-detail-club-logo" src="${escapeHtml(url)}" alt="" decoding="async" />` : ""}`;
    };
    detailModal.querySelector("#matchDetailTitle").textContent = match.competition;
    const subtitleElement = detailModal.querySelector("#matchDetailSubtitle");
    const subtitle = matchSubtitle(match);
    subtitleElement.textContent = subtitle;
    subtitleElement.hidden = !subtitle;
    detailModal.querySelector("#matchDetailHomeName").textContent = match.equipe_domicile;
    detailModal.querySelector("#matchDetailAwayName").textContent = match.equipe_visiteur;
    homeLogo.innerHTML = logoMarkup(match.equipe_domicile, match.logo_domicile);
    awayLogo.innerHTML = logoMarkup(match.equipe_visiteur, match.logo_visiteur);
    [[homeLogo, match.equipe_domicile], [awayLogo, match.equipe_visiteur]].forEach(([element, name]) => {
      element.classList.add("club-link-logo");
      element.setAttribute("role", "button");
      element.tabIndex = 0;
      element.dataset.clubOpen = name;
      element.setAttribute("aria-label", `Voir les matchs de ${name}`);
      element.title = `Voir les matchs de ${name}`;
    });
    const hasScore = match.score_domicile !== null && match.score_visiteur !== null;
    detailModal.querySelector("#matchDetailScore").textContent = hasScore ? `${match.score_domicile} – ${match.score_visiteur}` : "– : –";
    detailModal.querySelector("#matchDetailStatus").textContent = match.statut === "finished"
      ? "Terminé"
      : match.statut === "live"
        ? (match.minute ? `En cours ${match.minute}'` : "En cours")
        : "À venir";
    detailModal.querySelector("#matchDetailStatus").classList.toggle("is-live", match.statut === "live");
    detailModal.querySelector("#matchDetailDate").textContent = formatMatchDate(match.date_match);
    if (match.source === "epf_kin") {
      setDetailRank(detailModal.querySelector("#matchDetailHomeRank"), null, 0);
      setDetailRank(detailModal.querySelector("#matchDetailAwayRank"), null, 0);
    }
    renderScorers(match, match.buteurs, "unknown", match.source !== "local");
    detailModal.querySelector("#matchDetailTimeline").innerHTML = `<li class="match-detail-empty">${match.statut === "upcoming" ? "Le match n’a pas encore commencé." : "Les événements chronologiques ne sont pas disponibles pour ce match."}</li>`;
    detailModal.querySelector("#matchDetailVenue").textContent = match.stade || "Chargement…";
    detailModal.querySelector("#matchDetailStats").innerHTML = renderFormStats(match);
    detailModal.querySelector("#matchDetailHomeLineupName").textContent = match.equipe_domicile;
    detailModal.querySelector("#matchDetailAwayLineupName").textContent = match.equipe_visiteur;
    detailModal.querySelector("#matchDetailHomeLineup").innerHTML = `<p class="match-detail-empty">Chargement de la composition…</p>`;
    detailModal.querySelector("#matchDetailAwayLineup").innerHTML = `<p class="match-detail-empty">Chargement de la composition…</p>`;
    detailModal.querySelector("#matchDetailHistorySummary").innerHTML = "";
    detailModal.querySelector("#matchDetailHistory").innerHTML = `<li class="match-detail-empty">Chargement des confrontations…</li>`;
    const apiNotice = detailModal.querySelector("#matchDetailApiNotice");
    apiNotice.hidden = true;
    void renderMatchHighlights(match);
    detailModal.querySelectorAll("[data-match-tab]").forEach((tab) => {
      const active = tab.dataset.matchTab === "lineup";
      tab.classList.toggle("is-active", active);
      tab.setAttribute("aria-selected", String(active));
      tab.tabIndex = active ? 0 : -1;
    });
    detailModal.querySelectorAll("[data-match-panel]").forEach((panel) => {
      panel.hidden = panel.dataset.matchPanel !== "lineup";
    });
    if (detailModal.hidden) previousPageScrollY = window.scrollY;
    document.body.classList.add("has-match-detail-page");
    detailModal.hidden = false;
    detailModal.scrollTop = 0;
    detailDialog.focus();
    void loadMatchDetails(match).then((details) => {
      if (activeDetailMatchId === match.id && !detailModal.hidden) renderMatchDetails(match, details);
    }).catch((error) => {
        matchDetailsCache.delete(match.id);
        if (activeDetailMatchId !== match.id || detailModal.hidden) return;
        console.error("Impossible de charger les détails du match.", error);
        renderScorers(match, [], "unknown");
        detailModal.querySelector("#matchDetailScorerText").textContent = "Détails indisponibles : le fournisseur n’a pas répondu.";
        detailModal.querySelector("#matchDetailHomeRank").textContent = "Classement indisponible";
        detailModal.querySelector("#matchDetailAwayRank").textContent = "Classement indisponible";
        detailModal.querySelector("#matchDetailTimeline").innerHTML = `<li class="match-detail-empty">Impossible de charger les événements du match.</li>`;
        detailModal.querySelector("#matchDetailVenue").textContent = match.stade || "Lieu indisponible";
        detailModal.querySelector("#matchDetailHomeLineup").innerHTML = `<p class="match-detail-empty">Impossible de charger la composition.</p>`;
        detailModal.querySelector("#matchDetailAwayLineup").innerHTML = `<p class="match-detail-empty">Impossible de charger la composition.</p>`;
        detailModal.querySelector("#matchDetailHistorySummary").innerHTML = "";
        detailModal.querySelector("#matchDetailHistory").innerHTML = `<li class="match-detail-empty">Impossible de charger les confrontations.</li>`;
        detailModal.querySelector("#matchDetailStandings").innerHTML = `<p class="match-detail-empty">Impossible de charger le classement de la compétition.</p>`;
        const warning = detailModal.querySelector("#matchDetailApiNotice");
        warning.hidden = false;
        warning.textContent = match.source === "local"
          ? `Détails locaux indisponibles : ${error.message}. Vérifiez que supabase_match_details.sql a été exécuté dans Supabase.`
          : error.message;
      });
  };

  const closeMatchDetail = () => {
    if (!detailModal || detailModal.hidden) return;
    detailModal.hidden = true;
    activeDetailMatchId = null;
    document.body.classList.remove("has-match-detail-page");
    window.scrollTo(0, previousPageScrollY);
    matchDetailReturnFocus?.focus();
  };

  const displayNotice = (messages) => {
    notice.hidden = true;
    notice.textContent = "";
    if (messages.length) console.warn("Live Center :", ...messages);
  };

  const sourceErrorMessage = (source, error) => {
    if (source === "local" && error.code === "PGRST205") {
      return "La table public.matchs n’existe pas encore. Exécutez schema.sql dans le SQL Editor du projet Supabase du site.";
    }
    if (source === "epf_kin" && error.code === "PGRST205") {
      return "Les tables EPF-KIN ne sont pas encore créées. Exécutez supabase_epf_kin.sql dans le SQL Editor Supabase.";
    }
    if (source === "international" && error.message?.includes("API_FOOTBALL_API_KEY")) {
      return "Le flux international n’est pas configuré. Ajoutez API_FOOTBALL_API_KEY dans Vercel → Settings → Environment Variables.";
    }
    if (source === "leopards" && error.message?.includes("API_FOOTBALL_API_KEY")) {
      return "Le flux des Léopards n’est pas configuré. Ajoutez API_FOOTBALL_API_KEY dans Vercel → Settings → Environment Variables.";
    }
    const sourceLabel = { local: "Matchs locaux", international: "Matchs internationaux", leopards: "Matchs des Léopards" }[source];
    return `${sourceLabel} : ${error.message}`;
  };

  const inScope = (match) => {
    const category = match.competition_category;
    if (!isAllLayout) return category === competitionFilter;
    if (sportFilter !== "football") return category === sportFilter;
    return FOOTBALL_CATEGORIES.includes(category) && (footballScope === "all" || category === footballScope);
  };

  function updateSportCounts() {
    if (!sportSwitchEl) return;
    const counts = {
      football: matches.filter((match) => FOOTBALL_CATEGORIES.includes(match.competition_category) && matchesDateFilter(match)).length
    };
    ["basketball", "judo", "omnisports", "echo242"].forEach((key) => {
      counts[key] = matches.filter((match) => match.competition_category === key && matchesDateFilter(match)).length;
    });
    sportSwitchEl.querySelectorAll("[data-sport-count]").forEach((badge) => {
      const total = counts[badge.dataset.sportCount];
      badge.textContent = total ? String(total) : "";
      badge.hidden = !total;
    });
  }

  function renderScopePills() {
    let buttons;
    if (sportFilter === "football") {
      buttons = FOOTBALL_SCOPES.map(([value, label]) => {
        const selected = value === footballScope;
        const total = matches.filter((match) => (value === "all"
          ? FOOTBALL_CATEGORIES.includes(match.competition_category)
          : match.competition_category === value) && matchesDateFilter(match)).length;
        return `<button type="button" class="competition-filter${selected ? " is-active" : ""}" role="tab" aria-selected="${selected}" data-football-scope="${value}">${label}${total ? `<span class="pill-count">${total}</span>` : ""}</button>`;
      });
    } else {
      const competitions = [...new Set(matches
        .filter((match) => match.competition_category === sportFilter)
        .map((match) => match.competition)
        .filter(Boolean))].sort();
      if (!competitions.includes(selectedDisciplineCompetition)) selectedDisciplineCompetition = "";
      if (!competitions.length) {
        disciplineCompetitionControls.innerHTML = "";
        disciplineCompetitionControls.hidden = true;
        return;
      }
      buttons = ["", ...competitions].map((competition) => {
        const selected = competition === selectedDisciplineCompetition;
        const label = competition || "Toutes les compétitions";
        return `<button type="button" class="competition-filter${selected ? " is-active" : ""}" role="tab" aria-selected="${selected}" data-discipline-competition="${escapeHtml(competition)}">${escapeHtml(label)}</button>`;
      });
    }
    disciplineCompetitionControls.innerHTML = buttons.join("");
    disciplineCompetitionControls.hidden = false;
  }

  const matchesStatusFilter = (match) => (isLiveCenter
    ? match.statut === "live"
    : statusFilter === "all" || match.statut === statusFilter);

  // Filtre par jour (page Rencontres) : un match live reste visible dans la vue « Aujourd'hui »
  const matchDayKey = (match) => {
    const time = matchTime(match);
    return time === null ? null : dayKey(time);
  };
  const matchesDateFilter = (match) => {
    if (!isAllLayout) return true;
    const selectedKey = dayKey(selectedDay);
    if (matchDayKey(match) === selectedKey) return true;
    return match.statut === "live" && selectedKey === dayKey(new Date());
  };

  const scopedMatches = () => {
    return matches.filter((match) => {
    const matchesCompetition = isLiveCenter || inScope(match);
    const matchesNamedCompetition = !selectedDisciplineCompetition || match.competition === selectedDisciplineCompetition;
    const matchesLeague = isLiveCenter || isAllLayout || match.source !== "local"
      || !match.ligue
      || match.ligue === linafootLeague.value;
    const matchesGroup = isLiveCenter || isAllLayout || match.source !== "local"
      || !match.groupe
      || match.groupe === linafootGroup.value;
    const matchesEpfSeries = isLiveCenter || isAllLayout || match.source !== "epf_kin"
      || match.serie === epfKinSeries.value;
    return matchesCompetition && matchesNamedCompetition && matchesLeague && matchesGroup
      && matchesEpfSeries;
    });
  };

  const filteredMatches = () => scopedMatches().filter((match) => matchesStatusFilter(match) && matchesDateFilter(match));

  const decorateMatch = (match) => {
    const rendered = renderMatch(match, { clubFilter: true, pwaLayout: isPwaRencontres });
    return recentGoalIds.has(match.id)
      ? rendered.replace('class="match-card', 'class="match-card goal-flash')
      : rendered;
  };

  const renderDayView = (items) => {
    const sorted = [...items].sort((a, b) => {
      const liveGap = (b.statut === "live") - (a.statut === "live");
      return liveGap || (matchTime(a) ?? Infinity) - (matchTime(b) ?? Infinity);
    });
    const groups = new Map();
    sorted.forEach((match) => {
      const key = match.competition_category || "other";
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(match);
    });
    return [...groups]
      .sort(([first], [second]) => {
        const firstOrder = MATCH_CATEGORY_ORDER.indexOf(first);
        const secondOrder = MATCH_CATEGORY_ORDER.indexOf(second);
        return (firstOrder < 0 ? MATCH_CATEGORY_ORDER.length : firstOrder)
          - (secondOrder < 0 ? MATCH_CATEGORY_ORDER.length : secondOrder);
      })
      .map(([category, categoryMatches]) => {
        const label = MATCH_CATEGORY_LABELS[category] || "Autres rencontres";
        const countLabel = `${categoryMatches.length} rencontre${categoryMatches.length > 1 ? "s" : ""}`;
        return `<section class="match-category-group" aria-label="${escapeHtml(label)}">
          <header class="match-category-heading"><h3>${escapeHtml(label)}</h3><span>${countLabel}</span></header>
          <div class="match-category-list">${categoryMatches.map(decorateMatch).join("")}</div>
        </section>`;
      }).join("");
  };

  const nearestMatchDay = () => {
    const selectedKey = dayKey(selectedDay);
    const keys = [...new Set(scopedMatches().filter(matchesStatusFilter).map(matchDayKey).filter(Boolean))];
    const after = keys.filter((key) => key > selectedKey).sort()[0];
    const before = keys.filter((key) => key < selectedKey).sort().reverse()[0];
    return after || before || null;
  };

  const renderRoundView = () => {
    const picks = pickRoundWindow(buildRounds(scopedMatches().filter(matchesDateFilter)));
    if (!picks.length) return null;
    return picks.map((pick) => {
      const items = pick.round.matches.filter((m) => matchesStatusFilter(m) && matchesDateFilter(m)).sort(byDateAsc);
      return items.length
        ? `<h3 class="match-round-title">${escapeHtml(roundTitle(pick))}</h3>${items.map(decorateMatch).join("")}`
        : "";
    }).join("");
  };

  const clubScope = (match) => {
    if (isLiveCenter) return true;
    if (isAllLayout) {
      return sportFilter === "football"
        ? FOOTBALL_CATEGORIES.includes(match.competition_category)
        : match.competition_category === sportFilter;
    }
    if (!inScope(match)) return false;
    return !roundMode || match.source !== "local" || !match.ligue || match.ligue === linafootLeague.value;
  };

  const ensureClubModal = () => {
    let modal = document.getElementById("clubModal");
    if (modal) return modal;
    modal = document.createElement("div");
    modal.id = "clubModal";
    modal.className = "club-modal";
    modal.hidden = true;
    modal.innerHTML = `<div class="club-modal-backdrop" data-club-close></div>
      <section class="club-modal-dialog" role="dialog" aria-modal="true" aria-labelledby="clubModalName" tabindex="-1">
        <button type="button" class="club-modal-close" data-club-close aria-label="Fermer">&times;</button>
        <div id="clubModalBody"></div>
      </section>`;
    document.body.appendChild(modal);
    return modal;
  };
  const clubModal = ensureClubModal();
  const clubModalBody = clubModal.querySelector("#clubModalBody");
  let clubModalReturnFocus = null;

  const renderClubModal = (name) => {
    const key = teamKey(name);
    const own = matches.filter((match) => clubScope(match)
      && (teamKey(match.equipe_domicile) === key || teamKey(match.equipe_visiteur) === key));
    const logo = own.map((match) => (teamKey(match.equipe_domicile) === key ? match.logo_domicile : match.logo_visiteur))
      .find(Boolean) || "";
    const upcoming = own.filter((match) => match.statut !== "finished").sort(byDateAsc);
    const played = own.filter((match) => match.statut === "finished").sort((a, b) => -byDateAsc(a, b));
    const summary = own.length
      ? `${played.length} match${played.length > 1 ? "s" : ""} joué${played.length > 1 ? "s" : ""} · ${upcoming.length} à venir`
      : "Aucun match enregistré";
    const section = (title, items) => (items.length
      ? `<h4 class="club-modal-title">${title}</h4><div class="match-list club-modal-list">${items.map((match) => renderMatch(match, { clubFilter: true })).join("")}</div>`
      : "");
    clubModalBody.innerHTML = `<header class="club-modal-header">${renderTeamMark(name, logo)}<div class="club-modal-heading"><h3 id="clubModalName">${escapeHtml(name)}</h3><p>${summary}</p></div></header><div class="club-modal-scroll">${section("Matchs suivants", upcoming)}${section("Matchs précédents", played)}${own.length ? "" : '<p class="results-empty">Aucun match n\u2019est disponible pour ce club pour le moment.</p>'}</div>`;
  };

  const openClubModal = (name, trigger) => {
    if (!name) return;
    if (clubModal.hidden) clubModalReturnFocus = trigger || document.activeElement;
    renderClubModal(name);
    clubModal.hidden = false;
    document.body.classList.add("has-club-modal");
    const dialog = clubModal.querySelector(".club-modal-dialog");
    const scroller = clubModal.querySelector(".club-modal-scroll");
    if (scroller) scroller.scrollTop = 0;
    dialog.focus();
  };

  const closeClubModal = ({ restoreFocus = true } = {}) => {
    if (clubModal.hidden) return;
    clubModal.hidden = true;
    document.body.classList.remove("has-club-modal");
    if (restoreFocus) clubModalReturnFocus?.focus?.();
  };

  clubModal.addEventListener("click", (event) => {
    if (event.target.closest("[data-club-close]")) {
      closeClubModal();
      return;
    }
    const mark = event.target.closest("[data-club-filter]");
    if (mark) {
      event.preventDefault();
      openClubModal(mark.dataset.clubFilter, mark);
      return;
    }
    const trigger = event.target.closest("[data-match-detail]");
    const match = trigger && matches.find((item) => item.id === trigger.dataset.matchDetail);
    if (!match) return;
    const focusTarget = clubModalReturnFocus || trigger;
    closeClubModal({ restoreFocus: false });
    openMatchDetail(match, focusTarget);
  }, { signal });
  clubModal.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      closeClubModal();
      return;
    }
    if (event.key !== "Enter" && event.key !== " ") return;
    const mark = event.target.closest("[data-club-filter]");
    if (mark) {
      event.preventDefault();
      openClubModal(mark.dataset.clubFilter, mark);
      return;
    }
    const trigger = event.target.closest("[data-match-detail]");
    if (trigger && event.target === trigger) {
      event.preventDefault();
      trigger.click();
    }
  }, { signal });

  const renderDisciplineCompetitionTabs = () => {
    if (isAllLayout) {
      renderScopePills();
      return;
    }
    if (!competitionPage?.discipline) {
      disciplineCompetitionControls.hidden = true;
      return;
    }
    const competitions = [...new Set(matches
      .filter((match) => match.competition_category === competitionPage.discipline)
      .map((match) => match.competition)
      .filter(Boolean))].sort();
    if (!competitions.includes(selectedDisciplineCompetition)) selectedDisciplineCompetition = "";
    const options = ["", ...competitions];
    disciplineCompetitionControls.innerHTML = options.map((competition) => {
      const selected = competition === selectedDisciplineCompetition;
      const label = competition || "Toutes les compétitions";
      return `<button type="button" class="competition-filter${selected ? " is-active" : ""}" role="tab" aria-selected="${selected}" data-discipline-competition="${escapeHtml(competition)}">${escapeHtml(label)}</button>`;
    }).join("");
    disciplineCompetitionControls.hidden = false;
  };

  const renderMatches = () => {
    const liveCount = matches.filter((match) => match.statut === "live").length;
    count.textContent = String(liveCount);
    if (isAllLayout) {
      updateSportCounts();
      if (activeView === "matches") renderScopePills();
    }
    if (liveFilterButton) {
      const scopeLive = isLiveCenter
        ? liveCount
        : matches.filter((match) => inScope(match) && match.statut === "live").length;
      liveFilterButton.textContent = scopeLive ? `🔴 En direct (${scopeLive})` : "🔴 En direct";
    }
    document.querySelectorAll(".nav-live").forEach((link) => {
      link.classList.toggle("is-live", liveCount > 0);
      link.setAttribute("aria-label", `Live Center, ${liveCount} match${liveCount === 1 ? "" : "s"} en direct`);
    });
    const filtered = filteredMatches();
    if (!filtered.length && loadingMatches) {
      list.innerHTML = MATCH_SKELETONS;
      return;
    }
    if (!filtered.length && isAllLayout) {
      if (!matches.some(inScope)) {
        list.innerHTML = `<p class="results-empty">${EMPTY_EVENTS_MESSAGE}</p>`;
        return;
      }
      const jumpKey = nearestMatchDay();
      list.innerHTML = `<p class="results-empty">Aucun match pour le ${escapeHtml(longDayLabel(selectedDay).toLowerCase())}.${jumpKey
        ? ` <button type="button" class="competition-filter" data-date-jump="${jumpKey}">${jumpKey > dayKey(selectedDay) ? "Prochains matchs" : "Derniers matchs"} : ${escapeHtml(shortDayLabel(jumpKey))}</button>`
        : ""}</p>`;
      return;
    }
    if (!filtered.length) {
      const playoffPreview = !isAllLayout && competitionFilter === "linafoot_l1" && linafootGroup.value === "PO";
      const scopeHasMatches = isLiveCenter
        ? matches.length > 0
        : matches.some(inScope);
      const message = isLiveCenter
        ? "Aucun match ni événement en direct pour le moment."
        : playoffPreview
        ? "Aucun match de play-off programmé pour le moment. Consultez l’onglet Classements pour voir les équipes provisoirement qualifiées."
        : !scopeHasMatches
          ? EMPTY_EVENTS_MESSAGE
          : isLiveCenter && statusFilter === "live"
            ? "Aucun match en direct pour le moment."
            : "Aucun match ne correspond à ces filtres.";
      list.innerHTML = `<p class="results-empty">${message}</p>`;
      return;
    }
    if (roundMode) {
      const roundsHtml = renderRoundView();
      if (roundsHtml !== null) {
        list.innerHTML = roundsHtml || '<p class="results-empty">Aucun match ne correspond à ces filtres pour ces deux journées.</p>';
        openPendingHomeMatch();
        return;
      }
    }
    if (isAllLayout) {
      list.innerHTML = renderDayView(filtered);
      openPendingHomeMatch();
      return;
    }
    list.innerHTML = filtered
      .sort((a, b) => {
        const statusOrder = { live: 0, upcoming: 1, finished: 2 };
        const statusDifference = statusOrder[a.statut] - statusOrder[b.statut];
        if (statusDifference) return statusDifference;
        const dateDifference = new Date(a.date_match || 0) - new Date(b.date_match || 0);
        return a.statut === "finished" ? -dateDifference : dateDifference;
      })
      .map(decorateMatch)
      .join("");
    openPendingHomeMatch();
  };

  const openPendingHomeMatch = () => {
    let pending = "";
    try {
      pending = sessionStorage.getItem("masano-open-match-id") || "";
    } catch (error) {
      console.error("Impossible de lire le match demandé depuis l’accueil.", error);
      return;
    }
    if (!pending) return;
    const [pendingId, requestedAt] = pending.split("|");
    if (!Number.isFinite(Number(requestedAt)) || Date.now() - Number(requestedAt) > 120000) {
      try { sessionStorage.removeItem("masano-open-match-id"); } catch { /* ignoré */ }
      return;
    }
    const pendingMatch = matches.find((item) => String(item.id) === pendingId);
    if (!pendingMatch) return;
    try { sessionStorage.removeItem("masano-open-match-id"); } catch { /* ignoré */ }
    const trigger = [...list.querySelectorAll("[data-match-detail]")]
      .find((element) => element.dataset.matchDetail === String(pendingMatch.id)) || null;
    openMatchDetail(pendingMatch, trigger);
  };

  {
    const handleClubTarget = (event) => {
      const mark = event.target.closest("[data-club-filter]");
      if (!mark) return false;
      event.preventDefault();
      event.stopPropagation();
      openClubModal(mark.dataset.clubFilter, mark);
      return true;
    };
    list.addEventListener("click", handleClubTarget, { capture: true, signal });
    list.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") handleClubTarget(event);
    }, { capture: true, signal });
  }

  detailPage?.querySelector("#matchDetailShare")?.addEventListener("click", () => {
    const match = matches.find((item) => String(item.id) === String(activeDetailMatchId));
    if (!match) return;
    const hasScore = match.score_domicile !== null && match.score_visiteur !== null;
    const label = hasScore
      ? `${match.equipe_domicile} ${match.score_domicile} – ${match.score_visiteur} ${match.equipe_visiteur}`
      : `${match.equipe_domicile} – ${match.equipe_visiteur}`;
    const subtitle = matchSubtitle(match);
    void shareLink({
      title: `${label} · ${match.competition}`,
      text: [label, match.competition, subtitle, formatMatchDate(match.date_match)].filter(Boolean).join(" · "),
      url: `${window.location.origin}/?match=${encodeURIComponent(match.id)}`
    });
  }, { signal });

  if (detailPage && detailPageContent) {
    const highlightImage = detailPage.querySelector("#matchDetailHighlightImage");
    const highlightFallback = detailPage.querySelector("#matchDetailHighlightFallback");
    highlightImage.addEventListener("error", () => {
      highlightImage.hidden = true;
      highlightFallback.hidden = false;
    }, { signal });
    detailPage.addEventListener("error", (event) => {
      const image = event.target;
      if (!(image instanceof HTMLImageElement) || !image.classList.contains("match-detail-club-logo")) return;
      image.hidden = true;
      if (image.previousElementSibling) image.previousElementSibling.hidden = false;
    }, { capture: true, signal });
    list.addEventListener("click", (event) => {
      const trigger = event.target.closest("[data-match-detail]");
      if (!trigger) return;
      const match = matches.find((item) => item.id === trigger.dataset.matchDetail);
      if (match) openMatchDetail(match, trigger);
    }, { signal });
    list.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      const trigger = event.target.closest("[data-match-detail]");
      if (!trigger) return;
      event.preventDefault();
      const match = matches.find((item) => item.id === trigger.dataset.matchDetail);
      if (match) openMatchDetail(match, trigger);
    }, { signal });
    detailPage.addEventListener("click", (event) => {
      if (event.target.closest("[data-match-detail-close]")) closeMatchDetail();
      const liveLink = event.target.closest("[data-tv-live-id]");
      if (liveLink) {
        try {
          sessionStorage.setItem("masano-tv-pending-content-id", liveLink.dataset.tvLiveId);
        } catch (error) {
          console.error("Impossible de mémoriser le direct Masano TV à ouvrir.", error);
        }
      }
      const tab = event.target.closest("[data-match-tab]");
      if (!tab) return;
      detailPage.querySelectorAll("[data-match-tab]").forEach((item) => {
        const active = item === tab;
        item.classList.toggle("is-active", active);
        item.setAttribute("aria-selected", String(active));
        item.tabIndex = active ? 0 : -1;
      });
      detailPage.querySelectorAll("[data-match-panel]").forEach((panel) => {
        panel.hidden = panel.dataset.matchPanel !== tab.dataset.matchTab;
      });
    }, { signal });
    detailPageContent.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeMatchDetail();
      }
    }, { signal });
  }

  let loadingMatches = false;
  const refreshMatches = async (showSkeletons = false) => {
    if (showSkeletons) {
      loadingMatches = true;
      list.innerHTML = MATCH_SKELETONS;
    }
    const incremental = showSkeletons;
    const settled = {};
    const messages = [];
    const compose = (final = false) => {
      const next = [];
      if (settled.local?.status === "fulfilled") next.push(...settled.local.value);
      if (settled.epf?.status === "fulfilled") next.push(...settled.epf.value);
      if (settled.international?.status === "fulfilled") {
        next.push(...settled.international.value.filter((match) => (
          match.competition_category !== "leopards" || settled.leopards?.status === "rejected"
        )));
      }
      if (settled.leopards?.status === "fulfilled") next.push(...settled.leopards.value);
      matches = next;
      if (next.length) matchesCache = next;
      renderDisciplineCompetitionTabs();
      renderMatches();
      openPendingHomeMatch();
      if (final && (activeView === "standings" || activeView === "scorers")) renderStandings();
    };
    const sources = [
      ["local", fetchMatchsLocaux, "local"],
      ["epf", fetchMatchsEpfKin, "epf"],
      ["international", fetchMatchsInternationaux, "international"],
      ["leopards", fetchMatchsLeopards, "leopards"]
    ];
    await Promise.all(sources.map(async ([key, fetcher, errorKey]) => {
      try {
        settled[key] = { status: "fulfilled", value: await fetcher() };
      } catch (reason) {
        settled[key] = { status: "rejected", reason };
      }
      if (stopped) return;
      const result = settled[key];
      if (result.status === "fulfilled") {
        if (key === "local") {
          for (const match of result.value) {
            const previous = previousLocalScores.get(match.id);
            if (previous && previous !== scoreOf(match) && match.statut === "live") {
              recentGoalIds.add(match.id);
              window.setTimeout(() => {
                recentGoalIds.delete(match.id);
                renderMatches();
              }, 1800);
            }
            previousLocalScores.set(match.id, scoreOf(match));
          }
        }
      } else {
        console.error(`Impossible de charger les matchs (${key}).`, result.reason);
        messages.push(key === "epf"
          ? `EPF-KIN : ${result.reason.message}`
          : sourceErrorMessage(errorKey, result.reason));
      }
      if (incremental) compose();
    }));
    if (stopped) return;
    loadingMatches = false;
    displayNotice(messages);
    compose(true);
  };

  const competitionOptions = (rows) => [...new Set(rows.map((row) => row.competition).filter(Boolean))].sort();
  const groupOptions = (rows) => [...new Set(rows.map((row) => row.groupe).filter(Boolean))].sort();

  const renderPlayoffPreview = async (requestId) => {
    standingsToolbar.hidden = true;
    standingsContainer.innerHTML = `<div class="match-skeleton"></div>`;
    try {
      const [groupA, groupB] = await Promise.all([
        getClassement("L1", "A"),
        getClassement("L1", "B")
      ]);
      if (stopped || requestId !== standingsRequestId || competitionFilter !== "linafoot_l1" || linafootLeague.value !== "L1" || linafootGroup.value !== "PO") return;
      const qualifiers = [
        ...groupA.slice(0, 4).map((row) => ({ ...row, playoffGroup: "A" })),
        ...groupB.slice(0, 4).map((row) => ({ ...row, playoffGroup: "B" }))
      ];
      if (!qualifiers.length) {
        standingsContainer.innerHTML = `<p class="results-empty">Aucun classement de groupe L1 disponible pour déterminer les équipes du Play Off.</p>`;
        return;
      }
      standingsContainer.innerHTML = `<p class="results-empty">Aperçu provisoire : les quatre premières équipes des groupes A et B sont affichées. Le calendrier des Play Off sera publié séparément.</p>
        <div class="standings-scroll"><table class="standings-table">
          <thead><tr><th>Place</th><th>Équipe</th><th>Groupe</th><th>Pts</th></tr></thead>
          <tbody>${qualifiers.map((row, index) => {
            const team = row.club?.nom || row.equipe || row.equipe_nom || row.team || "Équipe";
            return `<tr>
              <td><span class="standing-position">${index % 4 + 1}</span></td>
              <th scope="row"><span class="standing-team club-link"${clubLinkAttrs(team)}>${renderClubLogo(team, row.club?.logo_url)}<span>${escapeHtml(team)}</span></span></th>
              <td>Groupe ${row.playoffGroup}</td>
              <td><strong>${Number(row.points ?? row.pts ?? 0)}</strong></td>
            </tr>`;
          }).join("")}</tbody>
        </table></div>`;
    } catch (error) {
      if (stopped || requestId !== standingsRequestId) return;
      console.error("Impossible de calculer l’aperçu des équipes en course pour les Play Off.", error);
      standingsContainer.innerHTML = `<p class="results-empty">Aperçu des Play Off indisponible : ${escapeHtml(error.message)}</p>`;
    }
  };

  let standingsRequestId = 0;
  const renderStandings = async () => {
    const requestId = ++standingsRequestId;
    if (standingsMode === "scorers") {
      await renderTopScorers();
      return;
    }
    if (competitionFilter === "linafoot_l1" && linafootGroup.value === "PO") {
      await renderPlayoffPreview(requestId);
      return;
    }
    standingsContainer.innerHTML = `<div class="match-skeleton"></div>`;
    try {
      const linafootSelected = ["linafoot_l1", "linafoot_l2"].includes(competitionFilter);
      const epfKinSelected = competitionFilter === "epf_kin";
      const leopardsSelected = competitionFilter === "leopards";
      standingsToolbar.hidden = linafootSelected || epfKinSelected || leopardsSelected;
      if (leopardsSelected) {
        const match = matches.find((item) => item.competition_category === "leopards");
        if (!match) {
          standingsContainer.innerHTML = `<p class="results-empty">Aucun classement disponible tant qu’un match des Léopards n’est pas fourni par l’API.</p>`;
          return;
        }
        const details = await fetchMatchDetails(match.id);
        standings = details.rankings || [];
      } else if (epfKinSelected) {
        standings = await fetchEpfKinStandings("2026-2027", epfKinSeries.value);
      } else {
        standings = linafootSelected
          ? await getClassement(linafootLeague.value, linafootGroup.value)
          : await fetchClassement(standingsCompetition.value, standingsGroup.value);
      }
      if (stopped || requestId !== standingsRequestId) return;
      if (!linafootSelected && !epfKinSelected && !leopardsSelected) {
        const comps = competitionOptions(standings);
        const currentCompetition = standingsCompetition.value;
        if (!currentCompetition && comps.length) {
          standingsCompetition.innerHTML = `<option value="">Toutes les compétitions</option>${comps.map((item) => `<option value="${escapeHtml(item)}">${escapeHtml(item)}</option>`).join("")}`;
        }
        const groups = groupOptions(standings);
        const currentGroup = standingsGroup.value;
        standingsGroup.innerHTML = `<option value="">Tous les groupes</option>${groups.map((item) => `<option value="${escapeHtml(item)}">${escapeHtml(item)}</option>`).join("")}`;
        standingsCompetition.value = currentCompetition;
        standingsGroup.value = groups.includes(currentGroup) ? currentGroup : "";
      }
      const visibleStandings = [...(epfKinSelected || leopardsSelected
        ? standings
        : standings.filter((row) => {
          const category = normalizeCompetition(row.competition).category;
          return category === competitionFilter;
        }))].sort((first, second) => {
        const firstPosition = Number(first.position ?? first.rang ?? Number.NaN);
        const secondPosition = Number(second.position ?? second.rang ?? Number.NaN);
        if (Number.isFinite(firstPosition) && Number.isFinite(secondPosition) && firstPosition !== secondPosition) {
          return firstPosition - secondPosition;
        }
        const firstPoints = Number(first.points ?? first.pts ?? 0);
        const secondPoints = Number(second.points ?? second.pts ?? 0);
        if (firstPoints !== secondPoints) return secondPoints - firstPoints;
        const firstDiff = Number(first.difference_buts ?? first.goal_difference ?? 0);
        const secondDiff = Number(second.difference_buts ?? second.goal_difference ?? 0);
        if (firstDiff !== secondDiff) return secondDiff - firstDiff;
        const firstGoalsFor = Number(first.buts_pour ?? first.goals_for ?? 0);
        const secondGoalsFor = Number(second.buts_pour ?? second.goals_for ?? 0);
        if (firstGoalsFor !== secondGoalsFor) return secondGoalsFor - firstGoalsFor;
        return 0;
      });
      if (!visibleStandings.length) {
        standingsContainer.innerHTML = `<p class="results-empty">Aucun classement disponible dans Supabase.</p>`;
        return;
      }
      const topFourVisible = visibleStandings.some((row) => Number(row.position ?? row.rang ?? 0) <= 4);
      const bottomFourVisible = visibleStandings.length >= 4 && visibleStandings.some((row) => {
        const position = Number(row.position ?? row.rang ?? 0);
        return position >= visibleStandings.length - 3;
      });
      standingsContainer.innerHTML = `<div class="standings-scroll"><table class="standings-table">
        <thead><tr><th>#</th><th>Équipe</th><th>MJ</th><th>V</th><th>N</th><th>D</th><th>Diff</th><th>Pts</th></tr></thead>
        <tbody>${visibleStandings.map((row, index) => {
          const position = Number(row.position ?? row.rang ?? index + 1);
          const team = row.club?.nom || row.equipe || row.equipe_nom || row.team || "Équipe";
          const logo = renderClubLogo(team, row.club?.logo_url);
          const isTopFour = position <= 4;
          const isBottomFour = visibleStandings.length >= 4 && position >= visibleStandings.length - 3;
          return `<tr class="${isTopFour ? "qualification-place" : isBottomFour ? "relegation-place" : ""}">
            <td><span class="standing-position">${position}</span></td>
            <th scope="row"><span class="standing-team club-link"${clubLinkAttrs(team)}>${logo}<span>${escapeHtml(team)}</span></span></th>
            <td>${Number(row.joues ?? row.matches_played ?? row.played ?? 0)}</td>
            <td>${Number(row.gagnes ?? row.victoires ?? row.wins ?? row.won ?? 0)}</td>
            <td>${Number(row.nuls ?? row.draws ?? row.draw ?? 0)}</td>
            <td>${Number(row.defaites ?? row.losses ?? row.lost ?? 0)}</td>
            <td>${Number(row.difference_buts ?? row.goal_difference ?? 0)}</td>
            <td><strong>${Number(row.points ?? row.pts ?? 0)}</strong></td>
          </tr>`;
        }).join("")}</tbody>
      </table></div>${topFourVisible || bottomFourVisible ? `<p class="standings-legend">${topFourVisible ? '<span class="legend-green" aria-hidden="true"></span> Top 4' : ""}${topFourVisible && bottomFourVisible ? " &nbsp; " : ""}${bottomFourVisible ? '<span class="legend-red" aria-hidden="true"></span> Bottom 4' : ""}</p>` : ""}`;
    } catch (error) {
      if (stopped || requestId !== standingsRequestId) return;
      console.error("Impossible de charger le classement Supabase.", error);
      standingsContainer.innerHTML = `<p class="results-empty">Classement indisponible : ${escapeHtml(error.message)}</p>`;
    }
  };

  let topScorersRequestId = 0;
  const renderTopScorers = async () => {
    const requestId = ++topScorersRequestId;
    const ligue = linafootLeague.value;
    const isEpfKin = competitionFilter === "epf_kin";
    const isLeopards = competitionFilter === "leopards";
    const leopardsMatch = isLeopards && matches.find((match) => match.competition_category === "leopards" && match.league_id && match.season);
    topScorersContainer.innerHTML = `<div class="match-skeleton"></div>`;
    if (isLeopards && !leopardsMatch) {
      topScorersContainer.innerHTML = `<p class="results-empty">Aucune compétition des Léopards n’est actuellement fournie par l’API.</p>`;
      return;
    }
    try {
      const scorers = isEpfKin
        ? await fetchEpfKinTopScorers("2026-2027")
        : isLeopards
          ? (await loadMatchDetails(leopardsMatch)).top_scorers || []
          : await fetchTopButeurs(ligue);
      if (stopped || requestId !== topScorersRequestId) return;
      if (!scorers.length) {
        const rankingLabel = isEpfKin ? "EPF-KIN, toutes séries" : isLeopards ? "Léopards" : `Linafoot ${ligue}`;
        topScorersContainer.innerHTML = `<p class="results-empty">Aucun buteur ${escapeHtml(rankingLabel)} disponible pour le moment.</p>`;
        return;
      }
      topScorersContainer.innerHTML = `<div class="standings-scroll"><table class="standings-table">
        <thead><tr><th>#</th><th>Joueur</th><th>Équipe</th>${isEpfKin ? "<th>Série</th>" : ""}<th>Buts</th></tr></thead>
        <tbody>${scorers.map((scorer, index) => {
          const clubName = scorer.club?.nom || scorer.club?.sigle || "Club à confirmer";
          const clubLogo = renderClubLogo(clubName, scorer.club?.logo_url);
          return `<tr>
            <td><span class="standing-position">${index + 1}</span></td>
            <th scope="row">${escapeHtml(scorer.nom || "Joueur à confirmer")}</th>
            <td><span class="scorer-club club-link"${clubLinkAttrs(clubName)}>${clubLogo}<span>${escapeHtml(clubName)}</span></span></td>
            ${isEpfKin ? `<td>Série ${escapeHtml(scorer.serie || "—")}</td>` : ""}
            <td><strong class="scorer-goals">${Number(scorer.buts ?? 0)}</strong></td>
          </tr>`;
        }).join("")}</tbody>
      </table></div>`;
    } catch (error) {
      if (stopped || requestId !== topScorersRequestId) return;
      console.error(`Impossible de charger le classement des buteurs ${isEpfKin ? "EPF-KIN" : isLeopards ? "Léopards" : ligue}.`, error);
      topScorersContainer.innerHTML = `<p class="results-empty">Classement des buteurs indisponible : ${escapeHtml(error.message)}</p>`;
    }
  };

  const setStandingsMode = (mode) => {
    standingsMode = mode;
    const showScorers = mode === "scorers";
    activeView = showScorers ? "scorers" : "standings";
    showPanel(standingsPanel);
    markTab(showScorers ? topScorersView : standingsTab);
    standingsContainer.hidden = showScorers;
    topScorersContainer.hidden = !showScorers;
    standingsToolbar.hidden = showScorers || ["linafoot_l1", "linafoot_l2", "epf_kin"].includes(competitionFilter);
    if (activeView === "standings" || activeView === "scorers") renderStandings();
  };

  const updateTopScorersLabel = () => {
    if (isAllLayout) return;
    topScorersView.textContent = competitionFilter === "epf_kin"
      ? "Buteurs EPF-KIN"
      : competitionFilter === "leopards"
        ? "Buteurs Léopards"
        : `Buteurs Linafoot ${linafootLeague.value}`;
  };

  const updateLinafootGroupOptions = () => {
    const isL1 = linafootLeague.value === "L1";
    const options = isL1
      ? [["A", "Groupe A"], ["B", "Groupe B"], ["PO", "Play Off (aperçu)"]]
      : [["A", "Zone Est"], ["B", "Zone Ouest"], ["C", "Zone Centre-Sud"]];
    const current = linafootGroup.value;
    linafootGroup.innerHTML = options
      .map(([value, label]) => `<option value="${value}">${label}</option>`)
      .join("");
    linafootGroup.value = options.some(([value]) => value === current)
      ? current
      : "A";
  };

  updateLinafootGroupOptions();

  const updateCompetitionTabs = () => {
    const supportsStandings = ["linafoot_l1", "linafoot_l2", "epf_kin"].includes(competitionFilter);
    const supportsScorers = ["linafoot_l1", "linafoot_l2", "epf_kin"].includes(competitionFilter);
    standingsTab.hidden = !supportsStandings;
    topScorersView.hidden = !supportsScorers;
    if (!supportsStandings && activeView !== "matches") matchesTab.click();
  };

  const resetView = () => {
    list.innerHTML = MATCH_SKELETONS;
    standingsContainer.innerHTML = "";
    topScorersContainer.innerHTML = "";
    playersContainer.innerHTML = "";
    playersSearch.value = "";
    playersPosition.value = "";
    disciplineCompetitionControls.innerHTML = "";
    disciplineCompetitionControls.hidden = true;
    standingsToolbar.hidden = false;
    matchesTab.hidden = false;
    matchesTab.textContent = "Calendrier & résultats";
    standingsTab.hidden = false;
    topScorersView.hidden = false;
    playersTab.hidden = true;
    root.querySelector(".competition-filters").hidden = false;
    linafootLeague.hidden = false;
    linafootLeagueLabel.hidden = false;
    linafootGroup.value = "A";
    epfKinSeries.value = "A";
    clubFilter = null;
    standingsCompetition.value = "";
    standingsGroup.value = "";
    root.querySelectorAll("[data-status]").forEach((item) => {
      const active = item.dataset.status === "all";
      item.classList.toggle("is-active", active);
      item.setAttribute("aria-pressed", String(active));
    });
    showPanel(matchesPanel);
    markTab(matchesTab);
  };
  resetView();

  if (competitionPage) {
    resultsTitle.textContent = competitionPage.title;
    resultsSubtitle.textContent = isAllLayout ? "Tous les résultats, calendriers et directs, sport par sport." : "";
    root.querySelector(".competition-filters").hidden = true;
    linafootControls.hidden = !["linafoot_l1", "linafoot_l2"].includes(competitionFilter);
    if (["linafoot_l1", "linafoot_l2"].includes(competitionFilter)) {
      linafootLeague.hidden = true;
      linafootLeagueLabel.hidden = true;
    }
    epfKinControls.hidden = competitionFilter !== "epf_kin";
    if (competitionFilter === "linafoot_l2") linafootLeague.value = "L2";
    if (competitionFilter === "linafoot_l1") linafootLeague.value = "L1";
    updateLinafootGroupOptions();
    updateCompetitionTabs();
    renderDisciplineCompetitionTabs();
  }

  const configureLayout = () => {
    const tabsBar = root.querySelector(".results-view-tabs");
    const setTab = (tab, visible, label) => {
      tab.hidden = !visible;
      if (label) tab.textContent = label;
    };
    if (layout === "leopards") {
      setTab(matchesTab, true, "Calendrier et résultats");
      setTab(standingsTab, false);
      setTab(topScorersView, false);
      setTab(playersTab, true);
    } else if (layout === "rencontres") {
      setTab(matchesTab, true, "Calendrier");
      setTab(standingsTab, true, "Classement");
      setTab(topScorersView, true, "Buteurs");
    } else if (layout === "interclubs" || layout === "international" || layout === "events") {
      setTab(standingsTab, false);
      setTab(topScorersView, false);
    }
    statusFilters.hidden = layout !== "league";
    const visibleTabs = [...tabsBar.querySelectorAll(".results-tab")].filter((tab) => !tab.hidden);
    tabsBar.hidden = isLiveCenter || visibleTabs.length < 2;
  };
  configureLayout();

  root.querySelector("#sportSwitch")?.remove();
  sportSwitchEl = null;
  if (isAllLayout) {
    sportSwitchEl = document.createElement("div");
    sportSwitchEl.id = "sportSwitch";
    sportSwitchEl.className = "sport-switch";
    sportSwitchEl.setAttribute("role", "tablist");
    sportSwitchEl.setAttribute("aria-label", "Choisir un sport");
    sportSwitchEl.innerHTML = SPORT_CHIPS.map(([key, label]) => `<button type="button" class="sport-chip${key === sportFilter ? " is-active" : ""}" role="tab" aria-selected="${key === sportFilter}" data-sport="${key}"><span class="sport-chip-label">${label}</span><b class="sport-chip-count" data-sport-count="${key}" hidden></b></button>`).join("");
    root.querySelector(".results-toolbar").prepend(sportSwitchEl);
    sportSwitchEl.addEventListener("click", (event) => {
      const chip = event.target.closest("[data-sport]");
      if (!chip) return;
      clubFilter = null;
      sportFilter = chip.dataset.sport;
      footballScope = "all";
      selectedDisciplineCompetition = "";
      sportSwitchEl.querySelectorAll("[data-sport]").forEach((item) => {
        const active = item === chip;
        item.classList.toggle("is-active", active);
        item.setAttribute("aria-selected", String(active));
      });
      renderScopePills();
      renderMatches();
      syncRencontresControls();
    }, { signal });
    disciplineCompetitionControls.addEventListener("click", (event) => {
      const button = event.target.closest("[data-football-scope]");
      if (!button) return;
      clubFilter = null;
      footballScope = button.dataset.footballScope;
      if (STANDINGS_CATEGORIES.includes(footballScope)) {
        competitionFilter = footballScope;
        if (footballScope === "linafoot_l1") linafootLeague.value = "L1";
        if (footballScope === "linafoot_l2") linafootLeague.value = "L2";
        updateLinafootGroupOptions();
        updateTopScorersLabel();
      } else if (footballScope === "all" && !STANDINGS_CATEGORIES.includes(competitionFilter)) {
        competitionFilter = "linafoot_l1";
        linafootLeague.value = "L1";
        updateLinafootGroupOptions();
        updateTopScorersLabel();
      }
      renderScopePills();
      renderMatches();
      syncRencontresControls();
    }, { signal });
    renderScopePills();
    updateSportCounts();
  }

  const openClubFromTable = (event) => {
    const target = event.target.closest("[data-club-open]");
    if (!target) return;
    if (event.type === "keydown" && event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    openClubModal(target.dataset.clubOpen, target);
  };
  [standingsContainer, topScorersContainer, detailPage].filter(Boolean).forEach((container) => {
    container.addEventListener("click", openClubFromTable, { signal });
    container.addEventListener("keydown", openClubFromTable, { signal });
  });

  matchesTab.addEventListener("click", () => {
    activeView = "matches";
    if (!competitionPage) root.querySelectorAll("[data-competition]").forEach((button) => { button.hidden = false; });
    showPanel(matchesPanel);
    markTab(matchesTab);
  }, { signal });
  standingsTab.addEventListener("click", () => {
    setStandingsMode("teams");
  }, { signal });
  topScorersView.addEventListener("click", () => setStandingsMode("scorers"), { signal });
  disciplineCompetitionControls.addEventListener("click", (event) => {
    const button = event.target.closest("[data-discipline-competition]");
    if (!button) return;
    clubFilter = null;
    selectedDisciplineCompetition = button.dataset.disciplineCompetition;
    renderDisciplineCompetitionTabs();
    renderMatches();
  }, { signal });
  root.querySelectorAll("[data-competition]").forEach((button) => button.addEventListener("click", () => {
    clubFilter = null;
    competitionFilter = button.dataset.competition;
    if (isAllLayout && STANDINGS_CATEGORIES.includes(competitionFilter)) footballScope = competitionFilter;
    linafootControls.hidden = !["linafoot_l1", "linafoot_l2"].includes(competitionFilter);
    epfKinControls.hidden = competitionFilter !== "epf_kin";
    topScorersView.hidden = !["linafoot_l1", "linafoot_l2", "epf_kin", "leopards"].includes(competitionFilter);
    if (topScorersView.hidden && standingsMode === "scorers") setStandingsMode("teams");
    if (competitionFilter === "linafoot_l1") linafootLeague.value = "L1";
    if (competitionFilter === "linafoot_l2") linafootLeague.value = "L2";
    if (["linafoot_l1", "linafoot_l2"].includes(competitionFilter)) updateLinafootGroupOptions();
    updateTopScorersLabel();
    updateCompetitionTabs();
    root.querySelectorAll("[data-competition]").forEach((item) => {
      const active = item === button;
      item.classList.toggle("is-active", active);
      item.setAttribute("aria-pressed", String(active));
    });
    if (activeView === "standings") {
      root.querySelectorAll('[data-competition="leopards"], [data-competition="international"]')
        .forEach((item) => { item.hidden = true; });
    }
    renderMatches();
    if (activeView === "standings" || (isAllLayout && activeView === "scorers")) renderStandings();
  }, { signal }));
  root.querySelectorAll("[data-status]").forEach((button) => button.addEventListener("click", () => {
    clubFilter = null;
    statusFilter = button.dataset.status;
    root.querySelectorAll("[data-status]").forEach((item) => {
      const active = item === button;
      item.classList.toggle("is-active", active);
      item.setAttribute("aria-pressed", String(active));
    });
    renderMatches();
  }, { signal }));

  // Page Rencontres : Calendrier (navigation par jour) | Classements (ligue + groupe) | Buteurs (par ligue)
  function syncRencontresControls() {
    if (!isAllLayout) return;
    const setShown = (element, shown) => {
      if (!element) return;
      element.hidden = !shown;
      element.style.display = shown ? "" : "none";
    };
    const isFootball = sportFilter === "football";
    const inTables = activeView === "standings" || activeView === "scorers";
    const supportsTables = STANDINGS_CATEGORIES.includes(footballScope === "all" ? competitionFilter : footballScope);
    if ((!isFootball || !supportsTables) && inTables) {
      matchesTab.click();
      return;
    }
    setShown(root.querySelector(".results-view-tabs"), isFootball);
    standingsTab.hidden = !isFootball || !supportsTables;
    topScorersView.hidden = !isFootball || !supportsTables;
    setShown(sportSwitchEl, !inTables);
    if (inTables) {
      setShown(disciplineCompetitionControls, false);
    } else {
      renderScopePills();
      disciplineCompetitionControls.style.display = "";
    }
    root.querySelectorAll("[data-competition]").forEach((button) => {
      button.hidden = !STANDINGS_CATEGORIES.includes(button.dataset.competition);
      const active = button.dataset.competition === competitionFilter;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", String(active));
    });
    setShown(root.querySelector(".competition-filters"), inTables);
    linafootLeague.hidden = true;
    linafootLeagueLabel.hidden = true;
    const showGroups = activeView === "standings";
    setShown(linafootControls, showGroups && ["linafoot_l1", "linafoot_l2"].includes(competitionFilter));
    setShown(epfKinControls, showGroups && competitionFilter === "epf_kin");
  }
  [matchesTab, standingsTab, topScorersView].forEach((tab) => tab.addEventListener("click", syncRencontresControls, { signal }));
  root.querySelectorAll("[data-competition]").forEach((button) => button.addEventListener("click", syncRencontresControls, { signal }));
  syncRencontresControls();

    standingsCompetition.addEventListener("change", renderStandings, { signal });
  standingsGroup.addEventListener("change", renderStandings, { signal });
  linafootLeague.addEventListener("change", () => {
    clubFilter = null;
    competitionFilter = linafootLeague.value === "L2" ? "linafoot_l2" : "linafoot_l1";
    if (isAllLayout) footballScope = competitionFilter;
    updateLinafootGroupOptions();
    topScorersView.hidden = false;
    updateTopScorersLabel();
    root.querySelectorAll("[data-competition]").forEach((button) => {
      const active = button.dataset.competition === competitionFilter;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", String(active));
    });
    renderMatches();
    if (activeView === "standings") renderStandings();
  }, { signal });
  linafootGroup.addEventListener("change", () => {
    clubFilter = null;
    renderMatches();
    if (activeView === "standings") renderStandings();
  }, { signal });
  epfKinSeries.addEventListener("change", () => {
    clubFilter = null;
    renderMatches();
    updateTopScorersLabel();
    if (activeView === "standings") renderStandings();
  }, { signal });

  const renderPlayers = () => {
    const query = normalizeSearch(playersSearch.value);
    const position = playersPosition.value;
    const visible = players.filter((player) => (
      (!query || normalizeSearch(`${player.nom} ${player.club}`).includes(query))
      && (!position || playerPositionKey(player.poste) === position)
    ));
    if (!players.length) {
      playersContainer.innerHTML = `<p class="results-empty">${EMPTY_PLAYERS_MESSAGE}</p>`;
      return;
    }
    if (!visible.length) {
      playersContainer.innerHTML = `<p class="results-empty">Aucun joueur ne correspond à cette recherche.</p>`;
      return;
    }
    const groups = [...PLAYER_POSITIONS, ["autre", "Autres joueurs"]];
    playersContainer.innerHTML = groups.map(([key, label]) => {
      const group = visible.filter((player) => playerPositionKey(player.poste) === key);
      if (!group.length) return "";
      return `<section class="players-group" aria-label="${label}">
        <h3 class="players-group-title">${label} <span>${group.length}</span></h3>
        <div class="players-grid">${group.map((player) => `<button type="button" class="player-card" data-player-id="${escapeHtml(player.id)}" aria-haspopup="dialog">
          ${renderPlayerAvatar(player)}
          <span class="player-card-body">
            <strong>${escapeHtml(player.nom || "Joueur")}</strong>
            <span>${escapeHtml(player.club || player.poste || "Club à confirmer")}</span>
          </span>
          ${player.numero ? `<span class="player-card-number">${escapeHtml(player.numero)}</span>` : ""}
        </button>`).join("")}</div>
      </section>`;
    }).join("");
  };

  const loadPlayers = async () => {
    if (playersLoaded) {
      renderPlayers();
      return;
    }
    playersContainer.innerHTML = `<div class="match-skeleton" aria-hidden="true"></div>`;
    try {
      const { fetchLeopardsPlayers } = await loadPlayersService();
      players = await fetchLeopardsPlayers();
      if (stopped) return;
      playersLoaded = true;
      renderPlayers();
    } catch (error) {
      if (stopped) return;
      console.error("Impossible de charger les joueurs des Léopards.", error);
      playersContainer.innerHTML = `<p class="results-empty">${EMPTY_PLAYERS_MESSAGE}</p>`;
    }
  };

  const renderSelectionStats = (details) => {
    const selection = details.selection || {};
    return `${details.season ? `<p class="player-season-label">Saison ${escapeHtml(details.season)}</p>` : ""}
      <div class="player-stats-grid">
        <div class="player-stat"><strong>${formatStat(selection.selections)}</strong><span>Sélections</span></div>
        <div class="player-stat"><strong>${formatStat(selection.buts_selection)}</strong><span>Buts</span></div>
        <div class="player-stat"><strong>${formatStat(selection.passes_selection)}</strong><span>Passes déc.</span></div>
        <div class="player-stat"><strong>${formatStat(selection.minutes_selection)}</strong><span>Minutes</span></div>
        <div class="player-stat"><strong>${formatStat(selection.cartons_jaunes)}</strong><span>Cartons jaunes</span></div>
        <div class="player-stat"><strong>${formatStat(selection.cartons_rouges)}</strong><span>Cartons rouges</span></div>
      </div>`;
  };

  const renderClubPerformances = (rows) => {
    if (!rows.length) {
      return `<p class="match-detail-empty">Aucune performance en club n'est disponible pour le moment.</p>`;
    }
    const sum = (key) => rows.reduce((total, row) => total + (Number(row[key]) || 0), 0);
    const ratings = rows.map((row) => Number(row.note)).filter((note) => Number.isFinite(note) && note > 0);
    const average = ratings.length ? (ratings.reduce((total, note) => total + note, 0) / ratings.length).toFixed(1) : "—";
    return `<div class="player-stats-grid">
        <div class="player-stat"><strong>${sum("matchs")}</strong><span>Matchs</span></div>
        <div class="player-stat"><strong>${sum("minutes")}</strong><span>Minutes</span></div>
        <div class="player-stat"><strong>${sum("buts")}</strong><span>Buts</span></div>
        <div class="player-stat"><strong>${sum("passes")}</strong><span>Passes déc.</span></div>
        <div class="player-stat"><strong>${average}</strong><span>Note moy.</span></div>
      </div>
      <div class="standings-scroll"><table class="standings-table player-performance-table">
        <thead><tr><th>Club</th><th>Compétition</th><th>MJ</th><th>Min</th><th>B</th><th>PD</th><th>Note</th></tr></thead>
        <tbody>${rows.map((row) => `<tr>
          <th scope="row">${escapeHtml(row.club || "—")}${row.saison ? ` <small>${escapeHtml(row.saison)}</small>` : ""}</th>
          <td>${escapeHtml(row.competition || "—")}</td>
          <td>${formatStat(row.matchs)}</td>
          <td>${formatStat(row.minutes)}</td>
          <td>${formatStat(row.buts)}</td>
          <td>${formatStat(row.passes)}</td>
          <td>${formatStat(row.note)}</td>
        </tr>`).join("")}</tbody>
      </table></div>`;
  };

  const playerIdentityLine = (player, details = {}) => {
    const age = details.player?.age ?? player.age ?? playerAge(details.player?.date_naissance || player.date_naissance);
    const poste = details.player?.poste || player.poste;
    return [poste, age !== null && age !== undefined ? `${age} ans` : "", details.club || player.club, details.championnat || player.championnat]
      .filter(Boolean).map(escapeHtml).join(" · ");
  };

  const openPlayerModal = (player, trigger) => {
    if (!playerModal || !playerModalBody) return;
    playerReturnFocus = trigger;
    activePlayerId = player.id;
    playerModalBody.innerHTML = `<header class="player-modal-header">
        ${renderPlayerAvatar(player, "is-large")}
        <div>
          <h3 id="playerModalName">${escapeHtml(player.nom || "Joueur")}${player.numero ? ` <span class="player-modal-number">#${escapeHtml(player.numero)}</span>` : ""}</h3>
          <p id="playerIdentity">${playerIdentityLine(player) || "Informations à confirmer"}</p>
        </div>
      </header>
      <section class="player-modal-section">
        <h4>Statistiques individuelles · sélection</h4>
        <div id="playerSelectionStats"><div class="match-skeleton" aria-hidden="true"></div></div>
      </section>
      <section class="player-modal-section">
        <h4>Suivi en club</h4>
        <div id="playerPerformances"><div class="match-skeleton" aria-hidden="true"></div></div>
      </section>`;
    document.body.classList.add("has-player-modal");
    playerModal.hidden = false;
    playerModal.querySelector(".player-modal-dialog").scrollTop = 0;
    playerModal.querySelector(".player-modal-dialog").focus();
    loadPlayersService().then(({ fetchPlayerDetails }) => fetchPlayerDetails(player)).then((details) => {
      if (activePlayerId !== player.id || playerModal.hidden) return;
      playerModalBody.querySelector("#playerIdentity").innerHTML = playerIdentityLine(player, details) || "Informations à confirmer";
      playerModalBody.querySelector("#playerSelectionStats").innerHTML = renderSelectionStats(details);
      playerModalBody.querySelector("#playerPerformances").innerHTML = renderClubPerformances(details.club_stats || []);
    }).catch((error) => {
      if (activePlayerId !== player.id || playerModal.hidden) return;
      console.error("Impossible de charger les statistiques du joueur.", error);
      const empty = `<p class="match-detail-empty">${EMPTY_DATA_MESSAGE}</p>`;
      playerModalBody.querySelector("#playerSelectionStats").innerHTML = empty;
      playerModalBody.querySelector("#playerPerformances").innerHTML = empty;
    });
  };

  const closePlayerModal = () => {
    if (!playerModal || playerModal.hidden) return;
    playerModal.hidden = true;
    activePlayerId = null;
    document.body.classList.remove("has-player-modal");
    playerReturnFocus?.focus();
  };

  playersTab.addEventListener("click", () => {
    activeView = "players";
    showPanel(playersPanel);
    markTab(playersTab);
    loadPlayers();
  }, { signal });
  playersSearch.addEventListener("input", renderPlayers, { signal });
  playersPosition.addEventListener("change", renderPlayers, { signal });
  playersContainer.addEventListener("click", (event) => {
    const trigger = event.target.closest("[data-player-id]");
    if (!trigger) return;
    const player = players.find((item) => String(item.id) === trigger.dataset.playerId);
    if (player) openPlayerModal(player, trigger);
  }, { signal });
  if (playerModal) {
    playerModal.addEventListener("click", (event) => {
      if (event.target.closest("[data-player-close]")) closePlayerModal();
    }, { signal });
    playerModal.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closePlayerModal();
      }
    }, { signal });
    playerModal.addEventListener("error", (event) => {
      const image = event.target;
      if (image instanceof HTMLImageElement && image.classList.contains("player-avatar-img")) {
        image.hidden = true;
        if (image.previousElementSibling) image.previousElementSibling.hidden = false;
      }
    }, { capture: true, signal });
  }

  if (matchesCache) {
    matches = matchesCache;
    renderDisciplineCompetitionTabs();
    renderMatches();
    refreshMatches(false);
  } else {
    refreshMatches(true);
  }
  try {
    realtimeChannel = subscribeMatchsLocaux(() => refreshMatches());
    standingsChannel = subscribeClassementsLocaux(() => {
      if (activeView === "standings" && standingsMode === "teams") renderStandings();
    });
    refreshTimer = window.setInterval(() => refreshMatches(), 60000);
  } catch (error) {
    console.error("Impossible d’activer Supabase Realtime pour les matchs.", error);
    displayNotice([`Mise à jour en direct indisponible : ${error.message}`]);
  }
  try {
    buteursChannel = subscribeButeurs(() => {
      if (activeView === "scorers" && standingsMode === "scorers") renderTopScorers();
    });
  } catch (error) {
    console.error("Impossible d’activer Supabase Realtime pour les buteurs L1.", error);
    displayNotice([`Mise à jour en direct des buteurs indisponible : ${error.message}`]);
  }
  return () => {
    stopped = true;
    controller.abort();
    closeClubModal({ restoreFocus: false });
    if (playerModal && !playerModal.hidden) {
      playerModal.hidden = true;
      document.body.classList.remove("has-player-modal");
    }
    window.clearInterval(refreshTimer);
    if (detailPage && !detailPage.hidden) {
      detailPage.hidden = true;
      document.body.classList.remove("has-match-detail-page");
      window.scrollTo(0, previousPageScrollY);
    }
    if (realtimeChannel) unsubscribeMatchsLocaux(realtimeChannel);
    if (standingsChannel) unsubscribeMatchsLocaux(standingsChannel);
    if (buteursChannel) unsubscribeButeurs(buteursChannel);
    document.querySelectorAll(".nav-live").forEach((link) => {
      link.classList.remove("is-live");
      link.setAttribute("aria-label", "Live Center, aucun match en direct");
    });
    root.dataset.initialized = "false";
  };
};
