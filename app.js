/**
 * Virtual Cricket Global Esports Platform - Client Application
 * Features: Live Streaming, Match Center, Advanced Player Directory, Head-to-Head Compare,
 * Multi-Tier Rankings (International / Domestic / Overall), and Complete Tournament Hub.
 */

// Application State
const state = {
  currentTab: "live",
  autoRefresh: true,
  refreshIntervalMs: 4000,
  refreshTimer: null,
  
  // Live & Recent Matches
  liveMatches: [],
  recentMatches: [],
  recentFormatFilter: "all",
  
  // Players Directory & Filters
  playersPage: 1,
  playersTotalPages: 1,
  playerSearchQuery: "",
  playerCountryFilter: "All",
  playerTeamFilter: "All",
  teamsList: [],
  playerRoleFilter: "All",
  playerTierFilter: "All",
  playerTraitFilter: "All",
  playerBowlingStyleFilter: "All",
  playerBattingStyleFilter: "All",
  playerSortBy: "overall",

  // Player Comparison
  compareP1: "",
  compareP2: "",
  compareFormat: "all",

  // Multi-Player Side-by-Side Comparison (FC Mobile style, max 4)
  multiCompareIds: [],
  multiCompareFormat: "all",
  playersListCache: {},
  playerDossierCache: {},

  // Rankings & Leaderboards
  rankingsData: null,
  rankingsScope: "international",
  rankingsFormat: "odi",
  rankingsMode: "rankings", // "rankings" | "leaderboards"
  activeRankingCategory: "batting",
  activeLeaderboardCategory: "mostRuns", // "mostRuns" | "mostWickets" | "highestScores" | "bestBowling"
  _lastLiveFingerprint: "",

  // Tournaments
  tournamentsList: [],
  tournamentsFilterCat: "all",
  activeTournamentId: "",
  activeTournamentData: null,
  activeTourneySubView: "standings",
  tourneyActiveStage: "stage2",
  tourneyActiveGroup: "all",

  // Hub & Classics Vault
  classicsFormat: "all",
  classicsTeamQuery: "",
  _classicsDebounce: null,
};

// -----------------------------------------------------------------------------
// Universal HTML Sanitization Helper
// -----------------------------------------------------------------------------
function escapeHtml(str) {
  if (str === null || str === undefined) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}
window.escapeHtml = escapeHtml;

// -----------------------------------------------------------------------------
// Universal API Base Configuration (Localhost / Remote Hosting / GitHub Pages)
// -----------------------------------------------------------------------------
function getApiBase() {
  if (typeof window !== "undefined" && window.VIRTUAL_CRICKET_API) return window.VIRTUAL_CRICKET_API.replace(/\/+$/, "");
  try {
    if (typeof localStorage !== "undefined" && localStorage) {
      const stored = localStorage.getItem("VC_API_URL");
      if (stored) return stored.trim().replace(/\/+$/, "");
    }
  } catch {}
  return "";
}

function setApiBase(url) {
  try {
    if (typeof localStorage !== "undefined" && localStorage) {
      if (!url || !url.trim()) {
        localStorage.removeItem("VC_API_URL");
      } else {
        let clean = url.trim().replace(/\/+$/, "");
        if (!clean.startsWith("http://") && !clean.startsWith("https://")) {
          clean = "https://" + clean;
        }
        localStorage.setItem("VC_API_URL", clean);
      }
    }
  } catch {}
  updateApiStatusIndicator();
  closeModal("apiConfigModal");
  // Reload current views
  switchTab(state.currentTab);
  loadOverviewStats();
}

function isStaticHostingEnvironment() {
  const host = window.location.hostname;
  return host.endsWith("github.io") || window.location.protocol === "file:" || Boolean(window.FORCE_STATIC_MODE);
}

// Universal resilient static dataset fetcher (GitHub Pages subpaths + root + relative)
async function safeFetchData(relPath) {
  const clean = relPath.replace(/^\/+/, "").replace(/^data\//, "");
  const host = (window.location.hostname || "").toLowerCase();
  const path = window.location.pathname || "/";
  const origin = window.location.origin || "";

  const candidates = [];
  if (host.endsWith("github.io") || path.includes("/Virtual-Universe")) {
    candidates.push(`/Virtual-Universe/data/${clean}`);
    if (origin && origin !== "null") {
      candidates.push(`${origin}/Virtual-Universe/data/${clean}`);
    }
  }
  candidates.push(`/data/${clean}`);
  candidates.push(`data/${clean}`);
  candidates.push(`./data/${clean}`);

  for (const url of candidates) {
    try {
      const res = await fetch(url);
      if (res.ok) return res;
    } catch (e) {}
  }
  return new Response(JSON.stringify({ success: false, error: `Dataset ${clean} not found` }), {
    status: 404,
    headers: { "Content-Type": "application/json" }
  });
}

// In-memory cache for all players & teams datasets
let _staticAllPlayersCache = null;
async function getStaticAllPlayers() {
  if (_staticAllPlayersCache) return _staticAllPlayersCache;
  try {
    const res = await safeFetchData("players_all.json");
    if (res.ok) {
      const data = await res.json();
      _staticAllPlayersCache = data.players || [];
      return _staticAllPlayersCache;
    }
  } catch (err) {
    console.warn("Could not load data/players_all.json", err);
  }
  return [];
}

let _staticTeamsCache = null;
async function getStaticTeamsList() {
  if (Array.isArray(state?.teamsList) && state.teamsList.length > 0) return state.teamsList;
  if (_staticTeamsCache) return _staticTeamsCache;
  try {
    const res = await safeFetchData("teams.json");
    if (res.ok) {
      const data = await res.json();
      _staticTeamsCache = Array.isArray(data.teams) ? data.teams : [];
      return _staticTeamsCache;
    }
  } catch (err) {
    console.warn("Could not load data/teams.json", err);
  }
  return [];
}

const BATTER_ARCHETYPES = new Set(["aggressive", "anchor", "finisher"]);
const BOWLER_ARCHETYPES = new Set(["pace_spearhead", "swing_bowler", "death_specialist", "spinner", "mystery_spinner"]);
const ALL_ROUNDER_ARCHETYPES = new Set(["batting_all_rounder", "balanced_all_rounder", "bowling_all_rounder"]);
const ALL_ARCHETYPES = new Set([...BATTER_ARCHETYPES, ...BOWLER_ARCHETYPES, ...ALL_ROUNDER_ARCHETYPES]);

function normalizeSearchToken(s) {
  return String(s || "").toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
}

function normalizeBattingStyle(style) {
  const s = String(style || "").trim().toLowerCase();
  if (s === "right_hand_bat") return "right_hand";
  if (s === "left_hand_bat") return "left_hand";
  return s;
}

function matchesBowlingStyle(player, bowlingStyle) {
  const bs = String(bowlingStyle || "").trim().toLowerCase();
  if (!bs || bs === "all") return true;
  const pStyle = String(player.bowlingStyle || "").toLowerCase();
  const pArch = String(player.archetype || "").toLowerCase();
  if (bs === "mystery_spin" || bs === "mystery_spinner") {
    return pArch === "mystery_spinner" || pStyle === "left_arm_wrist_spin";
  }
  if (bs === "right_arm_fast_medium") return pStyle === "right_arm_medium";
  if (bs === "left_arm_fast_medium") return pStyle === "left_arm_medium";
  if (bs === "off_spin") return pStyle.includes("off_spin");
  if (bs === "leg_spin") return pStyle.includes("leg_spin");
  return pStyle === bs || pStyle.includes(bs);
}

function matchesRoleFilter(player, role) {
  const r = String(role || "").trim().toLowerCase();
  if (!r || r === "all") return true;
  const arch = String(player.archetype || "").toLowerCase();
  if (r === "wicket_keeper" || r === "wk") return Boolean(player.isWicketKeeper);
  if (r === "batter" || r === "batsman") return BATTER_ARCHETYPES.has(arch);
  if (r === "bowler") return BOWLER_ARCHETYPES.has(arch);
  if (r === "all_rounder" || r === "allrounder") return ALL_ROUNDER_ARCHETYPES.has(arch);
  if (ALL_ARCHETYPES.has(r)) return arch === r;
  return arch.includes(r);
}

function matchesPlayerSearch(player, rawSearch) {
  const q = rawSearch.trim().toLowerCase();
  if (!q) return true;
  if (/^\d+$/.test(q) && Number(player.id) === Number(q)) return true;

  const normQ = normalizeSearchToken(q);
  const arch = String(player.archetype || "").toLowerCase();

  // Exact short role abbreviations shouldn't flood results with unrelated substring matches
  if (normQ === "wk" || normQ === "keeper" || normQ === "wicket keeper" || normQ === "wicketkeeper") {
    return Boolean(player.isWicketKeeper);
  }
  if (normQ === "ar") {
    return ALL_ROUNDER_ARCHETYPES.has(arch);
  }

  const n = (player.name || "").toLowerCase();
  const c = (player.country || "").toLowerCase();
  const nat = (player.nationality || "").toLowerCase();
  const t = (player.teams || []).some((tm) => String(tm).toLowerCase().includes(q));
  if (n.includes(q) || c.includes(q) || nat.includes(q) || t) return true;

  const archNorm = normalizeSearchToken(arch);
  const batNorm = normalizeSearchToken(player.battingStyle);
  const bowlNorm = normalizeSearchToken(player.bowlingStyle);

  if (archNorm.includes(normQ) || batNorm.includes(normQ) || (bowlNorm && bowlNorm !== "none" && bowlNorm.includes(normQ))) {
    return true;
  }

  // Friendly role/style keyword aliases
  if ((normQ === "batter" || normQ === "batters" || normQ === "batsman" || normQ === "batsmen") && BATTER_ARCHETYPES.has(arch)) {
    return true;
  }
  if ((normQ === "bowler" || normQ === "bowlers") && BOWLER_ARCHETYPES.has(arch)) {
    return true;
  }
  if ((normQ === "all rounder" || normQ === "allrounders" || normQ === "allrounder") && ALL_ROUNDER_ARCHETYPES.has(arch)) {
    return true;
  }
  if ((normQ === "pacer" || normQ === "pacers" || normQ === "fast bowler" || normQ === "fast" || normQ === "pace") &&
      (arch === "pace_spearhead" || arch === "swing_bowler" || arch === "death_specialist" || bowlNorm.includes("fast") || bowlNorm.includes("medium"))) {
    return true;
  }
  if ((normQ === "spin" || normQ === "spinner" || normQ === "spinners") &&
      (arch === "spinner" || arch === "mystery_spinner" || bowlNorm.includes("spin") || bowlNorm.includes("orthodox"))) {
    return true;
  }
  if ((normQ === "opener" || normQ === "openers") && arch === "aggressive") {
    return true;
  }
  return false;
}

function makeJsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

// Intelligent format- & role-aware cricket comparison verdict
function generateComparisonVerdict(p1, p2, st1 = {}, st2 = {}, fmtLabel = "All Formats") {
  const p1Bat = Number(p1.battingRating ?? p1.batting_rating) || 0;
  const p2Bat = Number(p2.battingRating ?? p2.batting_rating) || 0;
  const p1Bowl = Number(p1.bowlingRating ?? p1.bowling_rating) || 0;
  const p2Bowl = Number(p2.bowlingRating ?? p2.bowling_rating) || 0;
  const p1Ovr = Number(p1.overallRating ?? p1.overall_rating) || 0;
  const p2Ovr = Number(p2.overallRating ?? p2.overall_rating) || 0;

  const p1Runs = Number(st1.runs) || 0;
  const p2Runs = Number(st2.runs) || 0;
  const p1Avg = parseFloat(st1.battingAvg) || 0;
  const p2Avg = parseFloat(st2.battingAvg) || 0;
  const p1SR = parseFloat(st1.strikeRate) || 0;
  const p2SR = parseFloat(st2.strikeRate) || 0;

  const p1Wkts = Number(st1.wickets) || 0;
  const p2Wkts = Number(st2.wickets) || 0;
  const p1BowlAvg = parseFloat(st1.bowlingAvg) || 0;
  const p2BowlAvg = parseFloat(st2.bowlingAvg) || 0;
  const p1Econ = parseFloat(st1.economy) || 0;
  const p2Econ = parseFloat(st2.economy) || 0;

  const p1Matches = Number(st1.matches) || 0;
  const p2Matches = Number(st2.matches) || 0;

  // 0. Format awareness: if neither has played in this format
  if (p1Matches === 0 && p2Matches === 0) {
    if (p1Ovr !== p2Ovr) {
      const better = p1Ovr > p2Ovr ? p1 : p2;
      const bOvr = better.overallRating ?? better.overall_rating;
      return `Neither player has contested matches in ${fmtLabel} yet. Based on core ratings, ${better.name} (${bOvr} OVR) carries the theoretical advantage.`;
    }
    return `Neither player has made an appearance in ${fmtLabel} yet. Both enter with equal core ratings (${p1Ovr} OVR).`;
  }

  // Check archetypes and ratings for role detection
  const isP1Batter = p1Bat >= 70 && p1Bat >= p1Bowl + 10;
  const isP2Batter = p2Bat >= 70 && p2Bat >= p2Bowl + 10;
  const isP1Bowler = p1Bowl >= 70 && p1Bowl >= p1Bat + 10;
  const isP2Bowler = p2Bowl >= 70 && p2Bowl >= p2Bat + 10;

  // 1. Pure Batter vs Pure Bowler (Contrasting specializations)
  if ((isP1Batter && isP2Bowler) || (isP1Bowler && isP2Batter)) {
    const batP = isP1Batter ? p1 : p2;
    const batS = isP1Batter ? st1 : st2;
    const batR = isP1Batter ? p1Bat : p2Bat;
    const bowlP = isP1Bowler ? p1 : p2;
    const bowlS = isP1Bowler ? st1 : st2;
    const bowlR = isP1Bowler ? p1Bowl : p2Bowl;
    const batSummary = batS.matches > 0 ? `${(batS.runs || 0).toLocaleString()} runs @ ${batS.battingAvg || "-"} avg` : `${batR} BAT rating`;
    const bowlSummary = bowlS.matches > 0 ? `${bowlS.wickets || 0} wkts @ ${bowlS.economy || "-"} econ` : `${bowlR} BOWL rating`;
    return `Contrasting Specializations — ${batP.name} commands the batting department (${batSummary}), while ${bowlP.name} spearheads the bowling assault (${bowlSummary}).`;
  }

  // 2. Both primarily Batters
  if (isP1Batter && isP2Batter) {
    if ((p1Runs > p2Runs && p1Avg >= p2Avg) || (p1Avg > p2Avg && p1Runs >= p2Runs)) {
      const margin = p1Runs > p2Runs ? `${p1Runs.toLocaleString()} runs @ ${p1Avg} avg vs ${p2Runs.toLocaleString()} runs @ ${p2Avg} avg` : `superior average of ${p1Avg} vs ${p2Avg}`;
      return `${p1.name} holds the clear batting advantage in ${fmtLabel} (${margin}).`;
    }
    if ((p2Runs > p1Runs && p2Avg >= p1Avg) || (p2Avg > p1Avg && p2Runs >= p1Runs)) {
      const margin = p2Runs > p1Runs ? `${p2Runs.toLocaleString()} runs @ ${p2Avg} avg vs ${p1Runs.toLocaleString()} runs @ ${p1Avg} avg` : `superior average of ${p2Avg} vs ${p1Avg}`;
      return `${p2.name} holds the clear batting advantage in ${fmtLabel} (${margin}).`;
    }
    if (p1Runs > p2Runs && p2Avg > p1Avg) {
      return `Competitive Batting Split — ${p1.name} leads in career volume (${p1Runs.toLocaleString()} vs ${p2Runs.toLocaleString()} runs), while ${p2.name} boasts higher scoring consistency (${p2Avg} vs ${p1Avg} avg).`;
    }
    if (p2Runs > p1Runs && p1Avg > p2Avg) {
      return `Competitive Batting Split — ${p2.name} leads in career volume (${p2Runs.toLocaleString()} vs ${p1Runs.toLocaleString()} runs), while ${p1.name} boasts higher scoring consistency (${p1Avg} vs ${p2Avg} avg).`;
    }
    if (p1Bat !== p2Bat) {
      const better = p1Bat > p2Bat ? p1 : p2;
      const worse = p1Bat > p2Bat ? p2 : p1;
      const bBat = better.battingRating ?? better.batting_rating;
      const wBat = worse.battingRating ?? worse.batting_rating;
      return `${better.name} carries higher technical rating (${bBat} vs ${wBat} BAT) in an otherwise tightly matched batting duel.`;
    }
    return `Dead-Heat Batting Rivalry — ${p1.name} and ${p2.name} share identical ratings (${p1Bat} BAT) and evenly distributed production in ${fmtLabel}.`;
  }

  // 3. Both primarily Bowlers
  if (isP1Bowler && isP2Bowler) {
    const p1BetterEcon = p1Econ > 0 && (p2Econ === 0 || p1Econ < p2Econ);
    const p2BetterEcon = p2Econ > 0 && (p1Econ === 0 || p2Econ < p1Econ);

    if ((p1Wkts > p2Wkts && (p1BetterEcon || p1BowlAvg <= p2BowlAvg)) || (p1Wkts === p2Wkts && p1BetterEcon)) {
      return `${p1.name} commands the bowling duel in ${fmtLabel} (${p1Wkts} wkts @ ${p1Econ} econ vs ${p2Wkts} wkts @ ${p2Econ} econ).`;
    }
    if ((p2Wkts > p1Wkts && (p2BetterEcon || p2BowlAvg <= p1BowlAvg)) || (p2Wkts === p1Wkts && p2BetterEcon)) {
      return `${p2.name} commands the bowling duel in ${fmtLabel} (${p2Wkts} wkts @ ${p2Econ} econ vs ${p1Wkts} wkts @ ${p1Econ} econ).`;
    }
    if (p1Wkts > p2Wkts && p2BetterEcon) {
      return `Contrasting Bowling Threat — ${p1.name} claims higher strike power (${p1Wkts} vs ${p2Wkts} wickets), while ${p2.name} maintains tighter run containment (${p2Econ} vs ${p1Econ} economy).`;
    }
    if (p2Wkts > p1Wkts && p1BetterEcon) {
      return `Contrasting Bowling Threat — ${p2.name} claims higher strike power (${p2Wkts} vs ${p1Wkts} wickets), while ${p1.name} maintains tighter run containment (${p1Econ} vs ${p2Econ} economy).`;
    }
    if (p1Bowl !== p2Bowl) {
      const better = p1Bowl > p2Bowl ? p1 : p2;
      const worse = p1Bowl > p2Bowl ? p2 : p1;
      const bBowl = better.bowlingRating ?? better.bowling_rating;
      const wBowl = worse.bowlingRating ?? worse.bowling_rating;
      return `${better.name} carries higher bowling rating (${bBowl} vs ${wBowl} BOWL) in a closely fought duel.`;
    }
    return `Evenly matched bowling spearheads — ${p1.name} and ${p2.name} produce matching strike capability in ${fmtLabel}.`;
  }

  // 4. All-Rounder / General Comparison
  let p1Points = 0;
  let p2Points = 0;
  if (p1Ovr > p2Ovr) p1Points += (p1Ovr - p2Ovr) * 1.5;
  else if (p2Ovr > p1Ovr) p2Points += (p2Ovr - p1Ovr) * 1.5;
  if (p1Runs > p2Runs) p1Points += 2;
  else if (p2Runs > p1Runs) p2Points += 2;
  if (p1Wkts > p2Wkts) p1Points += 2;
  else if (p2Wkts > p1Wkts) p2Points += 2;
  if (p1Avg > p2Avg && p1Avg > 0) p1Points += 1.5;
  else if (p2Avg > p1Avg && p2Avg > 0) p2Points += 1.5;
  if (p1Econ > 0 && (p2Econ === 0 || p1Econ < p2Econ)) p1Points += 1.5;
  else if (p2Econ > 0 && (p1Econ === 0 || p2Econ < p1Econ)) p2Points += 1.5;

  if (p1Points > p2Points + 1.5) {
    const batPart = p1Runs > p2Runs ? `${p1Runs.toLocaleString()} runs` : "";
    const bowlPart = p1Wkts > p2Wkts ? `${p1Wkts} wickets` : "";
    const lead = [batPart, bowlPart].filter(Boolean).join(" and ") || `stronger core ratings (${p1Ovr} vs ${p2Ovr} OVR)`;
    return `${p1.name} claims the decisive competitive edge in ${fmtLabel}, propelled by ${lead}.`;
  }
  if (p2Points > p1Points + 1.5) {
    const batPart = p2Runs > p1Runs ? `${p2Runs.toLocaleString()} runs` : "";
    const bowlPart = p2Wkts > p1Wkts ? `${p2Wkts} wickets` : "";
    const lead = [batPart, bowlPart].filter(Boolean).join(" and ") || `stronger core ratings (${p2Ovr} vs ${p1Ovr} OVR)`;
    return `${p2.name} claims the decisive competitive edge in ${fmtLabel}, propelled by ${lead}.`;
  }

  return `Evenly Matched Contenders — ${p1.name} (${p1Ovr} OVR) and ${p2.name} (${p2Ovr} OVR) share equal standing and complementary strengths in ${fmtLabel}.`;
}

async function staticApiRouter(endpoint, options = {}) {
  // 1. Overview
  if (endpoint.startsWith("/api/overview")) {
    try {
      const res = await safeFetchData("overview.json");
      if (res.ok) return res;
    } catch {}
    return makeJsonResponse({
      success: true,
      liveMatchCount: 0,
      totalPlayers: 1320,
      totalMatches: 3990,
      totalTeams: 165,
      totalTournaments: 70
    });
  }

  // 2. Teams
  if (endpoint.startsWith("/api/teams")) {
    try {
      const res = await safeFetchData("teams.json");
      if (res.ok) return res;
    } catch {}
    return makeJsonResponse({ success: true, teams: [] });
  }

  // 3. Live Matches (Static mode has no active streams)
  if (endpoint.startsWith("/api/live")) {
    return makeJsonResponse({ success: true, liveMatchCount: 0, matches: [] });
  }

  // 4. Recent Completed Matches
  if (endpoint.startsWith("/api/matches/recent") || endpoint === "/api/matches") {
    try {
      const res = await safeFetchData("matches_recent.json");
      if (res.ok) return res;
    } catch {}
    return makeJsonResponse({ success: true, matches: [] });
  }

  // 5. Single Match Scorecard: /api/matches/:id
  if (endpoint.startsWith("/api/matches/")) {
    const matchId = Number(endpoint.split("/api/matches/")[1]?.split("?")[0]);
    try {
      const res = await safeFetchData("matches_recent.json");
      if (res.ok) {
        const d = await res.json();
        const found = (d.matches || []).find(m => m.id === matchId);
        if (found) return makeJsonResponse({ success: true, match: found });
      }
    } catch {}
    return makeJsonResponse({ success: false, error: "Scorecard archive not found" }, 404);
  }

  // 6. Tournaments List
  if (endpoint === "/api/tournaments" || endpoint === "/api/tournaments?") {
    try {
      const res = await safeFetchData("tournaments.json");
      if (res.ok) return res;
    } catch {}
    return makeJsonResponse({ success: true, tournaments: [] });
  }

  // 7. Tournament Detail: /api/tournaments/:id
  if (endpoint.startsWith("/api/tournaments/")) {
    const tId = endpoint.split("/api/tournaments/")[1]?.split("?")[0];
    if (tId) {
      try {
        const res = await safeFetchData(`tournaments/${encodeURIComponent(decodeURIComponent(tId))}.json`);
        if (res.ok) return res;
      } catch {}
    }
    return makeJsonResponse({ success: false, error: `Tournament ${tId} not found` }, 404);
  }

  // 8. Rankings: /api/rankings?scope=...&format=...
  if (endpoint.startsWith("/api/rankings")) {
    try {
      const u = new URL("http://dummy" + endpoint);
      const scope = u.searchParams.get("scope") || "international";
      const format = u.searchParams.get("format") || (scope === "international" ? "odi" : "first_class");
      const key = `${scope}_${format}`;
      const res = await safeFetchData(`rankings/${key}.json`);
      if (res.ok) return res;
      const bundleRes = await safeFetchData("rankings.json");
      if (bundleRes.ok) {
        const bundle = await bundleRes.json();
        if (bundle[key]) return makeJsonResponse(bundle[key]);
      }
    } catch {}
    return makeJsonResponse({
      success: true,
      scope: "international",
      format: "odi",
      rankings: { batters: [], bowlers: [], allRounders: [] },
      leaderboards: { mostRuns: [], mostWickets: [], highestScores: [], bestBowling: [] }
    });
  }

  // 9. Opposition Team Matchups: /api/matchups/team?name=...
  if (endpoint.startsWith("/api/matchups/team")) {
    try {
      const u = new URL("http://dummy" + endpoint);
      const teamName = (u.searchParams.get("name") || "").trim();
      const slug = teamName.toLowerCase().replace(/[^a-z0-9]+/g, "_");
      const res = await safeFetchData(`matchups/${slug}.json`);
      if (res.ok) return res;
    } catch {}
    return makeJsonResponse({ success: false, error: "No matchup records found for this team" }, 404);
  }

  // 10. Player Compare: /api/players/compare?p1=...&p2=...
  if (endpoint.startsWith("/api/players/compare")) {
    try {
      const u = new URL("http://dummy" + endpoint);
      const p1Q = (u.searchParams.get("p1") || "").trim().toLowerCase();
      const p2Q = (u.searchParams.get("p2") || "").trim().toLowerCase();
      const fmt = u.searchParams.get("format") || "all";
      const all = await getStaticAllPlayers();
      const player1 = all.find(p => p.name.toLowerCase() === p1Q) || all.find(p => p.name.toLowerCase().includes(p1Q));
      const player2 = all.find(p => p.name.toLowerCase() === p2Q) || all.find(p => p.name.toLowerCase().includes(p2Q));

      if (player1 && player2) {
        const fmtLabel = fmt === "short" ? "Short Formats (T20/T10)" : fmt === "odi" ? "ODI (50-Over)" : fmt === "test" ? "Test Matches" : "All Formats Combined";
        const verdict = generateComparisonVerdict(player1, player2, player1.stats || {}, player2.stats || {}, fmtLabel);
        return makeJsonResponse({
          success: true,
          format: fmt,
          formatLabel: fmtLabel,
          comparison: { verdict },
          player1,
          player2
        });
      }
    } catch {}
    return makeJsonResponse({ success: false, error: "One or both players not found for comparison" }, 404);
  }

  // 11. Individual Player Dossier: /api/players/:id
  if (endpoint.startsWith("/api/players/") && !endpoint.includes("?")) {
    const pId = Number(endpoint.split("/api/players/")[1]);
    if (pId) {
      try {
        const res = await safeFetchData(`players/${pId}.json`);
        if (res.ok) return res;
      } catch {}
      const all = await getStaticAllPlayers();
      const found = all.find(p => p.id === pId);
      if (found) {
        return makeJsonResponse({
          success: true,
          player: found,
          stats: found.stats,
          performances: [],
          vsTeams: []
        });
      }
    }
    return makeJsonResponse({ success: false, error: "Player not found" }, 404);
  }

  // 12. Player Directory & Search: /api/players?...
  if (endpoint.startsWith("/api/players")) {
    try {
      const u = new URL("http://dummy" + endpoint);
      const search = (u.searchParams.get("search") || "").trim();
      const country = u.searchParams.get("country");
      const team = u.searchParams.get("team");
      const archetype = u.searchParams.get("archetype");
      const role = u.searchParams.get("role");
      const tier = u.searchParams.get("tier");
      const trait = u.searchParams.get("trait");
      const battingStyle = u.searchParams.get("battingStyle");
      const bowlingStyle = u.searchParams.get("bowlingStyle");
      const sort = u.searchParams.get("sort") || "overall";
      const page = Math.max(1, Number(u.searchParams.get("page")) || 1);
      const limit = Math.max(1, Number(u.searchParams.get("limit")) || 36);

      const all = await getStaticAllPlayers();
      let resolvedTeamName = null;
      if (team && team !== "All") {
        if (/^\d+$/.test(team)) {
          const teams = await getStaticTeamsList();
          const matchTeam = teams.find((tm) => Number(tm.id) === Number(team));
          resolvedTeamName = matchTeam ? matchTeam.name.toLowerCase() : "__NO_MATCH__";
        } else {
          resolvedTeamName = team.trim().toLowerCase();
        }
      }

      const normBatStyle = battingStyle && battingStyle !== "All" ? normalizeBattingStyle(battingStyle) : null;
      const normCountry = country && country !== "All" ? country.trim().toLowerCase() : null;
      const normArch = archetype && archetype !== "All" ? archetype.trim().toLowerCase() : null;

      let filtered = all.filter((p) => {
        if (search && !matchesPlayerSearch(p, search)) return false;
        if (normCountry) {
          const pCountry = (p.country || "").toLowerCase();
          const pNat = (p.nationality || "").toLowerCase();
          if (pCountry !== normCountry && !pNat.includes(normCountry)) return false;
        }
        if (resolvedTeamName) {
          if (resolvedTeamName === "__NO_MATCH__") return false;
          const matchesTm = (p.teams || []).some((tm) => {
            const tmLow = String(tm).toLowerCase();
            return /^\d+$/.test(team) ? tmLow === resolvedTeamName : tmLow.includes(resolvedTeamName);
          });
          if (!matchesTm) return false;
        }
        if (normArch && String(p.archetype || "").toLowerCase() !== normArch) return false;
        if (role && role !== "All" && !matchesRoleFilter(p, role)) return false;
        if (tier && tier !== "All") {
          const ovr = Number(p.overallRating || 0);
          if (tier === "elite" && ovr < 80) return false;
          if (tier === "gold" && (ovr < 75 || ovr >= 80)) return false;
          if (tier === "silver" && (ovr < 70 || ovr >= 75)) return false;
          if (tier === "bronze" && ovr >= 70) return false;
        }
        if (trait && trait !== "All" && (!p.traits || !p.traits[trait])) return false;
        if (normBatStyle && normalizeBattingStyle(p.battingStyle) !== normBatStyle) return false;
        if (bowlingStyle && bowlingStyle !== "All" && !matchesBowlingStyle(p, bowlingStyle)) return false;
        return true;
      });

      // Sorting (with overallRating tie-breaker)
      filtered.sort((a, b) => {
        let diff = 0;
        if (sort === "runs") diff = (b.stats?.runs || 0) - (a.stats?.runs || 0);
        else if (sort === "wickets") diff = (b.stats?.wickets || 0) - (a.stats?.wickets || 0);
        else if (sort === "centuries") diff = (b.stats?.hundreds || 0) - (a.stats?.hundreds || 0);
        else if (sort === "fifties") diff = (b.stats?.fifties || 0) - (a.stats?.fifties || 0);
        else if (sort === "batting" || sort === "batting_rating") diff = (b.battingRating || 0) - (a.battingRating || 0);
        else if (sort === "bowling" || sort === "bowling_rating") diff = (b.bowlingRating || 0) - (a.bowlingRating || 0);
        else if (sort === "name") return a.name.localeCompare(b.name);
        return diff !== 0 ? diff : (b.overallRating || 0) - (a.overallRating || 0);
      });

      const total = filtered.length;
      const totalPages = Math.max(1, Math.ceil(total / limit));
      const pageItems = filtered.slice((page - 1) * limit, page * limit);

      return makeJsonResponse({
        success: true,
        total,
        page,
        limit,
        totalPages,
        players: pageItems
      });
    } catch (e) {
      console.warn("Static players router error:", e);
    }
  }

  // 13. Visitor Analytics fallback in static hosting mode
  if (endpoint.startsWith("/api/analytics/")) {
    return makeJsonResponse({
      success: false,
      unavailable: true,
      error: "Live visitor tracking requires the backend server with PostgreSQL."
    });
  }

  // Classics & Web Hub static fallback (GitHub Pages)
  if (path === "/api/classics") {
    try {
      const res = await safeFetchData("classics.json");
      if (res.ok) {
        const raw = await res.json();
        let list = Array.isArray(raw.classics) ? raw.classics : [];
        const fmt = (url.searchParams.get("format") || "all").toLowerCase();
        const teamQ = (url.searchParams.get("team") || "").trim().toLowerCase();
        if (fmt === "super_over") {
          list = list.filter(c => c.category === "super_over");
        } else if (fmt === "odi" || fmt === "test") {
          list = list.filter(c => c.format === fmt);
        } else if (fmt === "short") {
          list = list.filter(c => ["t20", "10_overs", "5_overs", "the_hundred"].includes(c.format));
        }
        if (teamQ) {
          list = list.filter(c =>
            (c.teamAName || "").toLowerCase().includes(teamQ) ||
            (c.teamBName || "").toLowerCase().includes(teamQ)
          );
        }
        return makeJsonResponse({ success: true, classics: list.slice(0, 36) });
      }
    } catch {}
    return makeJsonResponse({ success: true, classics: [] });
  }

  if (path === "/api/hub") {
    try {
      const res = await safeFetchData("hub.json");
      if (res.ok) return res;
    } catch {}
    return makeJsonResponse({ success: true, classicsCount: 0, activeStreaks: [], dailyLeaders: [] });
  }

  return makeJsonResponse({ success: false, error: "Endpoint not found" }, 404);
}

async function apiFetch(endpoint, options = {}) {
  const base = getApiBase();

  // 1. Explicitly configured remote API server
  if (base) {
    return fetch(`${base}${endpoint}`, options);
  }

  // 2. GitHub Pages or static host -> direct to static data router
  if (isStaticHostingEnvironment()) {
    return staticApiRouter(endpoint, options);
  }

  // 3. Localhost: try live server first, fallback to static router if stopped or 404/5xx
  try {
    const res = await fetch(endpoint, options);
    if (res.ok || res.status === 400 || res.status === 401 || res.status === 403) {
      return res;
    }
    return staticApiRouter(endpoint, options);
  } catch (err) {
    return staticApiRouter(endpoint, options);
  }
}

function updateApiStatusIndicator() {
  const pill = document.getElementById("apiStatusPill");
  const label = document.getElementById("apiStatusLabel");
  const banner = document.getElementById("ghPagesNoticeBanner");
  const base = getApiBase();
  const isGhPages = window.location.hostname.endsWith("github.io");

  if (pill && label) {
    if (base) {
      pill.className = "api-status-pill connected";
      try {
        const u = new URL(base);
        label.textContent = `API: ${u.hostname}`;
      } catch {
        label.textContent = "API: Connected";
      }
    } else if (isGhPages) {
      pill.className = "api-status-pill disconnected";
      label.textContent = "API: Offline (Configure)";
    } else {
      pill.className = "api-status-pill connected";
      label.textContent = "API: Online";
    }
  }

  if (banner) {
    if (isGhPages && !base) {
      banner.classList.remove("hidden");
    } else {
      banner.classList.add("hidden");
    }
  }
}

function openApiModal() {
  const modal = document.getElementById("apiConfigModal");
  const input = document.getElementById("apiServerUrlInput");
  const statusMsg = document.getElementById("apiTestStatus");
  if (input) input.value = getApiBase() || "";
  if (statusMsg) statusMsg.textContent = "";
  if (modal) modal.classList.remove("hidden");
}

async function testApiConnection() {
  const input = document.getElementById("apiServerUrlInput");
  const statusMsg = document.getElementById("apiTestStatus");
  if (!input || !statusMsg) return;

  let url = input.value.trim().replace(/\/+$/, "");
  if (!url) {
    statusMsg.innerHTML = `<span style="color:var(--text-muted)">Testing default relative origin...</span>`;
  } else {
    if (!url.startsWith("http://") && !url.startsWith("https://")) {
      url = "https://" + url;
    }
    statusMsg.innerHTML = `<span style="color:var(--accent-gold)">Connecting to ${url}...</span>`;
  }

  try {
    const testUrl = url ? `${url}/api/overview` : `/api/overview`;
    const res = await fetch(testUrl, { signal: AbortSignal.timeout(6000) });
    const data = await res.json();
    if (data.success) {
      statusMsg.innerHTML = `<span style="color:var(--accent-green)">✅ Connection Successful! (${data.totalMatches} matches recorded in database)</span>`;
    } else {
      statusMsg.innerHTML = `<span style="color:var(--accent-red)">⚠️ Server responded with error: ${data.error || "Unknown"}</span>`;
    }
  } catch (err) {
    statusMsg.innerHTML = `<span style="color:var(--accent-red)">❌ Could not reach server: ${err.message}. Ensure CORS is enabled and URL is active.</span>`;
  }
}

// -----------------------------------------------------------------------------
// Universal Cricket Overs Formatter Helper
// -----------------------------------------------------------------------------
function formatCricketOvers(val, balls) {
  if (typeof balls === "number" && !isNaN(balls) && balls > 0) {
    return `${Math.floor(balls / 6)}.${balls % 6}`;
  }
  if (typeof val === "number" && !isNaN(val)) {
    const whole = Math.floor(val);
    const frac = val - whole;
    if (frac === 0) return `${whole}.0`;
    const remBalls = Math.round(frac * 6);
    if (remBalls >= 6) return `${whole + 1}.0`;
    return `${whole}.${remBalls}`;
  }
  if (typeof val === "string") {
    const num = parseFloat(val);
    if (!isNaN(num)) return formatCricketOvers(num, null);
    return val;
  }
  return "0.0";
}

// -----------------------------------------------------------------------------
// Universal Player Traits Metadata & Formatter
// -----------------------------------------------------------------------------
const TRAIT_INFO = {
  // Fielding traits
  safeHands: { label: "Safe Hands", icon: "🧤", class: "trait-fielding" },
  athleticFielder: { label: "Athletic Fielder", icon: "⚡", class: "trait-fielding" },
  directHitSpecialist: { label: "Direct Hit Specialist", icon: "🎯", class: "trait-fielding" },

  // Mental & Pressure traits
  bigMatchPlayer: { label: "Big Match Player", icon: "🏆", class: "trait-mental" },
  clutchPerformer: { label: "Clutch Performer", icon: "🔥", class: "trait-mental" },
  pressureHandler: { label: "Pressure Handler", icon: "🛡️", class: "trait-mental" },
  consistent: { label: "Consistent", icon: "📈", class: "trait-mental" },
  pressureSensitive: { label: "Pressure Sensitive", icon: "⚠️", class: "trait-negative" },

  // Game Situation traits
  powerplayExpert: { label: "Powerplay Expert", icon: "💥", class: "trait-situation" },
  middleOversSpecialist: { label: "Middle Overs Specialist", icon: "⏱️", class: "trait-situation" },
  deathOversExpert: { label: "Death Overs Expert", icon: "☠️", class: "trait-situation" },
  chaseMaster: { label: "Chase Master", icon: "🏃", class: "trait-situation" },

  // Captaincy & Leadership traits
  masterTactician: { label: "Master Tactician", icon: "🧠", class: "trait-captain" },
  aggressiveLeader: { label: "Aggressive Leader", icon: "⚔️", class: "trait-captain" },
  calmLeader: { label: "Calm Leader", icon: "🧊", class: "trait-captain" },
  inspirationalCaptain: { label: "Inspirational Captain", icon: "⭐", class: "trait-captain" },
  defensiveCaptain: { label: "Defensive Captain", icon: "🏰", class: "trait-captain" },
};

function formatTraitChip(key, showIcon = true) {
  const info = TRAIT_INFO[key] || {
    label: key.replace(/([A-Z])/g, " $1").trim(),
    icon: "🌟",
    class: "trait-mental",
  };
  const iconStr = showIcon && info.icon ? `${info.icon} ` : "";
  return `<span class="trait-chip ${info.class || ''}">${iconStr}${info.label}</span>`;
}

function renderDossierTraits(traitsObj) {
  const activeKeys = Object.entries(traitsObj || {})
    .filter(([_, val]) => Boolean(val))
    .map(([k]) => k);

  if (activeKeys.length === 0) {
    return `<span class="trait-chip-none">Standard Player Attributes (No special or mental traits assigned)</span>`;
  }

  return activeKeys.map((k) => formatTraitChip(k, true)).join("");
}

// -----------------------------------------------------------------------------
// Teams Loading & Dropdown Population
// -----------------------------------------------------------------------------
async function loadTeams() {
  try {
    const res = await apiFetch("/api/teams");
    if (!res.ok) return;
    const data = await res.json();
    if (data.success && Array.isArray(data.teams)) {
      state.teamsList = data.teams;
      const teamSelect = document.getElementById("teamSelect");
      if (teamSelect) {
        const currentVal = teamSelect.value || "All";
        let opts = `<option value="All">All Teams</option>`;
        for (const t of data.teams) {
          opts += `<option value="${t.id}">${escapeHtml(t.name)}</option>`;
        }
        teamSelect.innerHTML = opts;
        teamSelect.value = currentVal;
      }
    }
  } catch (err) {
    console.debug("Failed to load teams:", err);
  }
}

// -----------------------------------------------------------------------------
// DOM Content Loaded & Initialization
// -----------------------------------------------------------------------------
document.addEventListener("DOMContentLoaded", () => {
  updateApiStatusIndicator();
  initNavigation();
  initAutoRefresh();
  initPlayerSearchDebounce();
  initCompareAutocomplete();
  initOppMatchupAutocomplete();
  initOppTeamAutocomplete();
  renderFormatPills(state.rankingsScope);

  // Initial Data Load
  loadLiveStreams();
  loadRecentMatches();
  loadOverviewStats();
  loadTeams();
  recordAndLoadDailyVisit();
  loadHubHighlights();
  handleDeepLinks();
});

function handleDeepLinks() {
  try {
    const params = new URLSearchParams(window.location.search);
    const pId = params.get("player");
    const mId = params.get("match");
    const tab = params.get("tab");
    if (tab) switchTab(tab);
    if (pId && /^\d+$/.test(pId)) {
      setTimeout(() => openPlayerModal(Number(pId)), 150);
    } else if (mId && /^\d+$/.test(mId)) {
      setTimeout(() => openScorecardModal(Number(mId)), 150);
    }
  } catch {}
}

function copyShareUrl(queryKey, id, btnEl) {
  try {
    const url = new URL(window.location.href);
    url.search = `?${queryKey}=${id}`;
    url.hash = "";
    navigator.clipboard.writeText(url.toString());
    if (btnEl) {
      const prev = btnEl.textContent;
      btnEl.textContent = "✅ Link Copied!";
      setTimeout(() => { btnEl.textContent = prev; }, 2200);
    }
  } catch {
    alert(`Share URL: ${window.location.origin}/?${queryKey}=${id}`);
  }
}

// -----------------------------------------------------------------------------
// Navigation (Desktop & Mobile Synchronized)
// -----------------------------------------------------------------------------
function initNavigation() {
  const validTabs = ["live", "matches", "players", "compare", "rankings", "tournaments", "classics"];
  const hash = window.location.hash.replace("#", "");
  if (hash && validTabs.includes(hash)) {
    switchTab(hash);
  }

  window.addEventListener("hashchange", () => {
    const h = window.location.hash.replace("#", "");
    if (h && validTabs.includes(h)) {
      switchTab(h);
    }
  });
}

function switchTab(tabId) {
  state.currentTab = tabId;
  window.location.hash = tabId;

  // Update Desktop Nav Buttons
  document.querySelectorAll(".nav-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tab === tabId);
  });

  // Update Mobile Bottom Nav Buttons
  document.querySelectorAll(".mob-nav-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tab === tabId);
  });

  // Update Navigation Drawer Buttons
  document.querySelectorAll(".nav-drawer-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tab === tabId);
  });

  // Update Sections
  document.querySelectorAll(".tab-section").forEach((sec) => {
    sec.classList.toggle("hidden", sec.id !== `tab-${tabId}`);
    sec.classList.toggle("active", sec.id === `tab-${tabId}`);
  });

  // Lazy load tab data
  if (tabId === "live") {
    loadLiveStreams();
  } else if (tabId === "matches") {
    loadRecentMatches();
  } else if (tabId === "players") {
    loadPlayers();
  } else if (tabId === "compare") {
    // If comparison already has inputs, refresh comparison
    if (state.compareP1 && state.compareP2) {
      runPlayerComparison();
    }
  } else if (tabId === "rankings") {
    renderFormatPills(state.rankingsScope);
    loadRankings();
  } else if (tabId === "tournaments") {
    loadTournaments();
  } else if (tabId === "classics") {
    loadHubHighlights();
    loadClassicsVault();
  }

  // Scroll to top of content on mobile
  if (window.innerWidth <= 768) {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
}

// -----------------------------------------------------------------------------
// Auto-Refresh & Synchronization
// -----------------------------------------------------------------------------
function initAutoRefresh() {
  const toggle = document.getElementById("autoRefreshToggle");
  const manualBtn = document.getElementById("manualRefreshBtn");

  toggle.addEventListener("change", (e) => {
    state.autoRefresh = e.target.checked;
    if (state.autoRefresh) {
      startRefreshTimer();
    } else {
      stopRefreshTimer();
    }
  });

  manualBtn.addEventListener("click", () => {
    manualBtn.classList.add("spinning");
    refreshActiveTabData().finally(() => {
      setTimeout(() => manualBtn.classList.remove("spinning"), 600);
    });
  });

  startRefreshTimer();
}

function startRefreshTimer() {
  stopRefreshTimer();
  state.refreshTimer = setInterval(() => {
    if (state.autoRefresh) {
      // Do not poll if user has a modal open to prevent interrupting inspection
      const anyModalOpen = document.querySelectorAll(".modal-backdrop:not(.hidden)").length > 0;
      if (!anyModalOpen) {
        // Poll ONLY live matches in background to keep live badge and cards updated
        // NEVER poll inactive tabs automatically to eliminate loading spinner flashes
        loadLiveStreams(true);
      }
    }
  }, state.refreshIntervalMs);
}

function stopRefreshTimer() {
  if (state.refreshTimer) {
    clearInterval(state.refreshTimer);
    state.refreshTimer = null;
  }
}

async function refreshActiveTabData(isBackground = false) {
  if (state.currentTab === "live") return loadLiveStreams(isBackground);
  if (state.currentTab === "matches") return loadRecentMatches();
  if (state.currentTab === "players") return loadPlayers();
  if (state.currentTab === "rankings") return loadRankings();
  if (state.currentTab === "tournaments") return loadTournaments();
}

// -----------------------------------------------------------------------------
// TAB 1: Live Streaming Matches
// -----------------------------------------------------------------------------
async function loadLiveStreams(isBackground = false) {
  const container = document.getElementById("liveStreamContainer");
  const liveBadge = document.getElementById("liveBadge");
  const liveBadgeText = document.getElementById("liveBadgeText");
  const activeCountTag = document.getElementById("activeMatchCount");

  try {
    const res = await apiFetch("/api/live");
    const data = await res.json();

    if (!data.success) throw new Error(data.error);
    state.liveMatches = data.matches || [];

    // Update Header Live Badge
    if (state.liveMatches.length > 0) {
      liveBadge.classList.remove("hidden");
      liveBadgeText.textContent = `${state.liveMatches.length} MATCH${state.liveMatches.length > 1 ? "ES" : ""} LIVE`;
      if (activeCountTag) {
        activeCountTag.textContent = `🟢 ${state.liveMatches.length} Match${state.liveMatches.length > 1 ? "es" : ""} In Progress`;
      }
    } else {
      liveBadge.classList.add("hidden");
      if (activeCountTag) {
        activeCountTag.textContent = "⚪ No Active Matches";
      }
    }

    if (state.currentTab === "live") {
      // Fingerprint match state so we only update DOM if something actually changed
      const liveFingerprint = JSON.stringify(state.liveMatches.map(m => [
        m.matchId, m.score, m.overs, m.crr, m.rrr,
        m.striker?.name, m.striker?.runs, m.striker?.balls,
        m.nonStriker?.name, m.nonStriker?.runs, m.nonStriker?.balls,
        m.currentBowler?.name, m.currentBowler?.wickets, m.currentBowler?.runs, m.currentBowler?.overs,
        (m.currentOverBalls || []).join(",")
      ]));

      if (state._lastLiveFingerprint !== liveFingerprint) {
        state._lastLiveFingerprint = liveFingerprint;
        renderLiveStreams(state.liveMatches);
      }
    }
  } catch (err) {
    if (!isBackground) {
      console.error("Error loading live streams:", err);
      container.innerHTML = `
        <div class="offline-stream-card">
          <div class="offline-icon">⚠️</div>
          <div class="offline-title">Unable to Connect to Live Feeds</div>
          <div class="offline-desc">${err.message || "Failed to reach the Virtual Cricket simulation engine."}</div>
          <button class="action-btn-primary" onclick="loadLiveStreams()">Retry Connection</button>
        </div>
      `;
    }
  }
}

function renderLiveStreams(matches) {
  const container = document.getElementById("liveStreamContainer");

  if (!matches || matches.length === 0) {
    container.innerHTML = `
      <div class="offline-stream-card">
        <div class="offline-icon">📡</div>
        <div class="offline-title">No Matches Currently Streaming</div>
        <div class="offline-desc">
          There are no active matches taking place in Discord right now. When matches start, real-time ball-by-ball scorecards, run-rate calculators, and channel stream links will automatically broadcast here.
        </div>
        <button class="action-btn-primary" onclick="switchTab('matches')">Browse Completed Match Archives</button>
      </div>
    `;
    return;
  }

  container.innerHTML = matches.map((m) => {
    let discordBtn = "";
    if (m.discord && m.discord.channelUrl) {
      discordBtn = `
        <a href="${m.discord.channelUrl}" target="_blank" rel="noopener noreferrer" class="discord-channel-pill" title="Jump straight to this live match channel in Discord">
          <svg class="discord-icon" viewBox="0 0 24 24">
            <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994.021-.041.001-.09-.041-.106a13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.929 1.793 8.18 1.793 12.061 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.894.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z"/>
          </svg>
          Watch in ${m.discord.channelName} ↗
        </a>
      `;
    } else {
      discordBtn = `
        <span class="discord-channel-pill" style="cursor: default; opacity: 0.85;">
          ${m.discord ? m.discord.channelName : "#match-arena"}
        </span>
      `;
    }

    const ballChips = (m.currentOverBalls || []).map((b) => {
      let cls = "ball-chip";
      const bStr = String(b).trim();
      if (bStr === "0" || bStr === "•") cls += " dot";
      else if (bStr === "4") cls += " boundary-four";
      else if (bStr === "6") cls += " boundary-six";
      else if (bStr.toUpperCase().includes("W")) cls += " wicket";
      return `<div class="${cls}">${bStr}</div>`;
    }).join("");

    let equationHtml = "";
    if (m.target && m.currentInnings >= 2) {
      const runs = parseInt(m.score.split("/")[0]) || 0;
      const needed = Math.max(0, m.target - runs);
      equationHtml = `
        <div class="match-equation-banner">
          <span>⚡ <strong>${m.battingTeamName}</strong> need <strong>${needed}</strong> runs to win</span>
          <span>CRR: <strong>${m.crr}</strong> ${m.rrr ? `| RRR: <strong>${m.rrr}</strong>` : ""} | Target: <strong>${m.target}</strong></span>
        </div>
      `;
    } else {
      equationHtml = `
        <div class="match-equation-banner">
          <span>🏏 1st Innings: <strong>${m.battingTeamName}</strong> are setting the target</span>
          <span>Current Run Rate: <strong>${m.crr}</strong></span>
        </div>
      `;
    }

    const strikerHtml = m.striker ? `
      <div class="batter-live-row striker">
        <span class="batter-name-lbl"><span class="striker-star">*</span>${m.striker.name}</span>
        <span class="batter-stats-lbl">${m.striker.runs} (${m.striker.balls}b) • ${m.striker.fours}x4 ${m.striker.sixes}x6 (SR: ${m.striker.strikeRate})</span>
      </div>
    ` : `<div class="batter-live-row"><span class="text-muted">Awaiting next batter...</span></div>`;

    const nonStrikerHtml = m.nonStriker ? `
      <div class="batter-live-row">
        <span class="batter-name-lbl">${m.nonStriker.name}</span>
        <span class="batter-stats-lbl">${m.nonStriker.runs} (${m.nonStriker.balls}b) • (SR: ${m.nonStriker.strikeRate})</span>
      </div>
    ` : "";

    const bowlerHtml = m.currentBowler ? `
      <div class="bowler-live-row">
        <span class="bowler-name-lbl">🎯 ${m.currentBowler.name}</span>
        <span class="bowler-stats-lbl">${m.currentBowler.wickets}/${m.currentBowler.runs} (${formatCricketOvers(m.currentBowler.overs)} ov) • Econ: ${m.currentBowler.economy}</span>
      </div>
    ` : `<div class="bowler-live-row"><span class="text-muted">Over in progress...</span></div>`;

    const formattedTeamOvers = formatCricketOvers(m.overs);

    return `
      <div class="live-match-card">
        <div class="match-card-topbar">
          <div class="match-meta-tags">
            <span class="format-badge">${m.format}</span>
            <span class="stadium-badge">🏟️ ${m.stadiumName}</span>
            <span class="stadium-badge">📍 ${m.pitchType}</span>
            <span class="stadium-badge">⛅ ${m.weather}</span>
          </div>
          <div style="display: flex; align-items: center; gap: 8px;">
            <button class="action-btn-scorecard-top" onclick="openScorecardModal(${m.matchId || m.id})">
              📊 Scorecard
            </button>
            ${discordBtn}
          </div>
        </div>

        <div class="match-score-hero" onclick="openScorecardModal(${m.matchId || m.id})" style="cursor: pointer;" title="Click to view ongoing scorecard">
          <div class="team-score-block team-a">
            <div class="team-shield">${m.teamA.shortName || m.teamA.name.slice(0, 3)}</div>
            <div class="team-info-box">
              <span class="team-name">${m.teamA.name}</span>
              ${m.teamA.isBatting || (m.battingTeamName === m.teamA.name && !m.teamA.yetToBat) ? `
                <span class="team-score-live">${m.teamA.score || m.score} <span class="live-dot" title="Batting Now"></span></span>
                <span class="team-overs-live">(${m.teamA.overs || formattedTeamOvers} / ${m.totalOversMax} ov)</span>
              ` : m.teamA.yetToBat || (m.currentInnings <= 1 && m.battingTeamName !== m.teamA.name && !m.teamA.score) ? `
                <span class="team-score-live yet-to-bat-badge">Yet to bat</span>
              ` : `
                <span class="team-score-live completed-score">${m.teamA.score || m.score}</span>
                <span class="team-overs-live">${(m.teamA.overs || "").startsWith("(") ? m.teamA.overs : `(${m.teamA.overs || ""})`}</span>
              `}
            </div>
          </div>

          <div class="vs-center-col">
            <div class="vs-badge">VS</div>
            <div class="innings-tag">INNINGS ${m.currentInnings} OF ${m.totalInnings}</div>
          </div>

          <div class="team-score-block team-b">
            <div class="team-shield">${m.teamB.shortName || m.teamB.name.slice(0, 3)}</div>
            <div class="team-info-box">
              <span class="team-name">${m.teamB.name}</span>
              ${m.teamB.isBatting || (m.battingTeamName === m.teamB.name && !m.teamB.yetToBat) ? `
                <span class="team-score-live">${m.teamB.score || m.score} <span class="live-dot" title="Batting Now"></span></span>
                <span class="team-overs-live">(${m.teamB.overs || formattedTeamOvers} / ${m.totalOversMax} ov)</span>
              ` : m.teamB.yetToBat || (m.currentInnings <= 1 && m.battingTeamName !== m.teamB.name && !m.teamB.score) ? `
                <span class="team-score-live yet-to-bat-badge">Yet to bat</span>
              ` : `
                <span class="team-score-live completed-score">${m.teamB.score || m.score}</span>
                <span class="team-overs-live">${(m.teamB.overs || "").startsWith("(") ? m.teamB.overs : `(${m.teamB.overs || ""})`}</span>
              `}
            </div>
          </div>
        </div>

        ${equationHtml}

        <div class="crease-details-grid">
          <div class="crease-box">
            <div class="crease-box-title">🏏 Batters at the Crease</div>
            ${strikerHtml}
            ${nonStrikerHtml}
          </div>

          <div class="crease-box">
            <div class="crease-box-title">⚡ Current Bowling Attack</div>
            ${bowlerHtml}
          </div>
        </div>

        <div class="over-tracker-area">
          <span class="over-label">This Over:</span>
          <div class="ball-chips-list">
            ${ballChips.length > 0 ? ballChips : '<span style="color: var(--text-muted); font-size: 13px;">New over starting...</span>'}
          </div>
        </div>

        <div class="live-card-actions-bar">
          <button class="action-btn-scorecard-live" onclick="openScorecardModal(${m.matchId || m.id})">
            📊 View Ongoing Scorecard ➔
          </button>
        </div>
      </div>
    `;
  }).join("");
}

// -----------------------------------------------------------------------------
// TAB 2: Recent Completed Matches
// -----------------------------------------------------------------------------
async function loadRecentMatches() {
  const container = document.getElementById("recentMatchesList");
  try {
    let url = "/api/matches/recent?limit=24";
    if (state.recentFormatFilter && state.recentFormatFilter !== "all") {
      url += `&format=${state.recentFormatFilter}`;
    }

    const res = await apiFetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`HTTP error ${res.status}`);
    const data = await res.json();
    if (!data.success) throw new Error(data.error);

    state.recentMatches = data.matches || [];
    renderRecentMatches(state.recentMatches);
  } catch (err) {
    console.error("Error loading recent matches:", err);
    container.innerHTML = `<div class="loading-state"><p>Failed to load matches: ${err.message}</p></div>`;
  }
}

function filterRecentMatches(format) {
  state.recentFormatFilter = format;
  document.querySelectorAll(".filter-pill").forEach((btn) => {
    btn.classList.toggle("active", btn.textContent.toLowerCase() === format);
  });
  loadRecentMatches();
}

function renderRecentMatches(matches) {
  const container = document.getElementById("recentMatchesList");

  let liveMatchesHtml = "";
  if (state.liveMatches && state.liveMatches.length > 0) {
    liveMatchesHtml = state.liveMatches.map((lm) => {
      return `
        <div class="live-match-banner-card" onclick="openScorecardModal(${lm.matchId || lm.id})" style="cursor: pointer;" title="Click to view ongoing scorecard">
          <div class="live-banner-left">
            <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 6px; flex-wrap: wrap;">
              <span class="live-scorecard-badge">🔴 LIVE MATCH</span>
              <span style="font-size: 12px; color: var(--text-muted);">${lm.format} • ${lm.stadiumName}</span>
              <span class="channel-indicator">${lm.discord ? lm.discord.channelName : "#match-stream"}</span>
            </div>
            <div style="display: flex; align-items: center; gap: 16px; font-weight: 700; font-size: 15px; flex-wrap: wrap;">
              <span>${lm.teamA.name}: <span style="color: var(--accent-cyan);">${lm.teamA.score || lm.score || "Yet to bat"}</span></span>
              <span style="color: var(--text-muted); font-size: 12px;">vs</span>
              <span>${lm.teamB.name}: <span style="color: var(--accent-gold);">${lm.teamB.score || "Yet to bat"}</span></span>
            </div>
            <div style="font-size: 12px; color: var(--text-secondary); margin-top: 4px;">
              Innings ${lm.currentInnings} in progress • CRR: ${lm.crr}
            </div>
          </div>
          <div class="live-banner-right">
            <button class="action-btn-scorecard-live" onclick="event.stopPropagation(); openScorecardModal(${lm.matchId || lm.id})">
              📊 View Ongoing Scorecard ➔
            </button>
          </div>
        </div>
      `;
    }).join("");
  }

  if (!matches || matches.length === 0) {
    if (liveMatchesHtml) {
      container.innerHTML = liveMatchesHtml + `
        <div style="grid-column: 1 / -1; text-align: center; padding: 24px; color: var(--text-muted);">
          No completed match archives found for this filter.
        </div>
      `;
    } else {
      container.innerHTML = `
        <div style="grid-column: 1 / -1; text-align: center; padding: 48px; color: var(--text-muted);">
          No completed matches found for this filter.
        </div>
      `;
    }
    return;
  }

  const completedHtml = matches.map((m) => {
    const formattedDate = m.completedAt ? new Date(m.completedAt).toLocaleDateString(undefined, {
      month: "short", day: "numeric", hour: "2-digit", minute: "2-digit"
    }) : "Recent";

    const aOvers = formatCricketOvers(m.teamAOvers);
    const bOvers = formatCricketOvers(m.teamBOvers);

    return `
      <div class="recent-match-card" onclick="openScorecardModal(${m.id})">
        <div class="card-header-row">
          <span>${m.format} • ${m.stadiumName}</span>
          <span class="channel-indicator">${m.channel ? m.channel.name : "#match-stream"}</span>
        </div>

        <div class="teams-scores-box">
          <div class="team-line">
            <span class="team-line-name">${m.teamAName}</span>
            <span class="team-line-score">${m.teamAScore}/${m.teamAWickets} (${aOvers} ov)</span>
          </div>
          <div class="team-line">
            <span class="team-line-name">${m.teamBName}</span>
            <span class="team-line-score">${m.teamBScore}/${m.teamBWickets} (${bOvers} ov)</span>
          </div>
        </div>

        <div class="match-result-text">🏆 ${m.resultDescription || `${m.winnerTeamName} won`}</div>
        ${m.playerOfMatchName ? `<div class="pom-badge">⭐ Player of Match: ${m.playerOfMatchName}</div>` : ""}

        <div style="font-size: 11px; color: var(--text-muted); display: flex; justify-content: space-between; align-items: center; margin-top: 4px;">
          <span>${formattedDate}</span>
          <span style="color: var(--accent-cyan); font-weight: 600;">View Scorecard ➔</span>
        </div>
      </div>
    `;
  }).join("");

  container.innerHTML = liveMatchesHtml + completedHtml;
}

// -----------------------------------------------------------------------------
// Scorecard Modal
// -----------------------------------------------------------------------------
async function openScorecardModal(matchId) {
  const modal = document.getElementById("scorecardModal");
  const modalTitle = document.getElementById("scorecardModalTitle");
  const modalBody = document.getElementById("scorecardModalBody");

  modal.classList.remove("hidden");
  modalTitle.textContent = `Match #${matchId} Scorecard`;
  modalBody.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>Fetching official scorecard...</p></div>`;

  try {
    const res = await apiFetch(`/api/matches/${matchId}`);
    const data = await res.json();
    if (!data.success) throw new Error(data.error);

    const m = data.match || {};
    const inns = data.innings || [];

    const isLive = m.status === "live" || m.status === "in_progress";
    const tAName = m.teamAName || m.team_a_name || "Team A";
    const tBName = m.teamBName || m.team_b_name || "Team B";
    modalTitle.innerHTML = `
      <span>${tAName} vs ${tBName} (${(m.format || "").toUpperCase()})</span>
      ${isLive ? '<span class="live-scorecard-badge" style="margin-left: 10px;">🔴 LIVE ONGOING</span>' : ''}
      <button class="share-link-btn" onclick="copyShareUrl('match', ${matchId}, this)">🔗 Share Scorecard</button>
    `;

    const stadiumDisplay = m.stadiumName || m.stadium_name || "Official Cricket Ground";
    const channelDisplay = m.channelName || m.channel?.name || "#match-stream";

    let html = `
      <div style="background: rgba(0,0,0,0.35); padding: 16px; border-radius: var(--radius-md); border-left: 3px solid ${isLive ? 'var(--accent-crimson)' : 'var(--accent-gold)'}; margin-bottom: 20px;">
        <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px;">
          <div style="font-size: 16px; font-weight: 700; color: #fff;">
            ${isLive ? '<span style="color: var(--accent-crimson); margin-right: 6px;">●</span>' : ''}${m.resultDescription || m.result_description || "Match Completed"}
          </div>
          ${isLive ? `
            <button onclick="openScorecardModal(${matchId})" class="action-btn-scorecard-live" style="padding: 4px 10px; font-size: 11px;">
              🔄 Refresh Scorecard
            </button>
          ` : ''}
        </div>
        <div style="font-size: 13px; color: var(--text-muted); margin-top: 6px; display: flex; flex-wrap: wrap; gap: 16px; align-items: center;">
          <span>🏟️ Venue: <strong style="color: #fff;">${stadiumDisplay}</strong></span>
          <span>📺 Channel: <strong style="color: var(--accent-gold);">${channelDisplay}</strong></span>
        </div>
      </div>
    `;

    for (const inn of inns) {
      const batCard = inn.battingCard || inn.batting_card || [];
      const rawBowlCard = inn.bowlingCard || inn.bowling_card || [];
      // Filter out bowlers who didn't bowl
      const bowlCard = rawBowlCard.filter((w) => {
        const overs = Number(w.overs ?? 0);
        const balls = Number(w.balls ?? w.ballsBowled ?? w.oversBowled ?? 0);
        const wickets = Number(w.wickets ?? 0);
        const runs = Number(w.runs ?? w.runsConceded ?? 0);
        return overs > 0 || balls > 0 || wickets > 0 || runs > 0;
      });
      const innNumber = inn.inningsNumber ?? inn.innings_number ?? 1;
      const teamTitle = inn.battingTeamName || inn.teamName || (innNumber === 1 ? tAName : tBName) || `Innings ${innNumber}`;
      const runs = inn.totalRuns ?? inn.total_runs ?? 0;
      const wkts = inn.totalWickets ?? inn.total_wickets ?? 0;
      const balls = inn.totalBalls ?? inn.total_balls ?? 0;
      const totalOvers = inn.overs || formatCricketOvers(null, balls);

      html += `
        <div style="margin-top: 24px;">
          <div class="innings-section-title">
            Innings ${innNumber}: ${teamTitle} — ${runs}/${wkts} (${totalOvers} ov)
          </div>
          
          <div class="table-scroll-wrap">
            <table class="card-table">
              <thead>
                <tr>
                  <th>Batter</th>
                  <th>Dismissal</th>
                  <th style="text-align: right;">R</th>
                  <th style="text-align: right;">B</th>
                  <th style="text-align: right;">4s</th>
                  <th style="text-align: right;">6s</th>
                  <th style="text-align: right;">SR</th>
                </tr>
              </thead>
              <tbody>
                ${batCard.length > 0 ? batCard.map((b) => `
                  <tr>
                    <td style="font-weight: 600; color: #fff;">${b.name || b.playerName || "Batter"}</td>
                    <td style="color: var(--text-muted); font-size: 12px;">${b.dismissal || "not out"}</td>
                    <td style="text-align: right; font-weight: 700; color: var(--accent-gold);">${b.runs ?? 0}</td>
                    <td style="text-align: right; color: var(--text-muted);">${b.balls ?? 0}</td>
                    <td style="text-align: right;">${b.fours ?? 0}</td>
                    <td style="text-align: right;">${b.sixes ?? 0}</td>
                    <td style="text-align: right; font-family: var(--font-mono);">${b.strikeRate ?? (b.balls > 0 ? ((b.runs / b.balls) * 100).toFixed(1) : "0.0")}</td>
                  </tr>
                `).join("") : `
                  <tr><td colspan="7" style="text-align: center; color: var(--text-muted); padding: 12px;">Batting records not recorded</td></tr>
                `}
              </tbody>
            </table>
          </div>

          <div class="table-scroll-wrap" style="margin-top: 14px;">
            <table class="card-table">
              <thead>
                <tr>
                  <th>Bowler</th>
                  <th style="text-align: right;">O</th>
                  <th style="text-align: right;">M</th>
                  <th style="text-align: right;">R</th>
                  <th style="text-align: right;">W</th>
                  <th style="text-align: right;">Econ</th>
                </tr>
              </thead>
              <tbody>
                ${bowlCard.length > 0 ? bowlCard.map((w) => `
                  <tr>
                    <td style="font-weight: 600; color: #fff;">${w.name || w.bowlerName || "Bowler"}</td>
                    <td style="text-align: right;">${formatCricketOvers(w.overs, w.balls)}</td>
                    <td style="text-align: right; color: var(--text-muted);">${w.maidens ?? 0}</td>
                    <td style="text-align: right;">${w.runs ?? w.runsConceded ?? 0}</td>
                    <td style="text-align: right; font-weight: 700; color: var(--accent-crimson);">${w.wickets ?? 0}</td>
                    <td style="text-align: right; font-family: var(--font-mono);">${w.economy ?? (w.overs > 0 ? (w.runs / w.overs).toFixed(2) : "0.00")}</td>
                  </tr>
                `).join("") : `
                  <tr><td colspan="6" style="text-align: center; color: var(--text-muted); padding: 12px;">No bowling figures recorded</td></tr>
                `}
              </tbody>
            </table>
          </div>
        </div>
      `;
    }

    modalBody.innerHTML = html;
  } catch (err) {
    modalBody.innerHTML = `<div class="loading-state"><p>Failed to load scorecard: ${err.message}</p></div>`;
  }
}

// -----------------------------------------------------------------------------
// TAB 3: Players & Advanced Stats Filters
// -----------------------------------------------------------------------------
function initPlayerSearchDebounce() {
  const searchInput = document.getElementById("playerSearchInput");
  let timer;
  searchInput.addEventListener("input", (e) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      state.playerSearchQuery = e.target.value;
      state.playersPage = 1;
      loadPlayers();
    }, 300);
  });
}

function applyPlayerFilters() {
  state.playerCountryFilter = document.getElementById("countrySelect").value;
  state.playerTeamFilter = document.getElementById("teamSelect") ? document.getElementById("teamSelect").value : "All";
  state.playerRoleFilter = document.getElementById("roleSelect").value;
  state.playerTierFilter = document.getElementById("tierSelect").value;
  state.playerTraitFilter = document.getElementById("traitSelect").value;
  state.playerBowlingStyleFilter = document.getElementById("bowlingStyleSelect").value;
  state.playerBattingStyleFilter = document.getElementById("battingStyleSelect").value;
  state.playerSortBy = document.getElementById("sortSelect").value;
  state.playersPage = 1;
  loadPlayers();
}

function resetPlayerFilters() {
  document.getElementById("playerSearchInput").value = "";
  document.getElementById("countrySelect").value = "All";
  if (document.getElementById("teamSelect")) document.getElementById("teamSelect").value = "All";
  document.getElementById("roleSelect").value = "All";
  document.getElementById("tierSelect").value = "All";
  document.getElementById("traitSelect").value = "All";
  document.getElementById("bowlingStyleSelect").value = "All";
  document.getElementById("battingStyleSelect").value = "All";
  document.getElementById("sortSelect").value = "overall";

  state.playerSearchQuery = "";
  state.playerCountryFilter = "All";
  state.playerTeamFilter = "All";
  state.playerRoleFilter = "All";
  state.playerTierFilter = "All";
  state.playerTraitFilter = "All";
  state.playerBowlingStyleFilter = "All";
  state.playerBattingStyleFilter = "All";
  state.playerSortBy = "overall";
  state.playersPage = 1;

  loadPlayers();
}

let _playersRequestId = 0;

async function loadPlayers() {
  const reqId = ++_playersRequestId;
  const grid = document.getElementById("playersGrid");
  grid.innerHTML = `<div class="loading-state" style="grid-column: 1 / -1;"><div class="spinner"></div><p>Searching player database...</p></div>`;

  try {
    const params = new URLSearchParams({
      page: state.playersPage,
      limit: 36,
      sort: state.playerSortBy,
    });
    if (state.playerSearchQuery) params.append("search", state.playerSearchQuery);
    if (state.playerCountryFilter !== "All") params.append("country", state.playerCountryFilter);
    if (state.playerTeamFilter && state.playerTeamFilter !== "All") params.append("team", state.playerTeamFilter);
    if (state.playerRoleFilter !== "All") params.append("role", state.playerRoleFilter);
    if (state.playerTierFilter !== "All") params.append("tier", state.playerTierFilter);
    if (state.playerTraitFilter !== "All") params.append("trait", state.playerTraitFilter);
    if (state.playerBowlingStyleFilter !== "All") params.append("bowlingStyle", state.playerBowlingStyleFilter);
    if (state.playerBattingStyleFilter !== "All") params.append("battingStyle", state.playerBattingStyleFilter);

    const res = await apiFetch(`/api/players?${params.toString()}`, { signal: AbortSignal.timeout(8000) });
    if (reqId !== _playersRequestId) return;
    if (!res.ok) throw new Error(`HTTP error ${res.status}`);
    const data = await res.json();
    if (reqId !== _playersRequestId) return;
    if (!data.success) throw new Error(data.error);

    state.playersTotalPages = data.totalPages || 1;
    updateActiveFilterBadge();
    const metaEl = document.getElementById("playersResultsMeta");
    if (metaEl) {
      const total = data.total != null ? data.total : (data.players || []).length;
      metaEl.textContent = `${total.toLocaleString()} players`;
    }
    renderPlayers(data.players || []);
    renderPagination(data.page, data.totalPages);
  } catch (err) {
    if (reqId !== _playersRequestId) return;
    console.error("Error loading players:", err);
    grid.innerHTML = `<div class="loading-state" style="grid-column: 1 / -1;"><p>Failed to load players: ${err.message}</p></div>`;
  }
}

function renderPlayers(players) {
  const grid = document.getElementById("playersGrid");
  if (!players || players.length === 0) {
    grid.innerHTML = `
      <div style="grid-column: 1 / -1; text-align: center; padding: 48px; color: var(--text-muted);">
        No players found matching your criteria. Try adjusting the search query or filters.
      </div>
    `;
    return;
  }

  grid.innerHTML = players.map((p) => {
    state.playersListCache[p.id] = p;
    const isCompared = state.multiCompareIds.includes(Number(p.id));
    const formattedArch = (p.archetype || "").replace(/_/g, " ").toUpperCase();
    const activeTraits = Object.entries(p.traits || {})
      .filter(([_, val]) => Boolean(val))
      .map(([k]) => k);

    const teamTag = p.primaryTeam
      ? ` • <span style="color: var(--accent-cyan); font-weight: 600;">🛡️ ${escapeHtml(p.primaryTeam)}</span>`
      : "";

    return `
      <div class="player-card ${isCompared ? "in-compare" : ""}" data-player-id="${p.id}" onclick="openPlayerModal(${p.id})">
        <div class="player-card-header">
          <div class="player-name-col">
            <span class="player-card-name">${escapeHtml(p.name)}</span>
            <span class="player-card-nation">${escapeHtml(p.country)} • Age ${p.age}${teamTag}</span>
          </div>
          <div class="overall-rating-badge">
            <span class="rating-num">${p.overallRating}</span>
            <span class="rating-lbl">OVR</span>
          </div>
        </div>

        <div class="player-role-row">
          <span class="archetype-tag">${formattedArch}</span>
          ${p.isWicketKeeper ? '<span class="archetype-tag" style="color: var(--accent-gold); border-color: rgba(255,210,20,0.3);">🧤 WK</span>' : ""}
        </div>

        <div class="player-ratings-bar-row">
          <div class="rating-metric">
            <span class="metric-name">Batting</span>
            <span class="metric-val">${p.battingRating}</span>
          </div>
          <div class="rating-metric">
            <span class="metric-name">Bowling</span>
            <span class="metric-val">${p.bowlingRating}</span>
          </div>
          <div class="rating-metric">
            <span class="metric-name">Fielding</span>
            <span class="metric-val">${p.fieldingRating}</span>
          </div>
          <div class="rating-metric">
            <span class="metric-name">Captaincy</span>
            <span class="metric-val">${p.captaincyRating}</span>
          </div>
        </div>

        ${activeTraits.length > 0 ? `
          <div class="player-traits-row">
            ${activeTraits.map(k => formatTraitChip(k)).join("")}
          </div>
        ` : `
          <div class="player-traits-row">
            <span class="trait-chip-none">No active traits</span>
          </div>
        `}

        <div style="margin-top: 6px; padding-top: 8px; border-top: 1px solid rgba(255,255,255,0.04); display: flex; justify-content: space-between; font-size: 12px; color: var(--text-muted);">
          <span>Mat: <strong style="color: #fff;">${p.stats.matches}</strong></span>
          <span>Runs: <strong style="color: #fff;">${p.stats.runs.toLocaleString()}</strong> (${p.stats.hundreds}x100)</span>
          <span>Wkts: <strong style="color: #fff;">${p.stats.wickets}</strong></span>
        </div>

        <div style="margin-top: 10px; display: flex; gap: 6px;" onclick="event.stopPropagation()">
          <button class="card-action-btn-sm" onclick="openPlayerModal(${p.id}, 'overview')">📊 Profile</button>
          <button class="card-action-btn-sm matchup" onclick="openPlayerModal(${p.id}, 'matchups')">⚔️ vs Opp</button>
          <button class="card-action-btn-sm compare-btn ${isCompared ? "selected" : ""}" data-compare-id="${p.id}" onclick="toggleMultiCompare(${p.id})">${isCompared ? "✓ Added" : "+ Compare"}</button>
        </div>
      </div>
    `;
  }).join("");
}

function renderPagination(currentPage, totalPages) {
  const container = document.getElementById("playersPagination");
  if (totalPages <= 1) {
    container.innerHTML = "";
    return;
  }

  let html = "";
  if (currentPage > 1) {
    html += `<button class="page-btn" onclick="goToPlayerPage(${currentPage - 1})">« Prev</button>`;
  }

  const start = Math.max(1, currentPage - 2);
  const end = Math.min(totalPages, currentPage + 2);

  for (let i = start; i <= end; i++) {
    html += `<button class="page-btn ${i === currentPage ? "active" : ""}" onclick="goToPlayerPage(${i})">${i}</button>`;
  }

  if (currentPage < totalPages) {
    html += `<button class="page-btn" onclick="goToPlayerPage(${currentPage + 1})">Next »</button>`;
  }

  container.innerHTML = html;
}

function goToPlayerPage(p) {
  state.playersPage = p;
  loadPlayers();
  window.scrollTo({ top: 300, behavior: "smooth" });
}

// -----------------------------------------------------------------------------
// TAB 4: Player Comparison Tool (Head to Head)
// -----------------------------------------------------------------------------
function initCompareAutocomplete() {
  setupAutocomplete("compareP1Input", "compareP1Dropdown", (name) => {
    state.compareP1 = name;
  });
  setupAutocomplete("compareP2Input", "compareP2Dropdown", (name) => {
    state.compareP2 = name;
  });
}

function setupAutocomplete(inputId, dropdownId, onSelect) {
  const input = document.getElementById(inputId);
  const dropdown = document.getElementById(dropdownId);
  let debounce;

  input.addEventListener("input", (e) => {
    clearTimeout(debounce);
    const q = e.target.value.trim();
    if (q.length < 2) {
      dropdown.classList.add("hidden");
      dropdown.innerHTML = "";
      return;
    }

    debounce = setTimeout(async () => {
      try {
        const res = await apiFetch(`/api/players?search=${encodeURIComponent(q)}&limit=6`);
        const data = await res.json();
        if (data.success && data.players.length > 0) {
          dropdown.innerHTML = data.players.map(p => `
            <div class="autocomplete-item" onclick="selectAutocomplete('${inputId}', '${dropdownId}', '${p.name.replace(/'/g, "\\'")}')">
              <span class="item-name">${p.name}</span>
              <span class="item-meta">${p.country} • ${p.overallRating} OVR</span>
            </div>
          `).join("");
          dropdown.classList.remove("hidden");
        } else {
          dropdown.classList.add("hidden");
        }
      } catch {
        dropdown.classList.add("hidden");
      }
    }, 250);
  });

  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      dropdown.classList.add("hidden");
      runPlayerComparison();
    }
  });

  document.addEventListener("click", (e) => {
    if (!input.contains(e.target) && !dropdown.contains(e.target)) {
      dropdown.classList.add("hidden");
    }
  });
}

function selectAutocomplete(inputId, dropdownId, name) {
  const input = document.getElementById(inputId);
  input.value = name;
  document.getElementById(dropdownId).classList.add("hidden");
  if (inputId === "compareP1Input") state.compareP1 = name;
  if (inputId === "compareP2Input") state.compareP2 = name;
}

function setCompareFormat(fmt) {
  state.compareFormat = fmt;
  document.querySelectorAll(".compare-format-pills .format-pill").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.format === fmt);
  });
  if (state.compareP1 && state.compareP2) {
    runPlayerComparison();
  }
}

function quickCompare(p1, p2) {
  document.getElementById("compareP1Input").value = p1;
  document.getElementById("compareP2Input").value = p2;
  state.compareP1 = p1;
  state.compareP2 = p2;
  runPlayerComparison();
}

async function runPlayerComparison() {
  const p1Val = document.getElementById("compareP1Input").value.trim();
  const p2Val = document.getElementById("compareP2Input").value.trim();
  const container = document.getElementById("compareResultsContainer");

  if (!p1Val || !p2Val) {
    container.innerHTML = `
      <div class="compare-placeholder-card">
        <div class="placeholder-icon">⚠️</div>
        <div class="placeholder-title">Please enter both players</div>
        <div class="placeholder-desc">Type names for both Player 1 and Player 2 to launch head-to-head comparison.</div>
      </div>
    `;
    return;
  }

  state.compareP1 = p1Val;
  state.compareP2 = p2Val;

  container.innerHTML = `
    <div class="loading-state">
      <div class="spinner"></div>
      <p>Simulating head-to-head statistical breakdown for ${p1Val} vs ${p2Val}...</p>
    </div>
  `;

  try {
    const url = `/api/players/compare?p1=${encodeURIComponent(p1Val)}&p2=${encodeURIComponent(p2Val)}&format=${state.compareFormat}`;
    const res = await apiFetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`HTTP error ${res.status}`);
    const data = await res.json();
    if (!data.success) throw new Error(data.error);

    renderComparisonCard(data);
  } catch (err) {
    container.innerHTML = `
      <div class="compare-placeholder-card">
        <div class="placeholder-icon">❌</div>
        <div class="placeholder-title">Comparison Failed</div>
        <div class="placeholder-desc">${err.message || "Could not find one or both players. Please verify the spellings."}</div>
      </div>
    `;
  }
}

function renderComparisonCard(data) {
  const container = document.getElementById("compareResultsContainer");
  const p1 = data.player1;
  const p2 = data.player2;
  const verdictText = (data.comparison && data.comparison.verdict) || `${p1.name} vs ${p2.name}`;
  const formatLabelText = data.formatLabel || (data.format ? data.format.toUpperCase() : "All Formats");

  // Build stat bar comparison helper
  const renderStatRow = (label, p1Val, p2Val, isHigherBetter = true, suffix = "") => {
    const num1 = typeof p1Val === "number" ? p1Val : parseFloat(p1Val) || 0;
    const num2 = typeof p2Val === "number" ? p2Val : parseFloat(p2Val) || 0;
    const total = num1 + num2 || 1;
    const p1Pct = Math.min(100, Math.max(0, (num1 / total) * 100));
    const p2Pct = Math.min(100, Math.max(0, (num2 / total) * 100));

    let p1Adv = false;
    let p2Adv = false;
    if (num1 !== num2) {
      if (isHigherBetter) {
        p1Adv = num1 > num2;
        p2Adv = num2 > num1;
      } else {
        // Lower is better (e.g. economy)
        p1Adv = num1 < num2 && num1 > 0;
        p2Adv = num2 < num1 && num2 > 0;
      }
    }

    return `
      <div class="stat-comparison-row">
        <div class="stat-val-cell p1 ${p1Adv ? "advantage" : ""}">
          ${p1Adv ? '<span class="advantage-crown">👑</span>' : ""}
          <span>${p1Val}${suffix}</span>
        </div>
        <div class="stat-bar-track">
          <div class="stat-bar-fill p1" style="width: ${p1Pct}%;"></div>
        </div>
        <div class="stat-metric-label">${label}</div>
        <div class="stat-bar-track">
          <div class="stat-bar-fill p2" style="width: ${p2Pct}%;"></div>
        </div>
        <div class="stat-val-cell p2 ${p2Adv ? "advantage" : ""}">
          <span>${p2Val}${suffix}</span>
          ${p2Adv ? '<span class="advantage-crown">👑</span>' : ""}
        </div>
      </div>
    `;
  };

  const p1Initials = p1.name.split(" ").map(w => w[0]).join("").slice(0, 2);
  const p2Initials = p2.name.split(" ").map(w => w[0]).join("").slice(0, 2);

  // Traits arrays
  const p1Traits = Object.entries(p1.traits || {}).filter(([_, v]) => Boolean(v)).map(([k]) => k);
  const p2Traits = Object.entries(p2.traits || {}).filter(([_, v]) => Boolean(v)).map(([k]) => k);

  container.innerHTML = `
    <div class="head-to-head-card">
      <div class="h2h-header-grid">
        <div class="h2h-player-profile">
          <div class="h2h-avatar-shield p1">${p1Initials}</div>
          <div>
            <div class="h2h-player-name" onclick="openPlayerModal(${p1.id})">${p1.name}</div>
            <div class="h2h-player-sub">${p1.nationality} • ${(p1.archetype || "").replace(/_/g, " ").toUpperCase()} • Age ${p1.age}</div>
            <div style="font-size: 12px; color: var(--accent-cyan); margin-top: 2px;">
              ${(p1.battingStyle || "").replace(/_/g, " ")} | ${(p1.bowlingStyle || "").replace(/_/g, " ")}
            </div>
          </div>
        </div>

        <div class="h2h-center-divider">
          <div class="vs-circle" style="width: 40px; height: 40px; font-size: 14px;">VS</div>
          <span class="h2h-format-badge">${formatLabelText}</span>
        </div>

        <div class="h2h-player-profile right-player">
          <div class="h2h-avatar-shield p2">${p2Initials}</div>
          <div>
            <div class="h2h-player-name" onclick="openPlayerModal(${p2.id})">${p2.name}</div>
            <div class="h2h-player-sub">${p2.nationality} • ${(p2.archetype || "").replace(/_/g, " ").toUpperCase()} • Age ${p2.age}</div>
            <div style="font-size: 12px; color: var(--accent-gold); margin-top: 2px;">
              ${(p2.battingStyle || "").replace(/_/g, " ")} | ${(p2.bowlingStyle || "").replace(/_/g, " ")}
            </div>
          </div>
        </div>
      </div>

      <div class="h2h-verdict-banner">
        <span>⚔️ <strong>Verdict:</strong> ${verdictText}</span>
      </div>

      <div class="h2h-stats-section">
        <div class="h2h-section-heading">Core Player Ratings</div>
        ${renderStatRow("Overall Rating", p1.overallRating, p2.overallRating)}
        ${renderStatRow("Batting Rating", p1.battingRating, p2.battingRating)}
        ${renderStatRow("Bowling Rating", p1.bowlingRating, p2.bowlingRating)}
        ${renderStatRow("Fielding Rating", p1.fieldingRating, p2.fieldingRating)}
        ${renderStatRow("Captaincy Rating", p1.captaincyRating, p2.captaincyRating)}

        <div class="h2h-section-heading" style="margin-top: 24px;">Batting Performance (${formatLabelText})</div>
        ${renderStatRow("Matches", p1.stats.matches, p2.stats.matches)}
        ${renderStatRow("Runs", p1.stats.runs, p2.stats.runs)}
        ${renderStatRow("Batting Average", p1.stats.battingAvg, p2.stats.battingAvg)}
        ${renderStatRow("Strike Rate", p1.stats.strikeRate, p2.stats.strikeRate)}
        ${renderStatRow("Centuries (100s)", p1.stats.hundreds, p2.stats.hundreds)}
        ${renderStatRow("Fifties (50s)", p1.stats.fifties, p2.stats.fifties)}
        ${renderStatRow("Highest Score", p1.stats.highestScore, p2.stats.highestScore)}

        <div class="h2h-section-heading" style="margin-top: 24px;">Bowling Performance (${formatLabelText})</div>
        ${renderStatRow("Wickets", p1.stats.wickets, p2.stats.wickets)}
        ${renderStatRow("Economy", p1.stats.economy, p2.stats.economy, false)}
        ${renderStatRow("Overs Bowled", formatCricketOvers(p1.stats.oversBowled), formatCricketOvers(p2.stats.oversBowled))}
        ${renderStatRow("Best Figures", p1.stats.bestBowling, p2.stats.bestBowling)}

        <div class="h2h-section-heading" style="margin-top: 24px;">Player Traits & Abilities</div>
        <div class="traits-comparison-grid">
          <div class="traits-box">
            <div class="traits-box-title">🌟 ${p1.name}'s Traits</div>
            <div class="trait-list-pills">
              ${p1Traits.length > 0 ? p1Traits.map(k => formatTraitChip(k)).join("") : '<span style="color: var(--text-muted); font-size: 13px;">No special traits assigned</span>'}
            </div>
          </div>
          <div class="traits-box">
            <div class="traits-box-title">🌟 ${p2.name}'s Traits</div>
            <div class="trait-list-pills">
              ${p2Traits.length > 0 ? p2Traits.map(k => formatTraitChip(k)).join("") : '<span style="color: var(--text-muted); font-size: 13px;">No special traits assigned</span>'}
            </div>
          </div>
        </div>
      </div>
    </div>
  `;
}

// -----------------------------------------------------------------------------
// TAB 4: Standalone Player vs Opposition Matchups Mode
// -----------------------------------------------------------------------------
function switchH2HMode(mode) {
  const isDuel = mode === "duel";
  const btnDuel = document.getElementById("btnH2HDuel");
  const btnOpp = document.getElementById("btnH2HOppositions");
  const pvpArea = document.getElementById("playerVsPlayerArea");
  const pvtArea = document.getElementById("playerVsTeamArea");

  if (btnDuel) btnDuel.classList.toggle("active", isDuel);
  if (btnOpp) btnOpp.classList.toggle("active", !isDuel);
  if (pvpArea) pvpArea.classList.toggle("hidden", !isDuel);
  if (pvtArea) pvtArea.classList.toggle("hidden", isDuel);

  if (!isDuel) {
    initOppMatchupAutocomplete();
    initOppTeamAutocomplete();
  }
}

function initOppMatchupAutocomplete() {
  const input = document.getElementById("oppPlayerInput");
  const dropdown = document.getElementById("oppPlayerDropdown");
  if (!input || !dropdown || input._initH2H) return;
  input._initH2H = true;

  let debounce;
  input.addEventListener("input", (e) => {
    clearTimeout(debounce);
    const q = e.target.value.trim();
    if (q.length < 2) {
      dropdown.classList.add("hidden");
      dropdown.innerHTML = "";
      return;
    }

    debounce = setTimeout(async () => {
      try {
        const res = await apiFetch(`/api/players?search=${encodeURIComponent(q)}&limit=6`);
        const data = await res.json();
        if (data.success && data.players.length > 0) {
          dropdown.innerHTML = data.players.map(p => `
            <div class="autocomplete-item" onclick="selectOppAutocomplete('${p.name.replace(/'/g, "\\'")}')">
              <span class="item-name">${escapeHtml(p.name)}</span>
              <span class="item-meta">${escapeHtml(p.country)} • ${p.overallRating} OVR</span>
            </div>
          `).join("");
          dropdown.classList.remove("hidden");
        } else {
          dropdown.classList.add("hidden");
        }
      } catch {
        dropdown.classList.add("hidden");
      }
    }, 250);
  });

  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      dropdown.classList.add("hidden");
      loadStandaloneOppMatchup();
    }
  });

  document.addEventListener("click", (e) => {
    if (!input.contains(e.target) && !dropdown.contains(e.target)) {
      dropdown.classList.add("hidden");
    }
  });
}

function initOppTeamAutocomplete() {
  const input = document.getElementById("oppTeamInput");
  const dropdown = document.getElementById("oppTeamDropdown");
  if (!input || !dropdown || input._initOppTeam) return;
  input._initOppTeam = true;

  const showSuggestions = (q = "") => {
    const query = (q || "").trim().toLowerCase();
    const suggestions = [];
    const addedNames = new Set();

    // 1. Teams faced by current player
    if (window._standaloneVsTeams && window._standaloneVsTeams.length > 0) {
      for (const t of window._standaloneVsTeams) {
        if (!query || t.teamName.toLowerCase().includes(query)) {
          suggestions.push({
            name: t.teamName,
            meta: `${t.matches} Mat • ${t.batting.runs} R • ${t.bowling.wickets} W`
          });
          addedNames.add(t.teamName.toLowerCase());
          if (suggestions.length >= 8) break;
        }
      }
    }

    // 2. Tournament teams from state.teamsList
    if (state.teamsList && state.teamsList.length > 0) {
      for (const t of state.teamsList) {
        if (!addedNames.has(t.name.toLowerCase()) && (!query || t.name.toLowerCase().includes(query))) {
          suggestions.push({
            name: t.name,
            meta: "Tournament Team"
          });
          addedNames.add(t.name.toLowerCase());
          if (suggestions.length >= 8) break;
        }
      }
    }

    if (suggestions.length > 0) {
      dropdown.innerHTML = suggestions.map(s => `
        <div class="autocomplete-item" onclick="selectOppTeamAutocomplete('${s.name.replace(/'/g, "\\'")}')">
          <span class="item-name">${escapeHtml(s.name)}</span>
          <span class="item-meta">${escapeHtml(s.meta)}</span>
        </div>
      `).join("");
      dropdown.classList.remove("hidden");
    } else {
      dropdown.classList.add("hidden");
    }
  };

  input.addEventListener("focus", () => {
    showSuggestions(input.value);
  });

  input.addEventListener("input", (e) => {
    const val = e.target.value;
    showSuggestions(val);

    // Dynamic live filtering of table and active matchup card
    if (window._standaloneVsTeams && window._standaloneVsTeams.length > 0) {
      filterOppMatchupTable(val);
      filterStandaloneOppMatchup(val);
    }
  });

  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      dropdown.classList.add("hidden");
      if (window._standaloneVsTeams && window._standaloneVsTeams.length > 0) {
        filterOppMatchupTable(input.value.trim());
        filterStandaloneOppMatchup(input.value.trim());
      } else {
        loadStandaloneOppMatchup();
      }
    }
  });

  document.addEventListener("click", (e) => {
    if (!input.contains(e.target) && !dropdown.contains(e.target)) {
      dropdown.classList.add("hidden");
    }
  });
}

function selectOppAutocomplete(name) {
  const input = document.getElementById("oppPlayerInput");
  if (input) input.value = name;
  const dropdown = document.getElementById("oppPlayerDropdown");
  if (dropdown) dropdown.classList.add("hidden");
  loadStandaloneOppMatchup();
}

function selectOppTeamAutocomplete(name) {
  const input = document.getElementById("oppTeamInput");
  if (input) input.value = name;
  const dropdown = document.getElementById("oppTeamDropdown");
  if (dropdown) dropdown.classList.add("hidden");

  if (window._standaloneVsTeams && window._standaloneVsTeams.length > 0) {
    filterOppMatchupTable(name);
    filterStandaloneOppMatchup(name);
  } else if (document.getElementById("oppPlayerInput")?.value.trim()) {
    loadStandaloneOppMatchup();
  }
}

function quickLoadOppMatchup(name) {
  const input = document.getElementById("oppPlayerInput");
  if (input) input.value = name;
  loadStandaloneOppMatchup();
}

function filterOppMatchupTable(query) {
  const table = document.querySelector("#oppMatchupResultsContainer .card-table tbody");
  if (!table) return;
  const q = (query || "").trim().toLowerCase();
  const rows = table.querySelectorAll("tr");
  let matchCount = 0;
  rows.forEach(row => {
    const teamCell = row.cells[0];
    const teamText = teamCell ? teamCell.textContent.toLowerCase() : "";
    if (!q || teamText.includes(q)) {
      row.style.display = "";
      matchCount++;
    } else {
      row.style.display = "none";
    }
  });
  if (matchCount === 0 && q) {
    // If no row matched substring, keep all visible
    rows.forEach(row => { row.style.display = ""; });
  }
}

function renderTeamOppositionMatchupResults(data) {
  const container = document.getElementById("oppMatchupResultsContainer");
  if (!container || !data) return;

  const teamName = data.teamName || "Selected Team";
  const matchesCount = data.matchesCount || 0;
  const topBatters = data.topBatters || [];
  const topBowlers = data.topBowlers || [];
  const players = data.players || [];

  container.innerHTML = `
    <div class="head-to-head-card">
      <div style="font-size: 15px; font-weight: 700; color: #fff; margin-bottom: 14px; display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--border-subtle); padding-bottom: 10px;">
        <div style="display: flex; align-items: center; gap: 8px;">
          <span style="color: var(--accent-gold); font-size: 20px;">🛡️</span>
          <span>Matchup Records & Top Performers vs <strong style="color: var(--accent-gold);">${escapeHtml(teamName)}</strong></span>
        </div>
        <span style="font-size: 12px; color: var(--accent-cyan); font-weight: 600; font-family: var(--font-mono);">${matchesCount} Matches Contested</span>
      </div>

      <!-- Top Performers Highlights Grid -->
      <div class="vs-matchup-card" style="margin-bottom: 16px;">
        <div class="vs-subcard">
          <div class="vs-subcard-title">
            <span style="color: var(--accent-gold);">🏏 Leading Run Scorers vs ${escapeHtml(teamName)}</span>
          </div>
          <div style="display: flex; flex-direction: column; gap: 8px; margin-top: 8px;">
            ${topBatters.length > 0 ? topBatters.map((b, idx) => `
              <div style="display: flex; justify-content: space-between; align-items: center; padding: 7px 10px; background: rgba(255,255,255,0.03); border-radius: var(--radius-sm); cursor: pointer;" onclick="quickLoadOppMatchup('${escapeHtml(b.name)}')">
                <span style="font-weight: 600; color: #fff;">#${idx + 1} ${escapeHtml(b.name)}</span>
                <span style="font-family: var(--font-mono); font-size: 12px; color: var(--accent-gold); font-weight: 700;">
                  ${b.runs.toLocaleString()} runs <span style="color: var(--text-muted); font-size: 11px;">@ ${b.average} avg (${b.highestScore} HS)</span>
                </span>
              </div>
            `).join("") : '<div style="color: var(--text-muted); font-size: 12px;">No batting records on file against this opposition.</div>'}
          </div>
        </div>

        <div class="vs-subcard">
          <div class="vs-subcard-title">
            <span style="color: var(--accent-crimson);">🎯 Leading Wicket Takers vs ${escapeHtml(teamName)}</span>
          </div>
          <div style="display: flex; flex-direction: column; gap: 8px; margin-top: 8px;">
            ${topBowlers.length > 0 ? topBowlers.map((w, idx) => `
              <div style="display: flex; justify-content: space-between; align-items: center; padding: 7px 10px; background: rgba(255,255,255,0.03); border-radius: var(--radius-sm); cursor: pointer;" onclick="quickLoadOppMatchup('${escapeHtml(w.name)}')">
                <span style="font-weight: 600; color: #fff;">#${idx + 1} ${escapeHtml(w.name)}</span>
                <span style="font-family: var(--font-mono); font-size: 12px; color: var(--accent-crimson); font-weight: 700;">
                  ${w.wickets} wkts <span style="color: var(--text-muted); font-size: 11px;">@ ${w.economy} econ (${w.bestFigures} BBI)</span>
                </span>
              </div>
            `).join("") : '<div style="color: var(--text-muted); font-size: 12px;">No bowling records on file against this opposition.</div>'}
          </div>
        </div>
      </div>

      <div style="margin-top: 14px; margin-bottom: 8px; font-size: 12px; color: var(--text-muted); display: flex; justify-content: space-between; align-items: center;">
        <span>Showing all ${players.length} players who have contested matches against <strong>${escapeHtml(teamName)}</strong>. Click any row to inspect individual player matchup:</span>
      </div>

      <div style="overflow-x: auto; max-height: 380px; overflow-y: auto; border: 1px solid var(--border-subtle); border-radius: var(--radius-sm);">
        <table class="card-table">
          <thead>
            <tr>
              <th>Player</th>
              <th style="text-align: right;">Mat</th>
              <th style="text-align: right;">Inn</th>
              <th style="text-align: right;">Runs</th>
              <th style="text-align: right;">HS</th>
              <th style="text-align: right; color: var(--accent-green);">Bat Avg</th>
              <th style="text-align: right;">SR</th>
              <th style="text-align: right;">100/50</th>
              <th style="text-align: right;">Wkts</th>
              <th style="text-align: right; color: var(--accent-cyan);">Bowl Avg</th>
              <th style="text-align: right;">Econ</th>
              <th style="text-align: right;">BBI</th>
            </tr>
          </thead>
          <tbody>
            ${players.map(p => `
              <tr class="clickable-row" onclick="quickLoadOppMatchup('${escapeHtml(p.name)}')">
                <td style="font-weight: 700; color: #fff;">
                  <span>🏏</span> <span style="cursor: pointer;">${escapeHtml(p.name)}</span>
                </td>
                <td style="text-align: right;">${p.matches}</td>
                <td style="text-align: right;">${p.batting.innings}</td>
                <td style="text-align: right; font-weight: 700; color: var(--accent-gold);">${p.batting.runs.toLocaleString()}</td>
                <td style="text-align: right;">${p.batting.highestScore}</td>
                <td style="text-align: right; font-weight: 600; color: var(--accent-green);">${p.batting.average}</td>
                <td style="text-align: right; font-family: var(--font-mono); font-size: 12px;">${p.batting.strikeRate}</td>
                <td style="text-align: right; color: var(--text-muted);">${p.batting.hundreds}/${p.batting.fifties}</td>
                <td style="text-align: right; font-weight: 700; color: var(--accent-crimson);">${p.bowling.wickets}</td>
                <td style="text-align: right; font-weight: 600; color: var(--accent-cyan);">${p.bowling.average}</td>
                <td style="text-align: right; font-family: var(--font-mono); font-size: 12px;">${p.bowling.economy}</td>
                <td style="text-align: right; font-weight: 600;">${p.bowling.bestFigures}</td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

async function loadStandaloneOppMatchup() {
  const playerInput = document.getElementById("oppPlayerInput");
  const teamInput = document.getElementById("oppTeamInput");
  let playerQuery = playerInput ? playerInput.value.trim() : "";
  const teamQuery = teamInput ? teamInput.value.trim() : "";
  const container = document.getElementById("oppMatchupResultsContainer");

  // If both empty, smartly default to star player Matthew Botha
  if (!playerQuery && !teamQuery) {
    playerQuery = "Matthew Botha";
    if (playerInput) playerInput.value = playerQuery;
  }

  // If only teamQuery is provided, load all player matchups against this team
  if (!playerQuery && teamQuery) {
    if (container) {
      container.innerHTML = `
        <div class="loading-state">
          <div class="spinner"></div>
          <p>Retrieving all opponent records and top performers vs ${escapeHtml(teamQuery)}...</p>
        </div>
      `;
    }

    try {
      const res = await apiFetch(`/api/matchups/team?name=${encodeURIComponent(teamQuery)}`);
      if (!res.ok) throw new Error(`HTTP error ${res.status}`);
      const data = await res.json();
      if (!data.success) throw new Error(data.error || "Failed to load team matchups");

      renderTeamOppositionMatchupResults(data);
    } catch (err) {
      if (container) {
        container.innerHTML = `
          <div class="compare-placeholder-card">
            <div class="placeholder-icon">❌</div>
            <div class="placeholder-title">No Matchups Found for "${escapeHtml(teamQuery)}"</div>
            <div class="placeholder-desc">${escapeHtml(err.message || "Could not retrieve match records against this team.")}</div>
            <div class="compare-quick-picks" style="justify-content: center; margin-top: 16px; flex-wrap: wrap; gap: 8px;">
              <span class="quick-pick-lbl">Or pick a player:</span>
              <button class="quick-pick-btn" onclick="quickLoadOppMatchup('Matthew Botha')">Matthew Botha</button>
              <button class="quick-pick-btn" onclick="quickLoadOppMatchup('Tanay Jain')">Tanay Jain</button>
              <button class="quick-pick-btn" onclick="quickLoadOppMatchup('Dinuka Perera')">Dinuka Perera</button>
            </div>
          </div>
        `;
      }
    }
    return;
  }

  // Player query is present!
  if (container) {
    container.innerHTML = `
      <div class="loading-state">
        <div class="spinner"></div>
        <p>Retrieving opposition matchup records for ${escapeHtml(playerQuery)}...</p>
      </div>
    `;
  }

  try {
    const searchRes = await apiFetch(`/api/players?search=${encodeURIComponent(playerQuery)}&limit=1`);
    if (!searchRes.ok) throw new Error(`HTTP error ${searchRes.status}`);
    const searchData = await searchRes.json();
    if (!searchData.success || !searchData.players || searchData.players.length === 0) {
      throw new Error(`Player "${playerQuery}" not found. Please check spelling.`);
    }

    const playerId = searchData.players[0].id;

    const res = await apiFetch(`/api/players/${playerId}`);
    if (!res.ok) throw new Error(`Server returned HTTP ${res.status}`);
    const data = await res.json();
    if (!data.success) throw new Error(data.error || "Failed to load player data");

    const player = data.player;
    const vsTeams = data.vsTeams || [];
    window._standaloneVsTeams = vsTeams;
    window._standalonePlayer = player;

    if (teamQuery) {
      renderStandaloneMatchupResults(teamQuery);
      filterStandaloneOppMatchup(teamQuery);
      filterOppMatchupTable(teamQuery);
    } else {
      renderStandaloneMatchupResults("ALL");
    }
  } catch (err) {
    if (container) {
      container.innerHTML = `
        <div class="compare-placeholder-card">
          <div class="placeholder-icon">❌</div>
          <div class="placeholder-title">Matchup Search Failed</div>
          <div class="placeholder-desc">${escapeHtml(err.message || "Failed to retrieve player matchup data.")}</div>
        </div>
      `;
    }
  }
}

function renderStandaloneMatchupResults(selectedTeam = "ALL") {
  const container = document.getElementById("oppMatchupResultsContainer");
  const vsTeams = window._standaloneVsTeams || [];
  const player = window._standalonePlayer;
  if (!container || !player) return;

  if (vsTeams.length === 0) {
    container.innerHTML = `
      <div class="compare-placeholder-card">
        <div class="placeholder-icon">🛡️</div>
        <div class="placeholder-title">${escapeHtml(player.name)} — No Matchup Records</div>
        <div class="placeholder-desc">No match innings records found for ${escapeHtml(player.name)} against registered teams yet.</div>
      </div>
    `;
    return;
  }

  container.innerHTML = `
    <div class="head-to-head-card">
      <div class="h2h-header-grid" style="grid-template-columns: 1fr; margin-bottom: 14px;">
        <div class="h2h-player-profile">
          <div class="h2h-avatar-shield p1" style="width: 56px; height: 56px; font-size: 20px;">
            ${escapeHtml(player.name.split(" ").map(w => w[0]).join("").slice(0, 2))}
          </div>
          <div>
            <div class="h2h-player-name" style="cursor: pointer;" onclick="openPlayerModal(${player.id})">
              ${escapeHtml(player.name)} <span style="font-size: 14px; color: var(--accent-gold); font-weight: 600;">(${player.overallRating} OVR)</span>
            </div>
            <div class="h2h-player-sub">${escapeHtml(player.nationality || player.country)} • ${(player.archetype || "").replace(/_/g, " ").toUpperCase()} • Age ${player.age}</div>
            <div style="font-size: 12px; color: var(--accent-cyan); margin-top: 2px;">
              Batting: ${(player.battingStyle || "").replace(/_/g, " ")} | Bowling: ${(player.bowlingStyle || "").replace(/_/g, " ")}
            </div>
          </div>
        </div>
      </div>

      <div id="standaloneVsCardContainer">
        ${renderVsTeamMatchupCardHtml(vsTeams, selectedTeam)}
      </div>

      <div style="margin-top: 14px; margin-bottom: 8px; font-size: 12px; color: var(--text-muted); display: flex; justify-content: space-between; align-items: center;">
        <span>Showing detailed career breakdown against all ${vsTeams.length} opposition teams. Type in the Opposition Team box or click any row to filter:</span>
      </div>

      <div style="overflow-x: auto; max-height: 340px; overflow-y: auto; border: 1px solid var(--border-subtle); border-radius: var(--radius-sm);">
        <table class="card-table">
          <thead>
            <tr>
              <th>Opposition Team</th>
              <th style="text-align: right;">Mat</th>
              <th style="text-align: right;">Inn</th>
              <th style="text-align: right;">Runs</th>
              <th style="text-align: right;">HS</th>
              <th style="text-align: right; color: var(--accent-green);">Bat Avg</th>
              <th style="text-align: right;">SR</th>
              <th style="text-align: right;">100/50</th>
              <th style="text-align: right;">Wkts</th>
              <th style="text-align: right; color: var(--accent-cyan);">Bowl Avg</th>
              <th style="text-align: right;">Econ</th>
              <th style="text-align: right;">BBI</th>
            </tr>
          </thead>
          <tbody>
            ${vsTeams.map(vt => `
              <tr class="clickable-row ${selectedTeam === vt.teamName ? 'active-opp' : ''}" onclick="selectStandaloneVsTeamRow('${escapeHtml(vt.teamName)}')" id="standalone-row-${escapeHtml(vt.teamName).replace(/[^a-zA-Z0-9]/g, '_')}">
                <td style="font-weight: 700; color: #fff;">${escapeHtml(vt.teamName)}</td>
                <td style="text-align: right;">${vt.matches}</td>
                <td style="text-align: right;">${vt.batting.innings}</td>
                <td style="text-align: right; font-weight: 700; color: var(--accent-gold);">${vt.batting.runs.toLocaleString()}</td>
                <td style="text-align: right;">${vt.batting.highestScore}</td>
                <td style="text-align: right; font-weight: 600; color: var(--accent-green);">${vt.batting.average}</td>
                <td style="text-align: right; font-family: var(--font-mono); font-size: 12px;">${vt.batting.strikeRate}</td>
                <td style="text-align: right; color: var(--text-muted);">${vt.batting.hundreds}/${vt.batting.fifties}</td>
                <td style="text-align: right; font-weight: 700; color: var(--accent-crimson);">${vt.bowling.wickets}</td>
                <td style="text-align: right; font-weight: 600; color: var(--accent-cyan);">${vt.bowling.average}</td>
                <td style="text-align: right; font-family: var(--font-mono); font-size: 12px;">${vt.bowling.economy}</td>
                <td style="text-align: right; font-weight: 600;">${vt.bowling.bestFigures}</td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function filterStandaloneOppMatchup(teamName) {
  const cardContainer = document.getElementById("standaloneVsCardContainer");
  const vsTeams = window._standaloneVsTeams || [];
  if (cardContainer && vsTeams.length > 0) {
    if (!teamName || teamName.trim() === "" || teamName.toUpperCase() === "ALL") {
      cardContainer.innerHTML = renderVsTeamMatchupCardHtml(vsTeams, "ALL");
    } else {
      const q = teamName.trim().toLowerCase();
      const matched = vsTeams.find(t => t.teamName.toLowerCase() === q)
                   || vsTeams.find(t => t.teamName.toLowerCase().includes(q));
      if (matched) {
        cardContainer.innerHTML = renderVsTeamMatchupCardHtml(vsTeams, matched.teamName);
      } else {
        cardContainer.innerHTML = renderVsTeamMatchupCardHtml(vsTeams, teamName);
      }
    }
  }

  document.querySelectorAll("#oppMatchupResultsContainer .clickable-row").forEach(tr => tr.classList.remove("active-opp"));
  if (teamName && teamName.toUpperCase() !== "ALL") {
    const q = teamName.trim().toLowerCase();
    const matched = vsTeams.find(t => t.teamName.toLowerCase() === q)
                 || vsTeams.find(t => t.teamName.toLowerCase().includes(q));
    const targetName = matched ? matched.teamName : teamName;
    const slug = targetName.replace(/[^a-zA-Z0-9]/g, "_");
    const row = document.getElementById(`standalone-row-${slug}`);
    if (row) {
      row.classList.add("active-opp");
      row.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }
}

function selectStandaloneVsTeamRow(teamName) {
  const input = document.getElementById("oppTeamInput");
  if (input) input.value = teamName;
  filterOppMatchupTable(teamName);
  filterStandaloneOppMatchup(teamName);
}

// -----------------------------------------------------------------------------
// TAB 5: Rankings & Leaderboards (International / Domestic / Overall)
// -----------------------------------------------------------------------------
function renderFormatPills(scope = state.rankingsScope) {
  const pillsContainer = document.getElementById("rankingsFormatPills");
  if (!pillsContainer) return;
  const teamsSubtab = document.getElementById("teamsRankingSubtab");

  if (scope === "international") {
    if (teamsSubtab) teamsSubtab.style.display = "inline-flex";
    if (!["odi", "t20", "test"].includes(state.rankingsFormat)) {
      state.rankingsFormat = "odi";
    }
    pillsContainer.innerHTML = `
      <span class="format-filter-lbl">Format:</span>
      <button class="format-pill-btn ${state.rankingsFormat === 'odi' ? 'active' : ''}" onclick="setRankingsFormat('odi')">ODI (50-Over)</button>
      <button class="format-pill-btn ${state.rankingsFormat === 't20' ? 'active' : ''}" onclick="setRankingsFormat('t20')">T20 International</button>
      <button class="format-pill-btn ${state.rankingsFormat === 'test' ? 'active' : ''}" onclick="setRankingsFormat('test')">Test Championship</button>
    `;
  } else if (scope === "domestic") {
    if (teamsSubtab) teamsSubtab.style.display = "none";
    if (state.activeRankingCategory === "teams") state.activeRankingCategory = "batting";
    if (!["t20", "list_a", "first_class"].includes(state.rankingsFormat)) {
      state.rankingsFormat = "t20";
    }
    pillsContainer.innerHTML = `
      <span class="format-filter-lbl">Format:</span>
      <button class="format-pill-btn ${state.rankingsFormat === 't20' ? 'active' : ''}" onclick="setRankingsFormat('t20')">⚡ T20 Leagues</button>
      <button class="format-pill-btn ${state.rankingsFormat === 'list_a' ? 'active' : ''}" onclick="setRankingsFormat('list_a')">🏏 List-A</button>
      <button class="format-pill-btn ${state.rankingsFormat === 'first_class' ? 'active' : ''}" onclick="setRankingsFormat('first_class')">🏛️ First-Class</button>
    `;
  } else {
    // Overall
    if (teamsSubtab) teamsSubtab.style.display = "none";
    if (state.activeRankingCategory === "teams") state.activeRankingCategory = "batting";
    state.rankingsFormat = "all";
    pillsContainer.innerHTML = `
      <span class="format-filter-lbl">Format:</span>
      <button class="format-pill-btn active" style="cursor: default;">🌐 All Formats Combined</button>
    `;
  }
}

function setRankingsScope(scope) {
  state.rankingsScope = scope;
  document.querySelectorAll(".scope-tab-btn").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.scope === scope);
  });

  if (scope === "international") {
    state.rankingsFormat = "odi";
  } else if (scope === "domestic") {
    state.rankingsFormat = "t20";
  } else {
    state.rankingsFormat = "all";
  }

  renderFormatPills(scope);
  loadRankings();
}

function setRankingsFormat(fmt) {
  state.rankingsFormat = fmt;
  renderFormatPills(state.rankingsScope);
  loadRankings();
}

async function loadRankings() {
  renderFormatPills(state.rankingsScope);
  const tbody = document.getElementById("rankingsTableBody");
  tbody.innerHTML = `<tr><td colspan="10" class="loading-cell"><div class="spinner" style="margin: 12px auto;"></div>Fetching rankings snapshot & leaderboards...</td></tr>`;

  try {
    let url = `/api/rankings?scope=${state.rankingsScope}&format=${state.rankingsFormat}`;
    const res = await apiFetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`HTTP error ${res.status}`);
    const data = await res.json();
    if (!data.success) throw new Error(data.error);

    state.rankingsData = data;

    // Render Caps if available
    renderCaps(data.leaderboards || {});

    // Render current active category or leaderboard
    renderCurrentRankingsOrLeaderboard();
  } catch (err) {
    console.error("Error loading rankings:", err);
    tbody.innerHTML = `<tr><td colspan="10" style="text-align: center; padding: 24px; color: var(--accent-crimson);">Failed to load rankings: ${err.message}</td></tr>`;
  }
}

function renderCaps(leaderboards) {
  const orange = document.getElementById("orangeCapList");
  const purple = document.getElementById("purpleCapList");
  const orangeSub = document.getElementById("orangeCapSubtitle");
  const purpleSub = document.getElementById("purpleCapSubtitle");

  const fmtLabel = state.rankingsScope === "overall" ? "Universe" : `${state.rankingsScope.toUpperCase()} ${state.rankingsFormat.toUpperCase()}`;
  if (orangeSub) orangeSub.textContent = `Leading Run Scorers (${fmtLabel})`;
  if (purpleSub) purpleSub.textContent = `Leading Wicket Takers (${fmtLabel})`;

  if (leaderboards && leaderboards.orangeCap && leaderboards.orangeCap.length > 0) {
    orange.innerHTML = leaderboards.orangeCap.map((c, idx) => {
      let medal = idx === 0 ? "🥇" : idx === 1 ? "🥈" : idx === 2 ? "🥉" : `#${idx + 1}`;
      return `
        <div class="cap-leader-row" onclick="openPlayerModal(${c.id})" style="cursor: pointer;" title="Click to view player profile">
          <span class="cap-rank-num">${medal}</span>
          <span class="cap-player-name">${c.name}</span>
          <span class="cap-player-team">${c.country}</span>
          <span class="cap-score-stat">
            ${c.runs.toLocaleString()} Runs
            <span class="cap-extra">(${c.hundreds}x100, ${c.fifties}x50, Avg: ${c.battingAvg || '-'})</span>
          </span>
        </div>
      `;
    }).join("");
  } else {
    orange.innerHTML = `<div style="padding: 12px; color: var(--text-muted); font-size: 13px;">Leading run records updated with each tournament match.</div>`;
  }

  if (leaderboards && leaderboards.purpleCap && leaderboards.purpleCap.length > 0) {
    purple.innerHTML = leaderboards.purpleCap.map((c, idx) => {
      let medal = idx === 0 ? "🥇" : idx === 1 ? "🥈" : idx === 2 ? "🥉" : `#${idx + 1}`;
      return `
        <div class="cap-leader-row" onclick="openPlayerModal(${c.id})" style="cursor: pointer;" title="Click to view player profile">
          <span class="cap-rank-num">${medal}</span>
          <span class="cap-player-name">${c.name}</span>
          <span class="cap-player-team">${c.country}</span>
          <span class="cap-score-stat">
            ${c.wickets} Wickets
            <span class="cap-extra">(Econ: ${c.economy || '-'}, Avg: ${c.bowlingAvg || '-'})</span>
          </span>
        </div>
      `;
    }).join("");
  } else {
    purple.innerHTML = `<div style="padding: 12px; color: var(--text-muted); font-size: 13px;">Leading wicket records updated with each tournament match.</div>`;
  }
}

function setRankingsMode(mode) {
  state.rankingsMode = mode;
  const btnR = document.getElementById("modeBtnRankings");
  const btnLb = document.getElementById("modeBtnLeaderboards");
  if (btnR) btnR.classList.toggle("active", mode === "rankings");
  if (btnLb) btnLb.classList.toggle("active", mode === "leaderboards");

  const rSubtabs = document.getElementById("rankingsSubtabsBar");
  const lbSubtabs = document.getElementById("leaderboardSubtabsBar");
  if (rSubtabs) {
    if (mode === "rankings") rSubtabs.classList.remove("hidden");
    else rSubtabs.classList.add("hidden");
  }
  if (lbSubtabs) {
    if (mode === "leaderboards") lbSubtabs.classList.remove("hidden");
    else lbSubtabs.classList.add("hidden");
  }

  if (mode === "rankings") {
    document.querySelectorAll("#rankingsSubtabsBar .subtab-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.cat === state.activeRankingCategory);
    });
  } else {
    document.querySelectorAll("#leaderboardSubtabsBar .subtab-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.lbcat === state.activeLeaderboardCategory);
    });
  }

  renderCurrentRankingsOrLeaderboard();
}

function switchRankingCategory(category) {
  state.rankingsMode = "rankings";
  state.activeRankingCategory = category;

  const btnR = document.getElementById("modeBtnRankings");
  const btnLb = document.getElementById("modeBtnLeaderboards");
  if (btnR) btnR.classList.add("active");
  if (btnLb) btnLb.classList.remove("active");

  const rSubtabs = document.getElementById("rankingsSubtabsBar");
  const lbSubtabs = document.getElementById("leaderboardSubtabsBar");
  if (rSubtabs) rSubtabs.classList.remove("hidden");
  if (lbSubtabs) lbSubtabs.classList.add("hidden");

  document.querySelectorAll("#rankingsSubtabsBar .subtab-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.cat === category);
  });
  renderCurrentRankingsOrLeaderboard();
}

function switchLeaderboardCategory(cat) {
  state.rankingsMode = "leaderboards";
  state.activeLeaderboardCategory = cat;

  const btnR = document.getElementById("modeBtnRankings");
  const btnLb = document.getElementById("modeBtnLeaderboards");
  if (btnR) btnR.classList.remove("active");
  if (btnLb) btnLb.classList.add("active");

  const rSubtabs = document.getElementById("rankingsSubtabsBar");
  const lbSubtabs = document.getElementById("leaderboardSubtabsBar");
  if (rSubtabs) rSubtabs.classList.add("hidden");
  if (lbSubtabs) lbSubtabs.classList.remove("hidden");

  document.querySelectorAll("#leaderboardSubtabsBar .subtab-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.lbcat === cat);
  });
  renderCurrentRankingsOrLeaderboard();
}

function renderCurrentRankingsOrLeaderboard() {
  if (!state.rankingsData) return;
  if (state.rankingsMode === "leaderboards") {
    renderLeaderboardTable(state.rankingsData.leaderboards || {});
  } else {
    renderRankingTable(state.rankingsData.rankings ? (state.rankingsData.rankings[state.activeRankingCategory] || []) : []);
  }
}

function renderRankingTable(items) {
  const thead = document.getElementById("rankingsTableHead");
  const tbody = document.getElementById("rankingsTableBody");

  if (thead) {
    thead.innerHTML = `
      <tr>
        <th style="width: 70px;">Rank</th>
        <th>Player / Team</th>
        <th>Nation / Affiliation</th>
        <th style="text-align: right;">Rating Points</th>
        <th style="text-align: right;">Key Statistics</th>
      </tr>
    `;
  }

  if (!items || items.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" style="text-align: center; padding: 32px; color: var(--text-muted);">No snapshot records in this category for the selected scope.</td></tr>`;
    return;
  }

  tbody.innerHTML = items.map((r) => {
    let rankBadgeClass = "rank-badge-cell";
    let medal = "";
    if (r.rank === 1) { rankBadgeClass += " gold"; medal = "🥇 "; }
    else if (r.rank === 2) { rankBadgeClass += " silver"; medal = "🥈 "; }
    else if (r.rank === 3) { rankBadgeClass += " bronze"; medal = "🥉 "; }

    const isClickable = r.id && !isNaN(Number(r.id));
    const nameHtml = isClickable
      ? `<td class="rank-entity-name" onclick="openPlayerModal(${r.id})" style="cursor: pointer; color: var(--accent-gold); font-weight: 600;">${r.name}</td>`
      : `<td class="rank-entity-name">${r.name}</td>`;

    return `
      <tr>
        <td class="${rankBadgeClass}">${medal}#${r.rank}</td>
        ${nameHtml}
        <td style="color: var(--text-muted);">${r.team || "-"}</td>
        <td class="rank-rating-cell">${r.rating}</td>
        <td class="rank-stat-cell">${r.stat || "-"}</td>
      </tr>
    `;
  }).join("");
}

function renderLeaderboardTable(leaderboards) {
  const thead = document.getElementById("rankingsTableHead");
  const tbody = document.getElementById("rankingsTableBody");
  const cat = state.activeLeaderboardCategory || "mostRuns";

  if (cat === "mostRuns") {
    if (thead) {
      thead.innerHTML = `
        <tr>
          <th style="width: 70px;">Rank</th>
          <th>Batter</th>
          <th>Nation</th>
          <th style="text-align: right; color: var(--accent-gold);">Rating</th>
          <th style="text-align: right;">Mat / Inn</th>
          <th style="text-align: right; color: #ff9100;">Total Runs</th>
          <th style="text-align: right;">HS</th>
          <th style="text-align: right;">Average</th>
          <th style="text-align: right;">Strike Rate</th>
          <th style="text-align: right;">100s / 50s</th>
        </tr>
      `;
    }
    const rows = leaderboards.mostRuns || [];
    if (rows.length === 0) {
      tbody.innerHTML = `<tr><td colspan="10" style="text-align: center; padding: 32px; color: var(--text-muted);">No run leader records found.</td></tr>`;
      return;
    }
    tbody.innerHTML = rows.map((r) => {
      let medal = r.rank === 1 ? "🥇 " : r.rank === 2 ? "🥈 " : r.rank === 3 ? "🥉 " : "";
      return `
        <tr>
          <td class="rank-badge-cell ${r.rank <= 3 ? 'gold' : ''}">${medal}#${r.rank}</td>
          <td class="rank-entity-name" onclick="openPlayerModal(${r.id})" style="cursor: pointer; color: var(--accent-gold);">${r.name}</td>
          <td style="color: var(--text-muted);">${r.country || "-"}</td>
          <td style="text-align: right; font-weight: 700; color: var(--accent-gold); font-family: var(--font-heading);">${r.rating || "-"}</td>
          <td style="text-align: right;">${r.matches} / ${r.innings}</td>
          <td style="text-align: right; font-weight: 700; color: #ff9100; font-family: var(--font-heading); font-size: 15px;">${r.runs.toLocaleString()}</td>
          <td style="text-align: right;">${r.highestScore}</td>
          <td style="text-align: right; color: var(--accent-green); font-weight: 600;">${r.battingAvg}</td>
          <td style="text-align: right;">${r.strikeRate}</td>
          <td style="text-align: right;">${r.hundreds} / ${r.fifties}</td>
        </tr>
      `;
    }).join("");
  } else if (cat === "mostWickets") {
    if (thead) {
      thead.innerHTML = `
        <tr>
          <th style="width: 70px;">Rank</th>
          <th>Bowler</th>
          <th>Nation</th>
          <th style="text-align: right; color: #c084fc;">Rating</th>
          <th style="text-align: right;">Matches</th>
          <th style="text-align: right; color: #c084fc;">Wickets</th>
          <th style="text-align: right;">Overs</th>
          <th style="text-align: right;">Runs Conceded</th>
          <th style="text-align: right;">Economy</th>
          <th style="text-align: right;">Bowling Avg</th>
          <th style="text-align: right;">Best Bowling</th>
        </tr>
      `;
    }
    const rows = leaderboards.mostWickets || [];
    if (rows.length === 0) {
      tbody.innerHTML = `<tr><td colspan="11" style="text-align: center; padding: 32px; color: var(--text-muted);">No wicket leader records found.</td></tr>`;
      return;
    }
    tbody.innerHTML = rows.map((r) => {
      let medal = r.rank === 1 ? "🥇 " : r.rank === 2 ? "🥈 " : r.rank === 3 ? "🥉 " : "";
      return `
        <tr>
          <td class="rank-badge-cell ${r.rank <= 3 ? 'gold' : ''}">${medal}#${r.rank}</td>
          <td class="rank-entity-name" onclick="openPlayerModal(${r.id})" style="cursor: pointer; color: var(--accent-purple);">${r.name}</td>
          <td style="color: var(--text-muted);">${r.country || "-"}</td>
          <td style="text-align: right; font-weight: 700; color: #c084fc; font-family: var(--font-heading);">${r.rating || "-"}</td>
          <td style="text-align: right;">${r.matches}</td>
          <td style="text-align: right; font-weight: 700; color: #c084fc; font-family: var(--font-heading); font-size: 15px;">${r.wickets}</td>
          <td style="text-align: right;">${r.overs}</td>
          <td style="text-align: right;">${r.runsConceded}</td>
          <td style="text-align: right; color: var(--accent-green); font-weight: 600;">${r.economy}</td>
          <td style="text-align: right;">${r.bowlingAvg}</td>
          <td style="text-align: right; font-weight: 600;">${r.bestBowling || "-"}</td>
        </tr>
      `;
    }).join("");
  } else if (cat === "highestScores") {
    if (thead) {
      thead.innerHTML = `
        <tr>
          <th style="width: 70px;">Rank</th>
          <th>Batter</th>
          <th>Nation</th>
          <th style="text-align: right; color: var(--accent-gold);">Rating</th>
          <th style="text-align: right; color: var(--accent-gold);">Highest Score</th>
          <th style="text-align: right;">Career Runs</th>
          <th style="text-align: right;">Centuries / Fifties</th>
          <th style="text-align: right;">Matches</th>
        </tr>
      `;
    }
    const rows = leaderboards.highestScores || [];
    if (rows.length === 0) {
      tbody.innerHTML = `<tr><td colspan="8" style="text-align: center; padding: 32px; color: var(--text-muted);">No records found.</td></tr>`;
      return;
    }
    tbody.innerHTML = rows.map((r) => {
      let medal = r.rank === 1 ? "🥇 " : r.rank === 2 ? "🥈 " : r.rank === 3 ? "🥉 " : "";
      return `
        <tr>
          <td class="rank-badge-cell ${r.rank <= 3 ? 'gold' : ''}">${medal}#${r.rank}</td>
          <td class="rank-entity-name" onclick="openPlayerModal(${r.id})" style="cursor: pointer; color: var(--accent-gold);">${r.name}</td>
          <td style="color: var(--text-muted);">${r.country || "-"}</td>
          <td style="text-align: right; font-weight: 700; color: var(--accent-gold); font-family: var(--font-heading);">${r.rating || "-"}</td>
          <td style="text-align: right; font-weight: 700; color: #ff9100; font-family: var(--font-heading); font-size: 16px;">${r.score}</td>
          <td style="text-align: right;">${r.runs.toLocaleString()}</td>
          <td style="text-align: right;">${r.hundreds}x100, ${r.fifties}x50</td>
          <td style="text-align: right;">${r.matches}</td>
        </tr>
      `;
    }).join("");
  } else if (cat === "bestBowling") {
    if (thead) {
      thead.innerHTML = `
        <tr>
          <th style="width: 70px;">Rank</th>
          <th>Bowler</th>
          <th>Nation</th>
          <th style="text-align: right; color: var(--accent-purple);">Rating</th>
          <th style="text-align: right; color: var(--accent-purple);">Best Bowling Figures</th>
          <th style="text-align: right;">Career Wickets</th>
          <th style="text-align: right;">Matches</th>
        </tr>
      `;
    }
    const rows = leaderboards.bestBowling || [];
    if (rows.length === 0) {
      tbody.innerHTML = `<tr><td colspan="7" style="text-align: center; padding: 32px; color: var(--text-muted);">No records found.</td></tr>`;
      return;
    }
    tbody.innerHTML = rows.map((r) => {
      let medal = r.rank === 1 ? "🥇 " : r.rank === 2 ? "🥈 " : r.rank === 3 ? "🥉 " : "";
      return `
        <tr>
          <td class="rank-badge-cell ${r.rank <= 3 ? 'gold' : ''}">${medal}#${r.rank}</td>
          <td class="rank-entity-name" onclick="openPlayerModal(${r.id})" style="cursor: pointer; color: var(--accent-purple);">${r.name}</td>
          <td style="color: var(--text-muted);">${r.country || "-"}</td>
          <td style="text-align: right; font-weight: 700; color: #c084fc; font-family: var(--font-heading);">${r.rating || "-"}</td>
          <td style="text-align: right; font-weight: 700; color: #c084fc; font-family: var(--font-heading); font-size: 16px;">${r.bestBowling}</td>
          <td style="text-align: right;">${r.wickets}</td>
          <td style="text-align: right;">${r.matches}</td>
        </tr>
      `;
    }).join("");
  }
}

// -----------------------------------------------------------------------------
// TAB 6: Tournaments & Standings Hub
// -----------------------------------------------------------------------------
async function loadTournaments() {
  const selectBox = document.getElementById("tournamentSelectBox");
  try {
    const res = await apiFetch("/api/tournaments");
    const data = await res.json();
    if (!data.success) throw new Error(data.error);

    state.tournamentsList = data.tournaments || [];
    renderTournamentDropdownOptions();

    // Default select first tournament if none active
    if (!state.activeTournamentId && state.tournamentsList.length > 0) {
      state.activeTournamentId = state.tournamentsList[0].id;
    }

    if (state.activeTournamentId) {
      if (selectBox) selectBox.value = state.activeTournamentId;
      const found = state.tournamentsList.find(t => t.id === state.activeTournamentId);
      const searchInput = document.getElementById("tournamentSearchInput");
      if (searchInput && found) {
        searchInput.value = found.name;
      }
      loadTournamentDetails(state.activeTournamentId);
    }
  } catch (err) {
    console.error("Error loading tournaments:", err);
    document.getElementById("tourneySubViewContainer").innerHTML = `
      <div class="loading-state"><p>Failed to load tournaments: ${err.message}</p></div>
    `;
  }
}

function filterTournamentList(cat) {
  state.tournamentsFilterCat = cat;
  document.querySelectorAll(".cat-pill").forEach(btn => {
    btn.classList.toggle("active", btn.getAttribute("onclick")?.includes(`'${cat}'`));
  });
  renderTournamentDropdownOptions();

  // If active tournament is not in filtered list, select first available
  const selectBox = document.getElementById("tournamentSelectBox");
  if (selectBox && selectBox.options.length > 0 && selectBox.options[0].value) {
    const isStillPresent = state.tournamentsList.some(t => t.id === state.activeTournamentId && (cat === "all" || t.category === cat));
    if (!isStillPresent) {
      state.activeTournamentId = selectBox.options[0].value;
      selectBox.value = state.activeTournamentId;
      const found = state.tournamentsList.find(t => t.id === state.activeTournamentId);
      const searchInput = document.getElementById("tournamentSearchInput");
      if (searchInput && found) searchInput.value = found.name;
      loadTournamentDetails(state.activeTournamentId);
    }
  }
}

function renderTournamentDropdownOptions() {
  const selectBox = document.getElementById("tournamentSelectBox");
  if (!selectBox) return;

  const filtered = state.tournamentsFilterCat === "all"
    ? state.tournamentsList
    : state.tournamentsList.filter(t => t.category === state.tournamentsFilterCat);

  if (filtered.length === 0) {
    selectBox.innerHTML = `<option value="">No tournaments in this category</option>`;
    return;
  }

  selectBox.innerHTML = filtered.map(t => `
    <option value="${t.id}" ${t.id === state.activeTournamentId ? "selected" : ""}>
      ${t.name} (${t.id}) • Season ${t.season || 1} [${t.matchesCount} matches]
    </option>
  `).join("");
}

function onTournamentSelectChange() {
  const selectBox = document.getElementById("tournamentSelectBox");
  if (!selectBox) return;
  const tourneyId = selectBox.value;
  if (tourneyId) {
    selectTournament(tourneyId);
  }
}

function onTournamentSearchInput(query) {
  const dropdown = document.getElementById("tournamentSearchDropdown");
  const q = String(query || "").trim().toLowerCase();

  if (!dropdown) return;

  let matches = state.tournamentsList;
  if (state.tournamentsFilterCat !== "all") {
    matches = matches.filter(t => t.category === state.tournamentsFilterCat);
  }

  if (q) {
    matches = matches.filter(t =>
      (t.name && t.name.toLowerCase().includes(q)) ||
      (t.id && t.id.toLowerCase().includes(q)) ||
      (t.category && t.category.toLowerCase().includes(q))
    );
  }

  if (matches.length === 0) {
    dropdown.innerHTML = `<div style="padding: 12px 14px; color: var(--text-muted); font-size: 12px; text-align: center;">No tournaments found matching "${escapeHtml(q)}"</div>`;
    dropdown.classList.remove("hidden");
    return;
  }

  dropdown.innerHTML = matches.slice(0, 15).map(t => `
    <div class="tourney-search-item ${t.id === state.activeTournamentId ? 'active' : ''}" onclick="selectTournament('${t.id}')">
      <div class="tourney-search-item-info">
        <span class="tourney-search-item-title">${t.name}</span>
        <span class="tourney-search-item-sub">${(t.category || "").replace(/_/g, " ").toUpperCase()} • Season ${t.season || 1} • ${t.matchesCount || 0} Matches</span>
      </div>
      <span class="tourney-search-item-badge">${t.id}</span>
    </div>
  `).join("");
  dropdown.classList.remove("hidden");
}

function onTournamentSearchFocus() {
  const input = document.getElementById("tournamentSearchInput");
  onTournamentSearchInput(input ? input.value : "");
}

function selectTournament(tourneyId) {
  const dropdown = document.getElementById("tournamentSearchDropdown");
  if (dropdown) dropdown.classList.add("hidden");

  state.activeTournamentId = tourneyId;
  const selectBox = document.getElementById("tournamentSelectBox");
  if (selectBox) selectBox.value = tourneyId;

  const found = state.tournamentsList.find(t => t.id === tourneyId);
  const input = document.getElementById("tournamentSearchInput");
  if (input && found) {
    input.value = found.name;
  }

  loadTournamentDetails(tourneyId);
}

// Global click-outside listener to hide tournament search dropdown
document.addEventListener("click", (e) => {
  const searchWrap = document.querySelector(".tourney-search-wrap");
  const dropdown = document.getElementById("tournamentSearchDropdown");
  if (dropdown && searchWrap && !searchWrap.contains(e.target)) {
    dropdown.classList.add("hidden");
  }
});

async function loadTournamentDetails(tourneyId) {
  const container = document.getElementById("tourneySubViewContainer");
  const metaBadge = document.getElementById("selectedTournamentMeta");

  container.innerHTML = `
    <div class="loading-state">
      <div class="spinner"></div>
      <p>Loading tournament standings, statistics, and squads...</p>
    </div>
  `;

  try {
    const res = await apiFetch(`/api/tournaments/${tourneyId}`);
    const data = await res.json();
    if (!data.success) throw new Error(data.error);

    state.activeTournamentData = data;
    metaBadge.textContent = `${(data.tournament.type || "cricket").toUpperCase()} • ${data.matchesCount || 0} MATCHES PLAYED`;

    const found = state.tournamentsList.find(t => t.id === tourneyId);
    const searchInput = document.getElementById("tournamentSearchInput");
    if (searchInput && found && searchInput.value !== found.name) {
      searchInput.value = found.name;
    }

    // Smart default for active stage: if super stage exists and has played matches, default to stage2, else stage1
    if (data.hasSuperStage) {
      const hasSuperMatches = Array.isArray(data.superStageRows) && data.superStageRows.some(r => r.played > 0);
      state.tourneyActiveStage = hasSuperMatches ? "stage2" : "stage1";
    } else {
      state.tourneyActiveStage = "stage1";
    }

    renderTourneySubView();
  } catch (err) {
    container.innerHTML = `
      <div class="loading-state"><p>Failed to load tournament details: ${err.message}</p></div>
    `;
  }
}

function switchTourneyView(view) {
  state.activeTourneySubView = view;
  document.querySelectorAll(".tourney-subnav-btn").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.view === view);
  });
  renderTourneySubView();
}

function setTourneyStage(stage) {
  state.tourneyActiveStage = stage;
  renderTourneySubView();
}

function setTourneyGroup(group) {
  state.tourneyActiveGroup = group;
  renderTourneySubView();
}

function renderStandingsTable(rows, title = "", qualifyCount = 4) {
  if (!rows || rows.length === 0) {
    return `<div style="text-align: center; padding: 24px; color: var(--text-muted);">No standings data available.</div>`;
  }

  const tourneyData = state.activeTournamentData || {};
  const tMeta = tourneyData.tournament || {};
  const isWtcTourney = Boolean(
    tourneyData.isWtc ||
    String(tMeta.id || "").toUpperCase() === "WTC" ||
    /world test championship/i.test(String(tMeta.name || ""))
  );
  const isTestTourney = Boolean(
    isWtcTourney ||
    tourneyData.isTestTourney ||
    tourneyData.isTest ||
    tMeta.type === "test_match"
  );
  const effectiveQualify = isWtcTourney ? (tourneyData.qualifyCount || 2) : qualifyCount;

  return `
    ${title ? `
      <div style="font-family: var(--font-heading); font-size: 15px; font-weight: 700; color: var(--accent-gold); margin: 14px 0 8px 0; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 6px;">
        <span>${title}</span>
        <span style="font-size: 11px; color: var(--text-muted); font-weight: normal;">${isWtcTourney ? `ICC WTC Rules: W=12 • T=6 • D/NR=4 • L=0 • Ranked by PCT% • Top ${effectiveQualify} qualify for Final` : `Top ${effectiveQualify} qualify for next round`}</span>
      </div>
    ` : ""}
    <div style="overflow-x: auto; -webkit-overflow-scrolling: touch; margin-bottom: 20px; border-radius: var(--radius-md); border: 1px solid var(--border-subtle);">
      <table class="standings-table" style="min-width: 620px; width: 100%;">
        <thead>
          <tr>
            <th style="width: 50px;">Pos</th>
            <th>Team</th>
            <th style="text-align: center;">P</th>
            <th style="text-align: center;">W</th>
            <th style="text-align: center;">L</th>
            <th style="text-align: center;">${isWtcTourney ? "D / T" : "D/T"}</th>
            <th style="text-align: right;">PTS</th>
            <th style="text-align: right;">${isWtcTourney ? "PCT%" : isTestTourney ? "QUOT" : "NRR"}</th>
            <th style="text-align: center;">Recent Form</th>
          </tr>
        </thead>
        <tbody>
          ${rows.map((t, idx) => {
            const isQual = Boolean(t.isQualified !== undefined ? t.isQualified : (idx < effectiveQualify));
            let rateVal = "0.000";
            let rateColor = "var(--text-muted)";
            if (isWtcTourney) {
              const pVal = typeof t.pct === "number"
                ? t.pct
                : (t.played > 0 ? ((Number(t.points) || 0) / (t.played * 12)) * 100 : 0);
              rateVal = `${pVal.toFixed(2)}%`;
              rateColor = pVal >= 60 ? "var(--accent-green)" : pVal >= 45 ? "var(--accent-gold)" : "var(--accent-crimson)";
            } else if (isTestTourney) {
              const q = typeof t.quotient === "number" ? t.quotient : parseFloat(t.quotient || 1);
              rateVal = q.toFixed(3);
              rateColor = "var(--accent-gold)";
            } else {
              const n = typeof t.nrr === "number" ? t.nrr : parseFloat(t.nrr || 0);
              rateVal = n >= 0 ? `+${n.toFixed(3)}` : n.toFixed(3);
              rateColor = n > 0 ? "var(--accent-green)" : n < 0 ? "var(--accent-crimson)" : "var(--accent-gold)";
            }
            const formList = Array.isArray(t.form)
              ? t.form
              : String(t.form || "").trim().split(/\s+/).filter(Boolean);
            const formBadges = formList.map(f => {
              const letter = f.trim().toUpperCase();
              if (letter === "W") return '<span class="form-badge-pill w">W</span>';
              if (letter === "L") return '<span class="form-badge-pill l">L</span>';
              if (letter === "D") return '<span class="form-badge-pill d">D</span>';
              if (letter === "T") return '<span class="form-badge-pill d">T</span>';
              return "";
            }).join("");

            return `
              <tr class="${isQual ? 'qualified-row' : ''}">
                <td style="font-weight: 700; color: ${isQual ? 'var(--accent-gold)' : 'var(--text-muted)'};">#${idx + 1}</td>
                <td style="font-weight: 600; color: #fff;">
                  <span>${t.name || t.teamName}</span>
                  ${isQual ? '<span class="qualified-badge">🌟 QUALIFIED</span>' : ''}
                </td>
                <td style="text-align: center;">${t.played}</td>
                <td style="text-align: center; color: var(--accent-green); font-weight: 600;">${t.won}</td>
                <td style="text-align: center; color: var(--accent-crimson);">${t.lost}</td>
                <td style="text-align: center; color: var(--text-muted);">${(t.draws || t.draw || 0) + (t.tied || 0)}</td>
                <td style="text-align: right;" class="pts-bold">${t.points}</td>
                <td style="text-align: right; font-family: var(--font-mono); font-weight: 700; color: ${rateColor};">${rateVal}</td>
                <td style="text-align: center;">${formBadges || "-"}</td>
              </tr>
            `;
          }).join("")}
        </tbody>
      </table>
    </div>
  `;
}

function renderTourneySubView() {
  const container = document.getElementById("tourneySubViewContainer");
  const data = state.activeTournamentData;
  if (!data) return;

  const view = state.activeTourneySubView;

  if (view === "standings") {
    // 1. Points Table / Standings View
    let html = "";

    // If tournament has Super Stage, render stage switcher tabs
    if (data.hasSuperStage) {
      const hasSuperMatches = Array.isArray(data.superStageRows) && data.superStageRows.some(r => r.played > 0);
      html += `
        <div class="stage-tabs-group">
          <button class="stage-tab-btn ${state.tourneyActiveStage === 'stage2' ? 'active' : ''}" onclick="setTourneyStage('stage2')">
            <span>⚡ Stage 2: ${data.superStageName || 'Super Stage'}</span>
            ${hasSuperMatches ? '<span style="font-size: 10px; background: rgba(34,197,94,0.2); color: var(--accent-green); padding: 2px 6px; border-radius: var(--radius-full); font-weight: 700; margin-left: 6px;">ACTIVE</span>' : ''}
          </button>
          <button class="stage-tab-btn ${state.tourneyActiveStage === 'stage1' ? 'active' : ''}" onclick="setTourneyStage('stage1')">
            <span>📋 Stage 1: Preliminary Groups / League</span>
          </button>
        </div>
      `;
    }

    if (data.hasSuperStage && state.tourneyActiveStage === "stage2") {
      // Render Super Stage
      if (data.superStageGroups && data.superStageGroups.length > 0) {
        html += `<div style="display: flex; flex-direction: column; gap: 16px;">`;
        for (const gName of data.superStageGroups) {
          const gRows = data.superStageGroupRows ? (data.superStageGroupRows[gName] || []) : [];
          html += renderStandingsTable(gRows, `${data.superStageName || 'Super Stage'} • ${gName}`, data.superStageQualifyCount || 2);
        }
        if (data.superStageRows && data.superStageRows.length > 0) {
          html += renderStandingsTable(data.superStageRows, `${data.superStageName || 'Super Stage'} • Overall Standings`, data.superStageQualifyCount || 4);
        }
        html += `</div>`;
      } else {
        const rows = data.superStageRows && data.superStageRows.length > 0 ? data.superStageRows : data.standings;
        html += renderStandingsTable(rows, `${data.superStageName || 'Super Stage'} Standings`, data.superStageQualifyCount || 4);
      }
    } else {
      // Render Stage 1 (Groups or single table)
      if (data.hasGroups && data.groups && data.groups.length > 0) {
        // Group switcher pills
        html += `
          <div class="group-tabs-group">
            <button class="group-tab-btn ${state.tourneyActiveGroup === 'all' ? 'active' : ''}" onclick="setTourneyGroup('all')">
              All Groups (${data.groups.length})
            </button>
            ${data.groups.map(g => `
              <button class="group-tab-btn ${state.tourneyActiveGroup === g ? 'active' : ''}" onclick="setTourneyGroup('${g}')">
                ${g}
              </button>
            `).join("")}
          </div>
        `;

        if (state.tourneyActiveGroup === "all") {
          for (const g of data.groups) {
            const gRows = data.groupRows ? (data.groupRows[g] || []) : [];
            html += renderStandingsTable(gRows, `${g} Standings`, 2);
          }
        } else {
          const gRows = data.groupRows ? (data.groupRows[state.tourneyActiveGroup] || []) : [];
          html += renderStandingsTable(gRows, `${state.tourneyActiveGroup} Standings`, 2);
        }
      } else {
        html += renderStandingsTable(data.standings, "Official Standings Table", data.qualifyCount || (data.isWtc ? 2 : 4));
      }
    }

    container.innerHTML = html;
  } else if (view === "leaders") {
    // 2. Leaders View (Top Batters & Top Bowlers with Matches Played & Averages)
    const batters = data.topBatters || [];
    const bowlers = data.topBowlers || [];

    container.innerHTML = `
      <div class="leaders-two-col">
        <div class="leader-col-card">
          <div class="leader-col-header">
            <span>🏏 Leading Run Scorers</span>
          </div>
          <div style="overflow-x: auto;">
            <table class="card-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Batter</th>
                  <th style="text-align: right;">Mat</th>
                  <th style="text-align: right;">Runs</th>
                  <th style="text-align: right; color: var(--accent-green);">Avg</th>
                  <th style="text-align: right;">100s/50s</th>
                  <th style="text-align: right;">SR</th>
                </tr>
              </thead>
              <tbody>
                ${batters.length > 0 ? batters.map((b, idx) => `
                  <tr onclick="openPlayerModal(${b.id})" style="cursor: pointer;">
                    <td style="font-weight: 700; color: var(--accent-gold);">#${idx + 1}</td>
                    <td style="font-weight: 600; color: #fff;">${b.name}</td>
                    <td style="text-align: right; color: var(--text-muted); font-family: var(--font-mono);">${b.matches || 0}</td>
                    <td style="text-align: right; font-weight: 700; color: var(--accent-gold);">${b.runs}</td>
                    <td style="text-align: right; font-weight: 600; color: var(--accent-green); font-family: var(--font-mono);">${b.average || b.battingAvg || "-"}</td>
                    <td style="text-align: right; color: var(--text-muted);">${b.hundreds} / ${b.fifties}</td>
                    <td style="text-align: right; font-family: var(--font-mono);">${b.strikeRate}</td>
                  </tr>
                `).join("") : '<tr><td colspan="7" style="text-align: center; padding: 20px; color: var(--text-muted);">No batting stats recorded yet.</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>

        <div class="leader-col-card">
          <div class="leader-col-header">
            <span>🎯 Leading Wicket Takers</span>
          </div>
          <div style="overflow-x: auto;">
            <table class="card-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Bowler</th>
                  <th style="text-align: right;">Mat</th>
                  <th style="text-align: right;">Wkts</th>
                  <th style="text-align: right; color: var(--accent-cyan);">Avg</th>
                  <th style="text-align: right;">Overs</th>
                  <th style="text-align: right;">Econ</th>
                </tr>
              </thead>
              <tbody>
                ${bowlers.length > 0 ? bowlers.map((w, idx) => `
                  <tr onclick="openPlayerModal(${w.id})" style="cursor: pointer;">
                    <td style="font-weight: 700; color: var(--accent-gold);">#${idx + 1}</td>
                    <td style="font-weight: 600; color: #fff;">${w.name}</td>
                    <td style="text-align: right; color: var(--text-muted); font-family: var(--font-mono);">${w.matches || 0}</td>
                    <td style="text-align: right; font-weight: 700; color: var(--accent-crimson);">${w.wickets}</td>
                    <td style="text-align: right; font-weight: 600; color: var(--accent-cyan); font-family: var(--font-mono);">${w.average || w.bowlingAvg || "-"}</td>
                    <td style="text-align: right; color: var(--text-muted);">${formatCricketOvers(w.overs)}</td>
                    <td style="text-align: right; font-family: var(--font-mono);">${w.economy}</td>
                  </tr>
                `).join("") : '<tr><td colspan="7" style="text-align: center; padding: 20px; color: var(--text-muted);">No bowling stats recorded yet.</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;
  } else if (view === "teams") {
    // 3. Participating Teams View with comprehensive Win/Loss records across all completed matches
    const teams = (data.participatingTeams && data.participatingTeams.length > 0)
      ? data.participatingTeams
      : (data.standings || []);

    if (teams.length === 0) {
      container.innerHTML = `<div style="text-align: center; padding: 40px; color: var(--text-muted);">No participating teams found.</div>`;
      return;
    }

    container.innerHTML = `
      <div class="teams-showcase-grid">
        ${teams.map(t => {
          const played = t.played || 0;
          const won = t.won || 0;
          const lost = t.lost || 0;
          const draws = t.draws || t.draw || 0;
          const tied = t.tied || 0;
          const noResult = t.noResult || 0;
          const winPct = played > 0 ? Math.round((won / played) * 100) : 0;
          const lossPct = played > 0 ? Math.round((lost / played) * 100) : 0;

          let recordExtra = "";
          if (draws > 0) recordExtra += ` • <span style="color: var(--accent-gold); font-weight: 600;">${draws}D</span>`;
          if (tied > 0) recordExtra += ` • <span style="color: var(--accent-cyan); font-weight: 600;">${tied}T</span>`;
          if (noResult > 0) recordExtra += ` • <span style="color: var(--text-muted);">${noResult}NR</span>`;

          return `
            <div class="team-showcase-card">
              <div class="team-card-shield">${(t.name || t.teamName || "").slice(0, 3).toUpperCase()}</div>
              <div class="team-card-info" style="flex: 1;">
                <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 4px;">
                  <span class="team-card-name">${t.name || t.teamName}</span>
                  <span style="font-family: var(--font-heading); font-size: 13px; font-weight: 800; color: var(--accent-gold);">${t.points || 0} PTS</span>
                </div>
                <div class="team-card-record">
                  <span style="color: var(--accent-green); font-weight: 700;">${won}W</span> - <span style="color: var(--accent-crimson); font-weight: 700;">${lost}L</span>
                  <span style="color: var(--text-muted);"> (${played} Mat)</span>${recordExtra}
                  • <strong style="color: #fff;">${winPct}%</strong> Win Rate
                </div>
                <div style="margin-top: 8px; height: 6px; background: rgba(255,255,255,0.06); border-radius: var(--radius-full); overflow: hidden; display: flex;">
                  <div style="height: 100%; width: ${winPct}%; background: var(--accent-green); transition: width 0.3s ease;" title="${won} Wins"></div>
                  <div style="height: 100%; width: ${lossPct}%; background: var(--accent-crimson); transition: width 0.3s ease;" title="${lost} Losses"></div>
                </div>
              </div>
            </div>
          `;
        }).join("")}
      </div>
    `;
  } else if (view === "matches") {
    // 4. Fixtures / Recent Matches View
    const matches = data.recentMatches || [];
    if (matches.length === 0) {
      container.innerHTML = `<div style="text-align: center; padding: 40px; color: var(--text-muted);">No matches recorded for this tournament.</div>`;
      return;
    }

    container.innerHTML = `
      <div class="matches-grid">
        ${matches.map(m => `
          <div class="recent-match-card" onclick="openScorecardModal(${m.id})">
            <div class="card-header-row">
              <span>Match #${m.id}</span>
              <span class="channel-indicator">Scorecard ➔</span>
            </div>
            <div class="teams-scores-box">
              <div class="team-line"><span class="team-line-name">${m.teamAName}</span><span class="team-line-score">${m.teamAScore}/${m.teamAWickets} (${formatCricketOvers(m.teamAOvers)} ov)</span></div>
              <div class="team-line"><span class="team-line-name">${m.teamBName}</span><span class="team-line-score">${m.teamBScore}/${m.teamBWickets} (${formatCricketOvers(m.teamBOvers)} ov)</span></div>
            </div>
            <div class="match-result-text">🏆 ${m.resultDescription || "Match Completed"}</div>
          </div>
        `).join("")}
      </div>
    `;
  }
}

// -----------------------------------------------------------------------------
// Opposition Matchup Helpers & Dynamic Views
// -----------------------------------------------------------------------------
function renderVsTeamMatchupCardHtml(vsTeams, selectedTeamName) {
  if (!vsTeams || vsTeams.length === 0) {
    return `<div style="padding: 12px; color: var(--text-muted); font-size: 13px;">No opponent records available.</div>`;
  }

  let bat = { innings: 0, runs: 0, balls: 0, fours: 0, sixes: 0, fifties: 0, hundreds: 0, highestScore: 0, notOuts: 0, average: "-", strikeRate: "-" };
  let bowl = { innings: 0, overs: "0.0", balls: 0, maidens: 0, runs: 0, wickets: 0, average: "-", economy: "-", bestFigures: "-" };
  let headerTitle = "";
  let matchesCount = 0;
  let found = null;

  if (!selectedTeamName || selectedTeamName === "ALL") {
    headerTitle = `All Oppositions Combined (${vsTeams.length} Opponent Teams Faced)`;
    const matchIds = new Set();
    let bestW = 0;
    let bestR = 999;

    for (const t of vsTeams) {
      matchesCount += t.matches || 0;
      bat.innings += t.batting.innings || 0;
      bat.runs += t.batting.runs || 0;
      bat.balls += t.batting.balls || 0;
      bat.fours += t.batting.fours || 0;
      bat.sixes += t.batting.sixes || 0;
      bat.fifties += t.batting.fifties || 0;
      bat.hundreds += t.batting.hundreds || 0;
      if (t.batting.highestScore > bat.highestScore) bat.highestScore = t.batting.highestScore;

      bowl.innings += t.bowling.innings || 0;
      bowl.balls += t.bowling.balls || 0;
      bowl.maidens += t.bowling.maidens || 0;
      bowl.runs += t.bowling.runs || 0;
      bowl.wickets += t.bowling.wickets || 0;
    }

    bat.strikeRate = bat.balls > 0 ? ((bat.runs / bat.balls) * 100).toFixed(1) : "-";
    bat.average = bat.innings > 0 ? (bat.runs / Math.max(1, bat.innings)).toFixed(2) : "-";
    bowl.overs = formatCricketOvers(null, bowl.balls);
    bowl.economy = bowl.balls > 0 ? ((bowl.runs / bowl.balls) * 6).toFixed(2) : "-";
    bowl.average = bowl.wickets > 0 ? (bowl.runs / bowl.wickets).toFixed(2) : "-";
    bowl.bestFigures = "-";
  } else {
    const q = (selectedTeamName || "").trim().toLowerCase();
    found = vsTeams.find(t => t.teamName && t.teamName.toLowerCase() === q)
         || vsTeams.find(t => t.teamName && t.teamName.toLowerCase().includes(q))
         || vsTeams.find(t => t.teamName && q.includes(t.teamName.toLowerCase()));
    if (found) {
      headerTitle = `Matchup vs ${found.teamName}`;
      matchesCount = found.matches;
      bat = found.batting;
      bowl = found.bowling;
    } else {
      headerTitle = `Career Totals (${vsTeams.length} Opponent Teams Faced)`;
      for (const t of vsTeams) {
        matchesCount += t.matches || 0;
        bat.innings += t.batting.innings || 0;
        bat.runs += t.batting.runs || 0;
        bat.balls += t.batting.balls || 0;
        bat.fours += t.batting.fours || 0;
        bat.sixes += t.batting.sixes || 0;
        bat.fifties += t.batting.fifties || 0;
        bat.hundreds += t.batting.hundreds || 0;
        if (t.batting.highestScore > bat.highestScore) bat.highestScore = t.batting.highestScore;

        bowl.innings += t.bowling.innings || 0;
        bowl.balls += t.bowling.balls || 0;
        bowl.maidens += t.bowling.maidens || 0;
        bowl.runs += t.bowling.runs || 0;
        bowl.wickets += t.bowling.wickets || 0;
      }
      bat.strikeRate = bat.balls > 0 ? ((bat.runs / bat.balls) * 100).toFixed(1) : "-";
      bat.average = bat.innings > 0 ? (bat.runs / Math.max(1, bat.innings)).toFixed(2) : "-";
      bowl.overs = formatCricketOvers(null, bowl.balls);
      bowl.economy = bowl.balls > 0 ? ((bowl.runs / bowl.balls) * 6).toFixed(2) : "-";
      bowl.average = bowl.wickets > 0 ? (bowl.runs / bowl.wickets).toFixed(2) : "-";
      bowl.bestFigures = "-";
    }
  }

  const unrecordedNotice = (!found && selectedTeamName && selectedTeamName !== "ALL")
    ? `<div style="background: rgba(255, 179, 0, 0.1); border: 1px solid rgba(255, 179, 0, 0.3); border-radius: var(--radius-sm); padding: 8px 12px; margin-bottom: 10px; font-size: 12px; color: var(--accent-gold);">
         ℹ️ Player has not contested a match against <strong>${escapeHtml(selectedTeamName)}</strong> yet. Displaying career opposition totals across all ${vsTeams.length} opponents faced below.
       </div>`
    : "";

  return `
    ${unrecordedNotice}
    <div style="font-size: 13px; font-weight: 700; color: #fff; margin-bottom: 8px; display: flex; justify-content: space-between; align-items: center;">
      <span>${headerTitle}</span>
      <span style="font-size: 12px; color: var(--accent-gold); font-weight: 600;">${matchesCount} Matches Contested</span>
    </div>

    <div class="vs-matchup-card">
      <div class="vs-subcard">
        <div class="vs-subcard-title">
          <span style="color: var(--accent-gold);">🏏 Batting vs Opposition</span>
          <span style="color: var(--text-muted); font-size: 11px;">${bat.innings} Innings</span>
        </div>
        <div class="vs-stat-grid">
          <div class="vs-stat-item"><span class="vs-stat-label">Runs</span><span class="vs-stat-value" style="color: var(--accent-gold); font-size: 16px;">${bat.runs.toLocaleString()}</span></div>
          <div class="vs-stat-item"><span class="vs-stat-label">Bat Avg</span><span class="vs-stat-value" style="color: var(--accent-green);">${bat.average}</span></div>
          <div class="vs-stat-item"><span class="vs-stat-label">Strike Rate</span><span class="vs-stat-value">${bat.strikeRate}</span></div>
          <div class="vs-stat-item"><span class="vs-stat-label">High Score</span><span class="vs-stat-value">${bat.highestScore}</span></div>
          <div class="vs-stat-item"><span class="vs-stat-label">100s / 50s</span><span class="vs-stat-value">${bat.hundreds} / ${bat.fifties}</span></div>
          <div class="vs-stat-item"><span class="vs-stat-label">Boundaries</span><span class="vs-stat-value">${bat.fours}x4 • ${bat.sixes}x6</span></div>
        </div>
      </div>

      <div class="vs-subcard">
        <div class="vs-subcard-title">
          <span style="color: var(--accent-crimson);">🎯 Bowling vs Opposition</span>
          <span style="color: var(--text-muted); font-size: 11px;">${bowl.innings} Innings</span>
        </div>
        <div class="vs-stat-grid">
          <div class="vs-stat-item"><span class="vs-stat-label">Wickets</span><span class="vs-stat-value" style="color: var(--accent-crimson); font-size: 16px;">${bowl.wickets}</span></div>
          <div class="vs-stat-item"><span class="vs-stat-label">Bowl Avg</span><span class="vs-stat-value" style="color: var(--accent-cyan);">${bowl.average}</span></div>
          <div class="vs-stat-item"><span class="vs-stat-label">Economy</span><span class="vs-stat-value">${bowl.economy}</span></div>
          <div class="vs-stat-item"><span class="vs-stat-label">Overs Bowled</span><span class="vs-stat-value">${bowl.overs}</span></div>
          <div class="vs-stat-item"><span class="vs-stat-label">Best Figures</span><span class="vs-stat-value">${bowl.bestFigures}</span></div>
          <div class="vs-stat-item"><span class="vs-stat-label">Maidens / Conceded</span><span class="vs-stat-value">${bowl.maidens}m • ${bowl.runs}r</span></div>
        </div>
      </div>
    </div>
  `;
}

function renderVsTeamCard(teamName) {
  const container = document.getElementById("vsTeamMatchupCardContainer");
  if (container && window._currentModalVsTeams) {
    container.innerHTML = renderVsTeamMatchupCardHtml(window._currentModalVsTeams, teamName);
  }
  // Update table row active highlight
  document.querySelectorAll(".clickable-row").forEach(tr => tr.classList.remove("active-opp"));
  if (teamName && teamName !== "ALL") {
    const slug = teamName.replace(/[^a-zA-Z0-9]/g, "_");
    const row = document.getElementById(`vs-row-${slug}`);
    if (row) row.classList.add("active-opp");
  }
}

function selectVsTeamRow(teamName) {
  const select = document.getElementById("vsTeamSelect");
  if (select) select.value = teamName;
  renderVsTeamCard(teamName);
}

// -----------------------------------------------------------------------------
// Player Dossier Modal
// -----------------------------------------------------------------------------
function switchDossierSection(sectionId) {
  const sections = ["overview", "matchups", "traits", "recent"];
  sections.forEach(s => {
    const btn = document.getElementById(`dossierBtn-${s}`);
    const el = document.getElementById(`dossierSec-${s}`);
    if (btn) btn.classList.toggle("active", s === sectionId);
    if (el) el.style.display = (s === sectionId) ? "block" : "none";
  });
}

async function openPlayerModal(playerId, defaultSection = "overview") {
  const modal = document.getElementById("playerModal");
  const modalTitle = document.getElementById("playerModalTitle");
  const modalBody = document.getElementById("playerModalBody");

  modal.classList.remove("hidden");
  modalTitle.textContent = "Player Dossier";
  modalBody.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>Accessing player records...</p></div>`;

  try {
    const res = await apiFetch(`/api/players/${playerId}`, { signal: AbortSignal.timeout(6000) });
    if (!res.ok) throw new Error(`Server returned HTTP ${res.status}`);
    const data = await res.json();
    if (!data.success) throw new Error(data.error);

    const p = data.player;
    const perfs = data.recentPerformances || [];
    const vsTeams = data.vsTeams || [];
    window._currentModalVsTeams = vsTeams;
    state.playerDossierCache[playerId] = data;

    modalTitle.innerHTML = `
      <span>${escapeHtml(p.name)} (${escapeHtml(p.country)})</span>
      <button class="share-link-btn" onclick="copyShareUrl('player', ${playerId}, this)">🔗 Share Profile</button>
    `;

    const teamsBadges = (p.currentTeams && p.currentTeams.length > 0)
      ? `<div style="display: flex; flex-wrap: wrap; gap: 6px;">${p.currentTeams.map(t => `<span class="team-badge-pill">🛡️ ${escapeHtml(t.name)}</span>`).join("")}</div>`
      : "";
    const isCompared = state.multiCompareIds.includes(Number(p.id));

    modalBody.innerHTML = `
      <div class="dossier-layout">
        <!-- Responsive Dossier Sidebar (Left rail on laptop/desktop, top panel on tablet/mobile) -->
        <aside class="dossier-sidebar">
          <div class="dossier-hero-compact">
            <div class="dossier-hero-top">
              <div class="overall-rating-badge" style="width: 54px; height: 54px; flex-shrink: 0;">
                <span class="rating-num" style="font-size: 22px;">${p.overallRating}</span>
                <span class="rating-lbl">OVR</span>
              </div>
              <div style="min-width: 0;">
                <div class="dossier-name">${escapeHtml(p.name)}</div>
                <div class="dossier-sub">${escapeHtml(p.nationality || p.country)} • ${(p.archetype || "").replace(/_/g, " ").toUpperCase()} • Age ${p.age}</div>
              </div>
            </div>
            ${teamsBadges}
            <div class="dossier-styles-line">
              Bat: ${(p.battingStyle || "").replace(/_/g, " ")} | Bowl: ${(p.bowlingStyle || "").replace(/_/g, " ")}
            </div>
            <button type="button" id="dossierCompareAddBtn" class="dossier-compare-add-btn ${isCompared ? "selected" : ""}" onclick="toggleMultiCompare(${p.id}); updateDossierCompareBtn(${p.id});">
              ${isCompared ? `✓ In Compare (${state.multiCompareIds.length}/4)` : "⚖️ + Add to Compare (Max 4)"}
            </button>
          </div>

          <div class="dossier-tab-bar" role="tablist" aria-label="Player Dossier Sections">
            <button class="dossier-tab-btn" id="dossierBtn-overview" onclick="switchDossierSection('overview')">📋 Career Overview</button>
            <button class="dossier-tab-btn" id="dossierBtn-matchups" onclick="switchDossierSection('matchups')">⚔️ Opposition Matchups (${vsTeams.length})</button>
            <button class="dossier-tab-btn" id="dossierBtn-traits" onclick="switchDossierSection('traits')">🧬 Archetype &amp; Traits</button>
            <button class="dossier-tab-btn" id="dossierBtn-recent" onclick="switchDossierSection('recent')">⚡ Recent Innings (${perfs.length})</button>
          </div>
        </aside>

        <!-- Scrollable Section Content Pane -->
        <div class="dossier-content-pane">
          <!-- SECTION 1: OVERVIEW & CAREER STATS -->
          <div id="dossierSec-overview" class="dossier-section">
            <div class="dossier-ratings-grid">
              <div class="rating-metric" style="padding: 10px;"><span class="metric-name">Batting</span><span class="metric-val">${p.battingRating}</span></div>
              <div class="rating-metric" style="padding: 10px;"><span class="metric-name">Bowling</span><span class="metric-val">${p.bowlingRating}</span></div>
              <div class="rating-metric" style="padding: 10px;"><span class="metric-name">Fielding</span><span class="metric-val">${p.fieldingRating}</span></div>
              <div class="rating-metric" style="padding: 10px;"><span class="metric-name">Captaincy</span><span class="metric-val">${p.captaincyRating}</span></div>
            </div>

            <div class="innings-section-title">Career Statistics Across Formats</div>
            <div class="table-scroll-wrap">
              <table class="card-table">
                <thead>
                  <tr>
                    <th>Format</th>
                    <th style="text-align: right;">Mat</th>
                    <th style="text-align: right;">Runs</th>
                    <th style="text-align: right;">HS</th>
                    <th style="text-align: right; color: var(--accent-green);">Bat Avg</th>
                    <th style="text-align: right;">SR</th>
                    <th style="text-align: right;">100s/50s</th>
                    <th style="text-align: right;">Wickets</th>
                    <th style="text-align: right; color: var(--accent-cyan);">Bowl Avg</th>
                    <th style="text-align: right;">Econ</th>
                    <th style="text-align: right;">Best Bowling</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td style="font-weight: 700; color: #fff;">Short Formats (T20/10/5)</td>
                    <td style="text-align: right;">${p.careerMatches || 0}</td>
                    <td style="text-align: right; font-weight: 700; color: var(--accent-gold);">${(p.careerRuns || 0).toLocaleString()}</td>
                    <td style="text-align: right;">${p.careerHighestScore || 0}</td>
                    <td style="text-align: right; font-weight: 700; color: var(--accent-green); font-family: var(--font-heading); font-size: 14px;">${p.careerBattingAvg || "-"}</td>
                    <td style="text-align: right; font-family: var(--font-mono); font-size: 12.5px;">${p.careerStrikeRate || "-"}</td>
                    <td style="text-align: right; color: var(--text-muted);">${p.careerHundreds || 0} / ${p.careerFifties || 0}</td>
                    <td style="text-align: right; font-weight: 700; color: var(--accent-crimson);">${p.careerWickets || 0}</td>
                    <td style="text-align: right; font-weight: 700; color: var(--accent-cyan); font-family: var(--font-heading); font-size: 14px;">${p.careerBowlingAvg || "-"}</td>
                    <td style="text-align: right; font-family: var(--font-mono); font-size: 12.5px;">${p.careerEconomy || "-"}</td>
                    <td style="text-align: right; font-weight: 600;">${(p.careerBestFiguresWickets > 0 || p.careerBestFiguresRuns > 0) ? `${p.careerBestFiguresWickets || 0}/${p.careerBestFiguresRuns || 0}` : "-"}</td>
                  </tr>
                  <tr>
                    <td style="font-weight: 700; color: #fff;">One Day Internationals (ODI)</td>
                    <td style="text-align: right;">${p.odiMatches || 0}</td>
                    <td style="text-align: right; font-weight: 700; color: var(--accent-gold);">${(p.odiRuns || 0).toLocaleString()}</td>
                    <td style="text-align: right;">${p.odiHighestScore || 0}</td>
                    <td style="text-align: right; font-weight: 700; color: var(--accent-green); font-family: var(--font-heading); font-size: 14px;">${p.odiBattingAvg || "-"}</td>
                    <td style="text-align: right; font-family: var(--font-mono); font-size: 12.5px;">${p.odiStrikeRate || "-"}</td>
                    <td style="text-align: right; color: var(--text-muted);">${p.odiHundreds || 0} / ${p.odiFifties || 0}</td>
                    <td style="text-align: right; font-weight: 700; color: var(--accent-crimson);">${p.odiWickets || 0}</td>
                    <td style="text-align: right; font-weight: 700; color: var(--accent-cyan); font-family: var(--font-heading); font-size: 14px;">${p.odiBowlingAvg || "-"}</td>
                    <td style="text-align: right; font-family: var(--font-mono); font-size: 12.5px;">${p.odiEconomy || "-"}</td>
                    <td style="text-align: right; font-weight: 600;">${(p.odiBestFiguresWickets > 0 || p.odiBestFiguresRuns > 0) ? `${p.odiBestFiguresWickets || 0}/${p.odiBestFiguresRuns || 0}` : "-"}</td>
                  </tr>
                  <tr>
                    <td style="font-weight: 700; color: #fff;">Test Matches</td>
                    <td style="text-align: right;">${p.testMatches || 0}</td>
                    <td style="text-align: right; font-weight: 700; color: var(--accent-gold);">${(p.testRuns || 0).toLocaleString()}</td>
                    <td style="text-align: right;">${p.testHighestScore || 0}</td>
                    <td style="text-align: right; font-weight: 700; color: var(--accent-green); font-family: var(--font-heading); font-size: 14px;">${p.testBattingAvg || "-"}</td>
                    <td style="text-align: right; font-family: var(--font-mono); font-size: 12.5px;">${p.testStrikeRate || "-"}</td>
                    <td style="text-align: right; color: var(--text-muted);">${p.testHundreds || 0} / ${p.testFifties || 0}</td>
                    <td style="text-align: right; font-weight: 700; color: var(--accent-crimson);">${p.testWickets || 0}</td>
                    <td style="text-align: right; font-weight: 700; color: var(--accent-cyan); font-family: var(--font-heading); font-size: 14px;">${p.testBowlingAvg || "-"}</td>
                    <td style="text-align: right; font-family: var(--font-mono); font-size: 12.5px;">${p.testEconomy || "-"}</td>
                    <td style="text-align: right; font-weight: 600;">${(p.testBestFiguresWickets > 0 || p.testBestFiguresRuns > 0) ? `${p.testBestFiguresWickets || 0}/${p.testBestFiguresRuns || 0}` : "-"}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <!-- SECTION 2: OPPOSITION MATCHUPS & HEAD TO HEAD -->
          <div id="dossierSec-matchups" class="dossier-section" style="display: none;">
            ${vsTeams.length > 0 ? `
              <div class="vs-teams-header" style="margin-top: 0;">
                <div class="innings-section-title" style="margin: 0;">⚔️ Opposition Matchups &amp; Head-to-Head</div>
                <select id="vsTeamSelect" class="vs-team-select" onchange="renderVsTeamCard(this.value)">
                  <option value="ALL">All Oppositions Combined (${vsTeams.length} Opponents)</option>
                  ${vsTeams.map(vt => `<option value="${escapeHtml(vt.teamName)}">vs ${escapeHtml(vt.teamName)} (${vt.matches} Mat, ${vt.batting.runs} R, ${vt.bowling.wickets} W)</option>`).join("")}
                </select>
              </div>
              <div id="vsTeamMatchupCardContainer">
                ${renderVsTeamMatchupCardHtml(vsTeams, "ALL")}
              </div>

              <div style="margin-top: 10px; margin-bottom: 8px; font-size: 11.5px; color: var(--text-muted); display: flex; justify-content: space-between; align-items: center;">
                <span>Showing records across all ${vsTeams.length} opponent teams. Click any team row to inspect full head-to-head breakdown.</span>
              </div>

              <div class="table-scroll-wrap" style="max-height: 300px; overflow-y: auto;">
                <table class="card-table">
                  <thead>
                    <tr>
                      <th>Opposition Team</th>
                      <th style="text-align: right;">Mat</th>
                      <th style="text-align: right;">Inn</th>
                      <th style="text-align: right;">Runs</th>
                      <th style="text-align: right;">HS</th>
                      <th style="text-align: right; color: var(--accent-green);">Bat Avg</th>
                      <th style="text-align: right;">SR</th>
                      <th style="text-align: right;">100/50</th>
                      <th style="text-align: right;">Wkts</th>
                      <th style="text-align: right; color: var(--accent-cyan);">Bowl Avg</th>
                      <th style="text-align: right;">Econ</th>
                      <th style="text-align: right;">BBI</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${vsTeams.map(vt => `
                      <tr class="clickable-row" onclick="selectVsTeamRow('${escapeHtml(vt.teamName)}')" id="vs-row-${escapeHtml(vt.teamName).replace(/[^a-zA-Z0-9]/g, '_')}">
                        <td style="font-weight: 700; color: #fff;">${escapeHtml(vt.teamName)}</td>
                        <td style="text-align: right;">${vt.matches}</td>
                        <td style="text-align: right;">${vt.batting.innings}</td>
                        <td style="text-align: right; font-weight: 700; color: var(--accent-gold);">${vt.batting.runs.toLocaleString()}</td>
                        <td style="text-align: right;">${vt.batting.highestScore}</td>
                        <td style="text-align: right; font-weight: 600; color: var(--accent-green);">${vt.batting.average}</td>
                        <td style="text-align: right; font-family: var(--font-mono); font-size: 12px;">${vt.batting.strikeRate}</td>
                        <td style="text-align: right; color: var(--text-muted);">${vt.batting.hundreds}/${vt.batting.fifties}</td>
                        <td style="text-align: right; font-weight: 700; color: var(--accent-crimson);">${vt.bowling.wickets}</td>
                        <td style="text-align: right; font-weight: 600; color: var(--accent-cyan);">${vt.bowling.average}</td>
                        <td style="text-align: right; font-family: var(--font-mono); font-size: 12px;">${vt.bowling.economy}</td>
                        <td style="text-align: right; font-weight: 600;">${vt.bowling.bestFigures}</td>
                      </tr>
                    `).join("")}
                  </tbody>
                </table>
              </div>
            ` : `
              <div class="innings-section-title">⚔️ Opposition Head-to-Head &amp; Matchup Stats</div>
              <div style="background: rgba(0,0,0,0.2); padding: 12px; border-radius: var(--radius-sm); font-size: 13px; color: var(--text-muted);">
                No match innings records found for this player against registered teams.
              </div>
            `}
          </div>

          <!-- SECTION 3: TRAITS & ARCHETYPE -->
          <div id="dossierSec-traits" class="dossier-section" style="display: none;">
            <div class="innings-section-title">Player Archetype &amp; Traits</div>
            <div class="dossier-traits-container">
              ${renderDossierTraits(p.traits)}
            </div>
          </div>

          <!-- SECTION 4: RECENT INNINGS -->
          <div id="dossierSec-recent" class="dossier-section" style="display: none;">
            ${perfs.length > 0 ? `
              <div class="innings-section-title">Recent Match Contributions</div>
              <div style="display: flex; flex-direction: column; gap: 8px;">
                ${perfs.map(perf => `
                  <div class="dossier-recent-row">
                    <span><strong>${escapeHtml(perf.opponent)}</strong> (${perf.format})</span>
                    <span>
                      ${perf.batting ? `Bat: <strong style="color: var(--accent-gold);">${perf.batting.runs} (${perf.batting.balls}b)</strong>` : ""}
                      ${perf.bowling ? `Bowl: <strong style="color: var(--accent-crimson);">${perf.bowling.wickets}/${perf.bowling.runs} (${perf.bowling.overs} ov)</strong>` : ""}
                    </span>
                  </div>
                `).join("")}
              </div>
            ` : `
              <div style="background: rgba(0,0,0,0.2); padding: 12px; border-radius: var(--radius-sm); font-size: 13px; color: var(--text-muted);">
                No recent match appearances on record.
              </div>
            `}
          </div>
        </div>
      </div>
    `;

    switchDossierSection(defaultSection || "overview");
  } catch (err) {
    modalBody.innerHTML = `<div class="loading-state"><p>Failed to load profile: ${err.message}</p></div>`;
  }
}

// -----------------------------------------------------------------------------
// Global Overview Footer Counters
// -----------------------------------------------------------------------------
async function loadOverviewStats() {
  try {
    const res = await apiFetch("/api/overview");
    if (!res.ok) return;
    const data = await res.json();
    if (data.success) {
      const matchEl = document.getElementById("footTotalMatches");
      const playerEl = document.getElementById("footTotalPlayers");
      const teamEl = document.getElementById("footTotalTeams");
      if (matchEl && data.totalMatches != null) matchEl.textContent = data.totalMatches.toLocaleString();
      if (playerEl && data.totalPlayers != null) playerEl.textContent = data.totalPlayers.toLocaleString();
      if (teamEl && data.totalTeams != null) teamEl.textContent = data.totalTeams.toLocaleString();
    }
  } catch (err) {
    console.debug("Overview stats fetch:", err);
  }
}

// Modal Closer
function closeModal(id) {
  document.getElementById(id).classList.add("hidden");
}

window.addEventListener("click", (e) => {
  if (e.target.classList.contains("modal-backdrop")) {
    e.target.classList.add("hidden");
  }
});

window.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    document.querySelectorAll(".modal-backdrop").forEach(m => m.classList.add("hidden"));
    closeNavDrawer();
    closePlayersSidebar();
  }
});

// -----------------------------------------------------------------------------
// Responsive Navigation Drawer & Player Filter Sidebar Controls
// -----------------------------------------------------------------------------
function toggleNavDrawer() {
  const drawer = document.getElementById("navDrawer");
  const backdrop = document.getElementById("navDrawerBackdrop");
  const toggleBtn = document.getElementById("navDrawerToggle");
  if (!drawer || !backdrop) return;
  const isOpen = drawer.classList.toggle("open");
  backdrop.classList.toggle("hidden", !isOpen);
  if (toggleBtn) toggleBtn.setAttribute("aria-expanded", String(isOpen));
}

function closeNavDrawer() {
  const drawer = document.getElementById("navDrawer");
  const backdrop = document.getElementById("navDrawerBackdrop");
  const toggleBtn = document.getElementById("navDrawerToggle");
  if (drawer) drawer.classList.remove("open");
  if (backdrop) backdrop.classList.add("hidden");
  if (toggleBtn) toggleBtn.setAttribute("aria-expanded", "false");
}

function togglePlayersSidebar() {
  const workspace = document.getElementById("playersWorkspace");
  const sidebar = document.getElementById("playersFilterSidebar");
  const backdrop = document.getElementById("playersSidebarBackdrop");
  if (!sidebar) return;

  if (window.innerWidth <= 1024) {
    const isOpen = sidebar.classList.toggle("open");
    if (backdrop) backdrop.classList.toggle("hidden", !isOpen);
  } else if (workspace) {
    workspace.classList.toggle("sidebar-collapsed");
  }
}

function closePlayersSidebar() {
  const sidebar = document.getElementById("playersFilterSidebar");
  const backdrop = document.getElementById("playersSidebarBackdrop");
  if (sidebar) sidebar.classList.remove("open");
  if (backdrop) backdrop.classList.add("hidden");
}

function updateActiveFilterBadge() {
  const badge = document.getElementById("activeFilterCountBadge");
  if (!badge) return;
  let count = 0;
  if (state.playerCountryFilter && state.playerCountryFilter !== "All") count++;
  if (state.playerTeamFilter && state.playerTeamFilter !== "All") count++;
  if (state.playerRoleFilter && state.playerRoleFilter !== "All") count++;
  if (state.playerTierFilter && state.playerTierFilter !== "All") count++;
  if (state.playerTraitFilter && state.playerTraitFilter !== "All") count++;
  if (state.playerBowlingStyleFilter && state.playerBowlingStyleFilter !== "All") count++;
  if (state.playerBattingStyleFilter && state.playerBattingStyleFilter !== "All") count++;
  if (state.playerSortBy && state.playerSortBy !== "overall") count++;

  badge.textContent = String(count);
  badge.classList.toggle("hidden", count === 0);
}

let _toastTimer = null;
function showToast(message) {
  const toast = document.getElementById("vcToast");
  if (!toast) return;
  toast.textContent = message;
  toast.classList.remove("hidden");
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => {
    toast.classList.add("hidden");
  }, 2600);
}

// -----------------------------------------------------------------------------
// FC Mobile-Style Multi-Player Side-by-Side Comparison (Max 4 Players)
// -----------------------------------------------------------------------------
function toggleMultiCompare(playerId) {
  const id = Number(playerId);
  if (!id) return;

  const idx = state.multiCompareIds.indexOf(id);
  if (idx !== -1) {
    state.multiCompareIds.splice(idx, 1);
  } else {
    if (state.multiCompareIds.length >= 4) {
      showToast("Maximum 4 players can be compared side-by-side.");
      return;
    }
    state.multiCompareIds.push(id);
  }

  renderCompareDock();
  syncPlayerCardCompareButtons();
}

function removeFromMultiCompare(playerId) {
  const id = Number(playerId);
  state.multiCompareIds = state.multiCompareIds.filter(x => x !== id);
  renderCompareDock();
  syncPlayerCardCompareButtons();
  const modal = document.getElementById("multiCompareModal");
  if (modal && !modal.classList.contains("hidden")) {
    renderMultiCompareMatrix();
  }
}

function clearMultiCompare() {
  state.multiCompareIds = [];
  renderCompareDock();
  syncPlayerCardCompareButtons();
  const modal = document.getElementById("multiCompareModal");
  if (modal && !modal.classList.contains("hidden")) {
    renderMultiCompareMatrix();
  }
}

function updateDossierCompareBtn(playerId) {
  const btn = document.getElementById("dossierCompareAddBtn");
  if (!btn) return;
  const isCompared = state.multiCompareIds.includes(Number(playerId));
  btn.classList.toggle("selected", isCompared);
  btn.textContent = isCompared
    ? `✓ In Compare (${state.multiCompareIds.length}/4)`
    : "⚖️ + Add to Compare (Max 4)";
}

function syncPlayerCardCompareButtons() {
  document.querySelectorAll(".player-card[data-player-id]").forEach(card => {
    const id = Number(card.dataset.playerId);
    const selected = state.multiCompareIds.includes(id);
    card.classList.toggle("in-compare", selected);
    const btn = card.querySelector(".compare-btn");
    if (btn) {
      btn.classList.toggle("selected", selected);
      btn.textContent = selected ? "✓ Added" : "+ Compare";
    }
  });
}

function getComparePlayerSummary(id) {
  if (state.playerDossierCache[id]?.player) return state.playerDossierCache[id].player;
  if (state.playersListCache[id]) return state.playersListCache[id];
  return null;
}

function renderCompareDock() {
  const dock = document.getElementById("compareDock");
  const slotsEl = document.getElementById("compareDockSlots");
  const dockCountEl = document.getElementById("compareDockCount");
  const headerCountEl = document.getElementById("multiCompareHeaderCount");

  const count = state.multiCompareIds.length;
  if (headerCountEl) headerCountEl.textContent = `${count}/4`;
  if (dockCountEl) dockCountEl.textContent = String(count);

  if (!dock || !slotsEl) return;
  if (count === 0) {
    dock.classList.add("hidden");
    slotsEl.innerHTML = "";
    return;
  }

  dock.classList.remove("hidden");
  let html = "";
  for (let i = 0; i < 4; i++) {
    const id = state.multiCompareIds[i];
    if (id) {
      const p = getComparePlayerSummary(id);
      const name = p ? p.name : `Player #${id}`;
      const ovr = p ? p.overallRating : "-";
      html += `
        <div class="compare-dock-slot">
          <span class="compare-dock-ovr">${ovr}</span>
          <span class="compare-dock-name" title="${escapeHtml(name)}">${escapeHtml(name)}</span>
          <button type="button" class="compare-dock-remove" onclick="removeFromMultiCompare(${id})" aria-label="Remove ${escapeHtml(name)}">&times;</button>
        </div>
      `;
    } else {
      html += `
        <div class="compare-dock-slot empty" onclick="openMultiCompareModal()">
          <span>+ Slot ${i + 1}</span>
        </div>
      `;
    }
  }
  slotsEl.innerHTML = html;
}

async function ensurePlayersDossierLoaded(ids) {
  const missing = ids.filter(id => !state.playerDossierCache[id]);
  if (missing.length === 0) return;

  await Promise.all(
    missing.map(async (id) => {
      try {
        const res = await apiFetch(`/api/players/${id}`, { signal: AbortSignal.timeout(8000) });
        if (res.ok) {
          const data = await res.json();
          if (data.success && data.player) {
            state.playerDossierCache[id] = data;
          }
        }
      } catch (err) {
        console.warn(`Could not load player ${id} for comparison:`, err);
      }
    })
  );
}

async function openMultiCompareModal() {
  const modal = document.getElementById("multiCompareModal");
  const body = document.getElementById("multiCompareModalBody");
  if (!modal || !body) return;

  modal.classList.remove("hidden");
  if (state.multiCompareIds.length > 0) {
    body.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>Loading player stats for side-by-side comparison...</p></div>`;
    await ensurePlayersDossierLoaded(state.multiCompareIds);
  }
  renderMultiCompareMatrix();
}

function setMultiCompareFormat(fmt) {
  state.multiCompareFormat = fmt;
  renderMultiCompareMatrix();
}

function parseOversToBalls(oversVal) {
  if (oversVal === null || oversVal === undefined || oversVal === "-") return 0;
  const parts = String(oversVal).split(".");
  const ov = parseInt(parts[0], 10) || 0;
  const b = parseInt(parts[1], 10) || 0;
  return ov * 6 + b;
}

function getPlayerFormatMetrics(id, format) {
  const cached = state.playerDossierCache[id];
  const p = cached?.player || state.playersListCache[id] || {};
  const listFallback = state.playersListCache[id]?.stats;

  const pickBest = (wkts, runs) => (wkts > 0 || runs > 0) ? `${wkts || 0}/${runs || 0}` : "-";

  if (format === "short") {
    return {
      matches: Number(p.careerMatches) || 0,
      runs: Number(p.careerRuns) || 0,
      battingAvg: p.careerBattingAvg || "-",
      strikeRate: p.careerStrikeRate || "-",
      hundreds: Number(p.careerHundreds) || 0,
      fifties: Number(p.careerFifties) || 0,
      highestScore: Number(p.careerHighestScore) || 0,
      wickets: Number(p.careerWickets) || 0,
      bowlingAvg: p.careerBowlingAvg || "-",
      economy: p.careerEconomy || "-",
      overs: p.careerOversBowled || "0.0",
      bestBowling: pickBest(p.careerBestFiguresWickets, p.careerBestFiguresRuns)
    };
  }

  if (format === "odi") {
    return {
      matches: Number(p.odiMatches) || 0,
      runs: Number(p.odiRuns) || 0,
      battingAvg: p.odiBattingAvg || "-",
      strikeRate: p.odiStrikeRate || "-",
      hundreds: Number(p.odiHundreds) || 0,
      fifties: Number(p.odiFifties) || 0,
      highestScore: Number(p.odiHighestScore) || 0,
      wickets: Number(p.odiWickets) || 0,
      bowlingAvg: p.odiBowlingAvg || "-",
      economy: p.odiEconomy || "-",
      overs: p.odiOversBowled || "0.0",
      bestBowling: pickBest(p.odiBestFiguresWickets, p.odiBestFiguresRuns)
    };
  }

  if (format === "test") {
    return {
      matches: Number(p.testMatches) || 0,
      runs: Number(p.testRuns) || 0,
      battingAvg: p.testBattingAvg || "-",
      strikeRate: p.testStrikeRate || "-",
      hundreds: Number(p.testHundreds) || 0,
      fifties: Number(p.testFifties) || 0,
      highestScore: Number(p.testHighestScore) || 0,
      wickets: Number(p.testWickets) || 0,
      bowlingAvg: p.testBowlingAvg || "-",
      economy: p.testEconomy || "-",
      overs: p.testOversBowled || "0.0",
      bestBowling: pickBest(p.testBestFiguresWickets, p.testBestFiguresRuns)
    };
  }

  // "all" formats combined
  const hasDetailed = p.careerMatches !== undefined || p.odiMatches !== undefined || p.testMatches !== undefined;
  if (!hasDetailed && listFallback) {
    return {
      matches: Number(listFallback.matches) || 0,
      runs: Number(listFallback.runs) || 0,
      battingAvg: listFallback.battingAvg || "-",
      strikeRate: listFallback.strikeRate || "-",
      hundreds: Number(listFallback.hundreds) || 0,
      fifties: Number(listFallback.fifties) || 0,
      highestScore: Number(listFallback.highestScore) || 0,
      wickets: Number(listFallback.wickets) || 0,
      bowlingAvg: listFallback.bowlingAvg || "-",
      economy: listFallback.economy || "-",
      overs: listFallback.oversBowled || "-",
      bestBowling: listFallback.bestBowling || "-"
    };
  }

  const cMat = Number(p.careerMatches) || 0;
  const oMat = Number(p.odiMatches) || 0;
  const tMat = Number(p.testMatches) || 0;
  const totalMatches = cMat + oMat + tMat;

  const cRuns = Number(p.careerRuns) || 0;
  const oRuns = Number(p.odiRuns) || 0;
  const tRuns = Number(p.testRuns) || 0;
  const totalRuns = cRuns + oRuns + tRuns;

  const cBalls = Number(p.careerBallsFaced) || 0;
  const oBalls = Number(p.odiBallsFaced) || 0;
  const tBalls = Number(p.testBallsFaced) || 0;
  const totalBallsFaced = cBalls + oBalls + tBalls;

  const cWkts = Number(p.careerWickets) || 0;
  const oWkts = Number(p.odiWickets) || 0;
  const tWkts = Number(p.testWickets) || 0;
  const totalWickets = cWkts + oWkts + tWkts;

  // Estimate combined batting dismissals from format averages when not-outs aren't exposed
  const estDismissals = (runs, avgStr, inn) => {
    const avg = parseFloat(avgStr);
    if (avg > 0 && runs > 0) return runs / avg;
    return Number(inn) || 0;
  };
  const totalDismissals =
    estDismissals(cRuns, p.careerBattingAvg, p.careerInnings) +
    estDismissals(oRuns, p.odiBattingAvg, p.odiInnings) +
    estDismissals(tRuns, p.testBattingAvg, p.testInnings);

  const cBowlBalls = Number(p.careerBallsBowled) || parseOversToBalls(p.careerOversBowled);
  const oBowlBalls = parseOversToBalls(p.odiOversBowled);
  const tBowlBalls = parseOversToBalls(p.testOversBowled);
  const totalBowlBalls = cBowlBalls + oBowlBalls + tBowlBalls;

  const estRunsConceded = (wkts, avgStr, balls, econStr) => {
    const bAvg = parseFloat(avgStr);
    if (wkts > 0 && bAvg > 0) return wkts * bAvg;
    const econ = parseFloat(econStr);
    if (balls > 0 && econ > 0) return (balls / 6) * econ;
    return 0;
  };
  const totalRunsConceded =
    (p.careerRunsConceded != null ? Number(p.careerRunsConceded) : estRunsConceded(cWkts, p.careerBowlingAvg, cBowlBalls, p.careerEconomy)) +
    estRunsConceded(oWkts, p.odiBowlingAvg, oBowlBalls, p.odiEconomy) +
    estRunsConceded(tWkts, p.testBowlingAvg, tBowlBalls, p.testEconomy);

  const bestCandidates = [
    { w: Number(p.careerBestFiguresWickets) || 0, r: Number(p.careerBestFiguresRuns) || 999 },
    { w: Number(p.odiBestFiguresWickets) || 0, r: Number(p.odiBestFiguresRuns) || 999 },
    { w: Number(p.testBestFiguresWickets) || 0, r: Number(p.testBestFiguresRuns) || 999 },
  ].filter(b => b.w > 0 || b.r < 999);
  bestCandidates.sort((a, b) => (b.w - a.w) || (a.r - b.r));

  return {
    matches: totalMatches,
    runs: totalRuns,
    battingAvg: listFallback?.battingAvg || (totalDismissals > 0 ? (totalRuns / totalDismissals).toFixed(2) : "-"),
    strikeRate: listFallback?.strikeRate || (totalBallsFaced > 0 ? ((totalRuns / totalBallsFaced) * 100).toFixed(1) : "-"),
    hundreds: (Number(p.careerHundreds) || 0) + (Number(p.odiHundreds) || 0) + (Number(p.testHundreds) || 0),
    fifties: (Number(p.careerFifties) || 0) + (Number(p.odiFifties) || 0) + (Number(p.testFifties) || 0),
    highestScore: Math.max(Number(p.careerHighestScore) || 0, Number(p.odiHighestScore) || 0, Number(p.testHighestScore) || 0),
    wickets: totalWickets,
    bowlingAvg: listFallback?.bowlingAvg || (totalWickets > 0 ? (totalRunsConceded / totalWickets).toFixed(2) : "-"),
    economy: listFallback?.economy || (totalBowlBalls > 0 ? ((totalRunsConceded / totalBowlBalls) * 6).toFixed(2) : "-"),
    overs: formatCricketOvers(null, totalBowlBalls),
    bestBowling: bestCandidates.length > 0 ? `${bestCandidates[0].w}/${bestCandidates[0].r}` : "-"
  };
}

function getTierClass(ovr) {
  const n = Number(ovr) || 0;
  if (n >= 80) return "tier-elite";
  if (n >= 75) return "tier-gold";
  if (n >= 70) return "tier-silver";
  return "";
}

function renderMultiCompareMatrix() {
  const body = document.getElementById("multiCompareModalBody");
  if (!body) return;

  const players = state.multiCompareIds
    .map(id => {
      const cached = state.playerDossierCache[id];
      const p = cached?.player || state.playersListCache[id];
      return p ? { id, player: p, metrics: getPlayerFormatMetrics(id, state.multiCompareFormat) } : null;
    })
    .filter(Boolean);

  const showAddSlot = players.length < 4;
  const formatPills = [
    { key: "all", label: "All Formats" },
    { key: "short", label: "Short (T20/T10)" },
    { key: "odi", label: "ODI (50-Over)" },
    { key: "test", label: "Test Matches" }
  ];

  const toolbarHtml = `
    <div class="mc-toolbar">
      <div class="compare-format-pills">
        <span class="format-filter-lbl">Format:</span>
        ${formatPills.map(f => `
          <button type="button" class="format-pill ${state.multiCompareFormat === f.key ? "active" : ""}" onclick="setMultiCompareFormat('${f.key}')">${f.label}</button>
        `).join("")}
      </div>
      <div class="mc-toolbar-right">
        <span class="mc-hint">${players.length}/4 players selected • Green highlights best in row</span>
        ${players.length > 0 ? `<button type="button" class="compare-dock-clear" onclick="clearMultiCompare()">Clear All</button>` : ""}
      </div>
    </div>
  `;

  if (players.length === 0) {
    body.innerHTML = `
      ${toolbarHtml}
      <div class="compare-placeholder-card" style="padding: 36px 20px;">
        <div class="placeholder-icon">⚖️</div>
        <div class="placeholder-title">Build Your 4-Player Comparison</div>
        <div class="placeholder-desc" style="margin-bottom: 18px;">
          Search and add up to 4 players below, or click <strong>+ Compare</strong> on any player card in Player Stats.
        </div>
        <div style="max-width: 360px; margin: 0 auto 18px; position: relative;">
          <input type="text" id="mcAddSearchInput" class="mc-add-search-input" style="padding: 11px 14px; font-size: 13px;" placeholder="Search player to add (e.g. Matthew Botha, Tanay Jain)..." autocomplete="off">
          <div id="mcAddDropdown" class="autocomplete-dropdown hidden"></div>
        </div>
        <div class="compare-quick-picks" style="justify-content: center;">
          <span class="quick-pick-lbl">Quick Add Stars:</span>
          <button type="button" class="quick-pick-btn" onclick="addPlayerByNameToMultiCompare('Matthew Botha')">+ Matthew Botha</button>
          <button type="button" class="quick-pick-btn" onclick="addPlayerByNameToMultiCompare('Tanay Jain')">+ Tanay Jain</button>
          <button type="button" class="quick-pick-btn" onclick="addPlayerByNameToMultiCompare('Ben Whitaker')">+ Ben Whitaker</button>
          <button type="button" class="quick-pick-btn" onclick="addPlayerByNameToMultiCompare('Qais Farahi')">+ Qais Farahi</button>
        </div>
      </div>
    `;
    initMultiCompareSearch();
    return;
  }

  const renderStatMatrixRow = (label, extractor, options = {}) => {
    const { higherIsBetter = true, showBar = true, decimals = 0, formatNum = true } = options;
    const rawValues = players.map(item => extractor(item));
    const numValues = rawValues.map(v => {
      if (v === null || v === undefined || v === "-" || v === "") return NaN;
      const cleaned = String(v).replace(/[*]/g, "");
      const parsed = parseFloat(cleaned);
      return Number.isNaN(parsed) ? NaN : parsed;
    });

    const validNums = numValues.filter(n => !Number.isNaN(n) && (higherIsBetter || n > 0));
    let bestVal = null;
    if (validNums.length > 0) {
      bestVal = higherIsBetter ? Math.max(...validNums) : Math.min(...validNums);
    }
    const maxForBar = validNums.length > 0 ? Math.max(...numValues.filter(n => !Number.isNaN(n)), 1) : 1;
    const allEqual = validNums.length <= 1 || validNums.every(n => n === bestVal);

    return `
      <tr>
        <th class="mc-sticky-col">${label}</th>
        ${players.map((item, idx) => {
          const raw = rawValues[idx];
          const num = numValues[idx];
          const isValid = !Number.isNaN(num) && (higherIsBetter || num > 0);
          const isBest = !allEqual && isValid && bestVal !== null && num === bestVal;
          const display = (raw === null || raw === undefined || raw === "")
            ? "-"
            : (typeof raw === "number" && formatNum ? raw.toLocaleString() : escapeHtml(String(raw)));

          let deltaHtml = "";
          if (!allEqual && isValid && bestVal !== null && !isBest) {
            const diff = num - bestVal;
            const formattedDiff = decimals > 0 ? diff.toFixed(decimals) : Math.round(diff);
            deltaHtml = `<span class="mc-delta-badge">${diff > 0 ? `+${formattedDiff}` : formattedDiff}</span>`;
          }

          let barPct = 0;
          if (showBar && isValid && maxForBar > 0) {
            if (higherIsBetter) {
              barPct = Math.min(100, Math.max(4, (num / maxForBar) * 100));
            } else {
              barPct = Math.min(100, Math.max(8, (bestVal / num) * 100));
            }
          }

          return `
            <td class="mc-cell ${isBest ? "is-best" : ""}">
              <div class="mc-cell-val-row">
                <span>${display}</span>
                ${isBest ? '<span class="mc-best-badge">BEST</span>' : deltaHtml}
              </div>
              ${showBar && isValid ? `
                <div class="mc-bar-track">
                  <div class="mc-bar-fill" style="width: ${barPct}%;"></div>
                </div>
              ` : ""}
            </td>
          `;
        }).join("")}
        ${showAddSlot ? `<td class="mc-cell" style="color: var(--text-muted); font-size: 11px;">—</td>` : ""}
      </tr>
    `;
  };

  const colSpanTotal = players.length + 1 + (showAddSlot ? 1 : 0);

  body.innerHTML = `
    ${toolbarHtml}
    <div class="mc-grid-scroll">
      <table class="mc-matrix">
        <colgroup>
          <col style="width: 165px;">
          ${players.map(() => `<col style="min-width: 185px;">`).join("")}
          ${showAddSlot ? `<col style="min-width: 185px;">` : ""}
        </colgroup>
        <thead>
          <tr>
            <th class="mc-sticky-col mc-header-corner">Attribute / Stat</th>
            ${players.map(({ id, player }) => `
              <th class="mc-player-col-th">
                <div class="mc-player-card-head ${getTierClass(player.overallRating)}">
                  <div class="mc-card-top-row">
                    <div class="mc-ovr-shield">
                      <span class="ovr-val">${player.overallRating}</span>
                      <span class="ovr-tag">OVR</span>
                    </div>
                    <button type="button" class="mc-remove-btn" onclick="removeFromMultiCompare(${id})" title="Remove from comparison">&times;</button>
                  </div>
                  <div class="mc-player-name" onclick="closeModal('multiCompareModal'); openPlayerModal(${id});">${escapeHtml(player.name)}</div>
                  <div class="mc-player-meta">
                    ${escapeHtml(player.country || player.nationality)} • Age ${player.age}<br>
                    ${escapeHtml((player.archetype || "").replace(/_/g, " ").toUpperCase())}
                  </div>
                </div>
              </th>
            `).join("")}
            ${showAddSlot ? `
              <th class="mc-player-col-th">
                <div class="mc-add-slot">
                  <div class="mc-add-title">+ Add Player (${players.length}/4)</div>
                  <div class="mc-add-search-wrap">
                    <input type="text" id="mcAddSearchInput" class="mc-add-search-input" placeholder="Search player..." autocomplete="off">
                    <div id="mcAddDropdown" class="autocomplete-dropdown hidden"></div>
                  </div>
                </div>
              </th>
            ` : ""}
          </tr>
        </thead>
        <tbody>
          <tr class="mc-section-row"><td class="mc-sticky-col">Core Ratings</td><td colspan="${colSpanTotal - 1}"></td></tr>
          ${renderStatMatrixRow("Overall Rating", x => x.player.overallRating)}
          ${renderStatMatrixRow("Batting Rating", x => x.player.battingRating)}
          ${renderStatMatrixRow("Bowling Rating", x => x.player.bowlingRating)}
          ${renderStatMatrixRow("Fielding Rating", x => x.player.fieldingRating)}
          ${renderStatMatrixRow("Captaincy Rating", x => x.player.captaincyRating)}

          <tr class="mc-section-row"><td class="mc-sticky-col">Batting Stats</td><td colspan="${colSpanTotal - 1}"></td></tr>
          ${renderStatMatrixRow("Matches", x => x.metrics.matches)}
          ${renderStatMatrixRow("Runs", x => x.metrics.runs)}
          ${renderStatMatrixRow("Batting Avg", x => x.metrics.battingAvg, { decimals: 2 })}
          ${renderStatMatrixRow("Strike Rate", x => x.metrics.strikeRate, { decimals: 1 })}
          ${renderStatMatrixRow("Hundreds (100s)", x => x.metrics.hundreds)}
          ${renderStatMatrixRow("Fifties (50s)", x => x.metrics.fifties)}
          ${renderStatMatrixRow("Highest Score", x => x.metrics.highestScore)}

          <tr class="mc-section-row"><td class="mc-sticky-col">Bowling Stats</td><td colspan="${colSpanTotal - 1}"></td></tr>
          ${renderStatMatrixRow("Wickets", x => x.metrics.wickets)}
          ${renderStatMatrixRow("Bowling Avg", x => x.metrics.bowlingAvg, { higherIsBetter: false, decimals: 2 })}
          ${renderStatMatrixRow("Economy", x => x.metrics.economy, { higherIsBetter: false, decimals: 2 })}
          ${renderStatMatrixRow("Overs Bowled", x => x.metrics.overs, { showBar: false, formatNum: false })}
          ${renderStatMatrixRow("Best Bowling", x => x.metrics.bestBowling, { showBar: false, formatNum: false })}

          <tr class="mc-section-row"><td class="mc-sticky-col">Traits &amp; Style</td><td colspan="${colSpanTotal - 1}"></td></tr>
          <tr>
            <th class="mc-sticky-col">Bat / Bowl Hand</th>
            ${players.map(({ player }) => `
              <td class="mc-cell" style="font-family: var(--font-body); font-size: 11.5px; color: var(--text-secondary);">
                ${escapeHtml((player.battingStyle || "-").replace(/_/g, " "))}<br>
                ${escapeHtml((player.bowlingStyle || "-").replace(/_/g, " "))}
              </td>
            `).join("")}
            ${showAddSlot ? `<td class="mc-cell">—</td>` : ""}
          </tr>
          <tr>
            <th class="mc-sticky-col">Active Traits</th>
            ${players.map(({ player }) => {
              const traits = Object.entries(player.traits || {}).filter(([_, v]) => Boolean(v)).map(([k]) => k);
              return `
                <td class="mc-traits-cell">
                  <div class="mc-traits-list">
                    ${traits.length > 0 ? traits.map(k => formatTraitChip(k)).join("") : '<span class="trait-chip-none">No special traits</span>'}
                  </div>
                </td>
              `;
            }).join("")}
            ${showAddSlot ? `<td class="mc-cell">—</td>` : ""}
          </tr>
        </tbody>
      </table>
    </div>
  `;

  initMultiCompareSearch();
}

function initMultiCompareSearch() {
  const input = document.getElementById("mcAddSearchInput");
  const dropdown = document.getElementById("mcAddDropdown");
  if (!input || !dropdown) return;

  let timer;
  input.addEventListener("input", (e) => {
    clearTimeout(timer);
    const q = e.target.value.trim();
    if (q.length < 2) {
      dropdown.classList.add("hidden");
      dropdown.innerHTML = "";
      return;
    }

    timer = setTimeout(async () => {
      try {
        const res = await apiFetch(`/api/players?search=${encodeURIComponent(q)}&limit=6`);
        const data = await res.json();
        if (data.success && data.players && data.players.length > 0) {
          dropdown.innerHTML = data.players.map(p => {
            state.playersListCache[p.id] = p;
            const already = state.multiCompareIds.includes(Number(p.id));
            return `
              <div class="autocomplete-item" onclick="addPlayerIdToMultiCompare(${p.id})">
                <span class="item-name">${escapeHtml(p.name)}</span>
                <span class="item-meta">${escapeHtml(p.country)} • ${p.overallRating} OVR ${already ? "✓" : ""}</span>
              </div>
            `;
          }).join("");
          dropdown.classList.remove("hidden");
        } else {
          dropdown.innerHTML = `<div style="padding: 10px 12px; font-size: 12px; color: var(--text-muted);">No matching players</div>`;
          dropdown.classList.remove("hidden");
        }
      } catch {
        dropdown.classList.add("hidden");
      }
    }, 220);
  });
}

async function addPlayerIdToMultiCompare(playerId) {
  const id = Number(playerId);
  if (!id) return;
  if (state.multiCompareIds.includes(id)) {
    showToast("Player is already in comparison.");
    return;
  }
  if (state.multiCompareIds.length >= 4) {
    showToast("Maximum 4 players can be compared side-by-side.");
    return;
  }
  state.multiCompareIds.push(id);
  renderCompareDock();
  syncPlayerCardCompareButtons();
  await ensurePlayersDossierLoaded([id]);
  renderMultiCompareMatrix();
}

async function addPlayerByNameToMultiCompare(name) {
  try {
    const res = await apiFetch(`/api/players?search=${encodeURIComponent(name)}&limit=1`);
    const data = await res.json();
    if (data.success && data.players && data.players.length > 0) {
      const p = data.players[0];
      state.playersListCache[p.id] = p;
      await addPlayerIdToMultiCompare(p.id);
    }
  } catch (err) {
    showToast("Could not add player right now.");
  }
}


// -----------------------------------------------------------------------------
// Footer Today's Visits Counter & Visitor Statistics Popup
// -----------------------------------------------------------------------------
function getOrCreateVisitorId() {
  try {
    let id = localStorage.getItem("vc_visitor_id");
    if (!id) {
      id = (typeof crypto !== "undefined" && crypto.randomUUID)
        ? crypto.randomUUID()
        : `vc_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
      localStorage.setItem("vc_visitor_id", id);
    }
    return id;
  } catch {
    return "";
  }
}

async function recordAndLoadDailyVisit() {
  const footEl = document.getElementById("footTodayVisits");
  try {
    let alreadyRecorded = false;
    try {
      alreadyRecorded = sessionStorage.getItem("vc_visit_recorded") === "1";
    } catch {}

    if (!alreadyRecorded) {
      const visitorId = getOrCreateVisitorId();
      const res = await apiFetch("/api/analytics/visit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ visitorId }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.success) {
          try { sessionStorage.setItem("vc_visit_recorded", "1"); } catch {}
          if (footEl && data.todayVisits != null) {
            footEl.textContent = Number(data.todayVisits).toLocaleString();
          }
          return;
        }
      }
    }

    const summaryRes = await apiFetch("/api/analytics/visitors");
    if (summaryRes.ok) {
      const summary = await summaryRes.json();
      if (summary.success && footEl && summary.today) {
        footEl.textContent = Number(summary.today.visits || 0).toLocaleString();
      }
    }
  } catch (err) {
    console.debug("Daily visit counter:", err);
  }
}

async function openVisitorsModal() {
  const modal = document.getElementById("visitorsModal");
  const body = document.getElementById("visitorsModalBody");
  if (!modal || !body) return;

  modal.classList.remove("hidden");
  body.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>Loading daily &amp; monthly visit stats...</p></div>`;

  try {
    const res = await apiFetch("/api/analytics/visitors", { signal: AbortSignal.timeout(8000) });
    const data = await res.json();

    if (!data.success) {
      body.innerHTML = `
        <div class="compare-placeholder-card" style="padding: 32px 20px;">
          <div class="placeholder-icon">📈</div>
          <div class="placeholder-title">Visitor Analytics Unavailable</div>
          <div class="placeholder-desc">
            ${escapeHtml(data.error || "Live PostgreSQL database connection is required to record and display daily visits.")}
          </div>
        </div>
      `;
      return;
    }

    const footEl = document.getElementById("footTodayVisits");
    if (footEl && data.today) {
      footEl.textContent = Number(data.today.visits || 0).toLocaleString();
    }

    renderVisitorsModalContent(data);
  } catch (err) {
    body.innerHTML = `
      <div class="compare-placeholder-card" style="padding: 32px 20px;">
        <div class="placeholder-icon">⚠️</div>
        <div class="placeholder-title">Could Not Load Visit Statistics</div>
        <div class="placeholder-desc">${escapeHtml(err.message || "Network error while fetching analytics.")}</div>
      </div>
    `;
  }
}

function renderVisitorsModalContent(data) {
  const body = document.getElementById("visitorsModalBody");
  if (!body) return;

  const today = data.today || { visits: 0, uniqueVisitors: 0 };
  const last7 = data.last7Days || { totalVisits: 0, totalUniqueVisitors: 0, days: [] };
  const last3 = data.last3Months || { totalVisits: 0, totalUniqueVisitors: 0, months: [] };

  const maxDayVisits = Math.max(1, ...(last7.days || []).map(d => Number(d.visits) || 0));
  const maxMonthVisits = Math.max(1, ...(last3.months || []).map(m => Number(m.visits) || 0));

  body.innerHTML = `
    <div class="visitors-summary-grid">
      <div class="visitors-kpi-card today">
        <span class="visitors-kpi-label">Today's Visits</span>
        <span class="visitors-kpi-val">${Number(today.visits || 0).toLocaleString()}</span>
        <span class="visitors-kpi-sub">${Number(today.uniqueVisitors || 0).toLocaleString()} unique visitors</span>
      </div>
      <div class="visitors-kpi-card">
        <span class="visitors-kpi-label">Last 7 Days</span>
        <span class="visitors-kpi-val" style="color: var(--accent-cyan);">${Number(last7.totalVisits || 0).toLocaleString()}</span>
        <span class="visitors-kpi-sub">${Number(last7.totalUniqueVisitors || 0).toLocaleString()} unique daily visitors</span>
      </div>
      <div class="visitors-kpi-card">
        <span class="visitors-kpi-label">Last 3 Months</span>
        <span class="visitors-kpi-val" style="color: var(--accent-green);">${Number(last3.totalVisits || 0).toLocaleString()}</span>
        <span class="visitors-kpi-sub">${Number(last3.totalUniqueVisitors || 0).toLocaleString()} unique daily sum</span>
      </div>
    </div>

    <div class="visitors-breakdown-grid">
      <div class="visitors-panel">
        <div class="visitors-panel-title">
          <span>📅 Last 7 Days Breakdown</span>
          <span class="visitors-panel-sub">${Number(last7.totalVisits || 0).toLocaleString()} total</span>
        </div>
        <div class="visitors-bar-list">
          ${(last7.days || []).slice().reverse().map(d => {
            const pct = Math.min(100, Math.round(((Number(d.visits) || 0) / maxDayVisits) * 100));
            return `
              <div class="visitors-bar-row">
                <div class="visitors-bar-top">
                  <span class="visitors-bar-date">${escapeHtml(d.label)} <span style="color: var(--text-muted); font-size: 11px;">(${escapeHtml(d.date)})</span></span>
                  <span class="visitors-bar-counts">${Number(d.visits || 0).toLocaleString()} <span class="visitors-bar-unique">(${Number(d.uniqueVisitors || 0)} uniq)</span></span>
                </div>
                <div class="visitors-bar-track">
                  <div class="visitors-bar-fill" style="width: ${d.visits > 0 ? Math.max(4, pct) : 0}%;"></div>
                </div>
              </div>
            `;
          }).join("")}
        </div>
      </div>

      <div class="visitors-panel">
        <div class="visitors-panel-title">
          <span>🗓️ Last 3 Months</span>
          <span class="visitors-panel-sub">${Number(last3.totalVisits || 0).toLocaleString()} total</span>
        </div>
        <div class="visitors-bar-list">
          ${(last3.months || []).slice().reverse().map(m => {
            const pct = Math.min(100, Math.round(((Number(m.visits) || 0) / maxMonthVisits) * 100));
            return `
              <div class="visitors-bar-row">
                <div class="visitors-bar-top">
                  <span class="visitors-bar-date">${escapeHtml(m.label)}</span>
                  <span class="visitors-bar-counts">${Number(m.visits || 0).toLocaleString()} <span class="visitors-bar-unique">(${Number(m.uniqueVisitors || 0)} uniq)</span></span>
                </div>
                <div class="visitors-bar-track">
                  <div class="visitors-bar-fill" style="width: ${m.visits > 0 ? Math.max(4, pct) : 0}%;"></div>
                </div>
              </div>
            `;
          }).join("")}
        </div>
      </div>
    </div>

    <div class="visitors-footnote">
      Counts are recorded per browser session in UTC and stored persistently in PostgreSQL.
    </div>
  `;
}

// -----------------------------------------------------------------------------
// Web Hub: Hot Win Streaks, Quest Leaders & Classic Thrillers Vault
// -----------------------------------------------------------------------------
async function loadHubHighlights() {
  try {
    const res = await apiFetch("/api/hub");
    if (!res.ok) return;
    const data = await res.json();
    if (!data.success) return;

    const streaks = data.activeStreaks || [];
    const leaders = data.dailyLeaders || [];

    const strip = document.getElementById("hubHighlightsBar");
    if (strip) {
      strip.classList.remove("hidden");
      const streakHtml = streaks.length > 0
        ? streaks.slice(0, 3).map(b => `<span class="bounty-pill">🔥 ${escapeHtml(b.teamName)}: ${b.winStreak}W Streak</span>`).join("")
        : `<span class="bounty-pill muted">🏛️ ${data.classicsCount || 0} Classic Thrillers in Vault</span>`;
      strip.innerHTML = `
        <div class="hub-strip-left">
          <span class="hub-strip-tag">🔥 BOT HUB</span>
          <div class="hub-bounty-pills">${streakHtml}</div>
        </div>
        <div class="hub-strip-right">
          ${data.discordInviteUrl ? `<a href="${escapeHtml(data.discordInviteUrl)}" target="_blank" rel="noopener" class="hub-cta-btn">💬 Join Discord</a>` : ""}
          <button class="hub-cta-btn secondary" onclick="switchTab('classics')">🏛️ Open Hub & Classics</button>
        </div>
      `;
    }

    const linksEl = document.getElementById("hubActionLinks");
    if (linksEl) {
      linksEl.innerHTML = `
        ${data.discordInviteUrl ? `<a href="${escapeHtml(data.discordInviteUrl)}" target="_blank" rel="noopener" class="hub-cta-btn">💬 Join Official Server</a>` : ""}
        ${data.botInviteUrl ? `<a href="${escapeHtml(data.botInviteUrl)}" target="_blank" rel="noopener" class="hub-cta-btn secondary">🤖 Invite Bot</a>` : ""}
      `;
    }

    const gridEl = document.getElementById("hubGridContainer");
    if (gridEl) {
      gridEl.innerHTML = `
        <div class="hub-card">
          <div class="hub-card-head">
            <span>🔥 Hot Team Win Streaks</span>
            <span class="hub-chip crimson">Official Form</span>
          </div>
          <p class="hub-card-desc">Teams currently riding unbeaten official winning runs across leagues & internationals.</p>
          <div class="hub-list">
            ${streaks.length > 0 ? streaks.map(b => `
              <div class="hub-list-row">
                <span>🔥 <strong>${escapeHtml(b.teamName)}</strong></span>
                <span class="hub-reward-tag">${b.winStreak} straight wins</span>
              </div>
            `).join("") : `<div class="hub-empty">No 3+ match win streaks active right now. Win 3 straight official games to get featured!</div>`}
          </div>
        </div>

        <div class="hub-card">
          <div class="hub-card-head">
            <span>🎯 Top Daily Quest Streaks</span>
            <span class="hub-chip gold">/quests</span>
          </div>
          <p class="hub-card-desc">Run <code>/quests</code> in Discord to maintain check-in streaks and clear 3 daily quests for bonus coins.</p>
          <div class="hub-list">
            ${leaders.length > 0 ? leaders.map(l => `
              <div class="hub-list-row">
                <span>#${l.rank} <strong>${escapeHtml(l.tag)}</strong> · ${l.questsCompleted} quests</span>
                <span class="hub-reward-tag">🔥 ${l.streak}d streak</span>
              </div>
            `).join("") : `<div class="hub-empty">No streaks logged yet — run <code>/quests</code> in Discord to claim Day 1!</div>`}
          </div>
        </div>

        <div class="hub-card">
          <div class="hub-card-head">
            <span>🚀 New Player Quick-Start</span>
            <span class="hub-chip cyan">Play in Discord</span>
          </div>
          <p class="hub-card-desc">Jump straight in with these commands:</p>
          <div class="hub-list">
            <div class="hub-list-row"><code>/quests</code><span>Daily streak + 3 cricket quests</span></div>
            <div class="hub-list-row"><code>/friendly</code><span>11-round draft vs a friend</span></div>
            <div class="hub-list-row"><code>/guesstheplayer</code><span>Guess cricket stars from stats</span></div>
            <div class="hub-list-row"><code>/classics</code><span>Browse ${data.classicsCount || 0} Hall of Fame matches</span></div>
          </div>
        </div>
      `;
    }
  } catch (err) {
    console.debug("Web hub load:", err);
  }
}

async function loadClassicsVault() {
  const container = document.getElementById("classicsListContainer");
  if (!container) return;
  container.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>Loading Classic Thrillers...</p></div>`;

  try {
    const params = new URLSearchParams({ format: state.classicsFormat || "all" });
    if (state.classicsTeamQuery) params.set("team", state.classicsTeamQuery);
    const res = await apiFetch(`/api/classics?${params.toString()}`);
    const data = await res.json();
    if (!data.success) throw new Error(data.error || "Failed to load");

    const list = data.classics || [];
    if (list.length === 0) {
      container.innerHTML = `<div class="loading-state"><p>No classic matches matched your filters yet.</p></div>`;
      return;
    }

    container.innerHTML = list.map((c, idx) => {
      const cat = escapeHtml(String(c.category || "thriller").replace(/_/g, " ").toUpperCase());
      return `
        <div class="classic-card" onclick="openScorecardModal(${Number(c.matchId)})">
          <div class="classic-card-top">
            <span class="classic-rank">#${idx + 1} · ${escapeHtml((c.format || "").toUpperCase())}</span>
            <span class="classic-badge">${cat}</span>
          </div>
          <div class="classic-title">${escapeHtml(c.teamAName)} vs ${escapeHtml(c.teamBName)}</div>
          <div class="classic-scoreline">${escapeHtml(c.scoreline || "")}</div>
          <div class="classic-result">🏆 <strong>${escapeHtml(c.winnerName)}</strong> won by ${escapeHtml(c.margin)}</div>
          <div class="classic-footer">
            <span>⭐ Hero: <strong>${escapeHtml(c.heroName)}</strong></span>
            <span class="channel-indicator">Scorecard ➔</span>
          </div>
        </div>
      `;
    }).join("");
  } catch (err) {
    container.innerHTML = `<div class="loading-state"><p>Error loading classics: ${escapeHtml(err.message)}</p></div>`;
  }
}

function filterClassicsFormat(fmt, btnEl) {
  state.classicsFormat = fmt;
  if (btnEl && btnEl.parentElement) {
    btnEl.parentElement.querySelectorAll(".filter-pill").forEach(b => b.classList.remove("active"));
    btnEl.classList.add("active");
  }
  loadClassicsVault();
}

function filterClassicsTeam(val) {
  state.classicsTeamQuery = val.trim();
  clearTimeout(state._classicsDebounce);
  state._classicsDebounce = setTimeout(() => loadClassicsVault(), 300);
}
