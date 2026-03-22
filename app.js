const state = {
  teams: [],
  tiebreakers: [
    { id: "buchholz", label: "Buchholz", enabled: true },
    { id: "gamediff", label: "Game differential", enabled: true },
    { id: "head2head", label: "Head-to-head", enabled: true },
  ],
  results: new Map(),
};

const MAX_TEAMS = 16;
const ROUNDS = 5;
const MAX_WINS = 3;

const byesCache = [];

const $teamsList = document.getElementById("teams-list");
const $tiebreakersList = document.getElementById("tiebreakers-list");
const $boxBracket = document.getElementById("bracket-box");
const $addTeam = document.getElementById("add-team");
const $themeToggle = document.getElementById("theme-toggle");
const $standingsBody = document.getElementById("standings-body");
const $tabButtons = document.querySelectorAll(".tab-btn");

const createId = () =>
  `t_${Math.random().toString(36).slice(2, 8)}_${Date.now().toString(36)}`;

const isBye = (team) => team && team.isBye;
const isPlaceholder = (team) => team && team.isPlaceholder;
const getSeed = (team) =>
  typeof team.seed === "number" && Number.isFinite(team.seed)
    ? team.seed
    : Number.MAX_SAFE_INTEGER;

const isBuchholzEnabled = () =>
  state.tiebreakers.some(
    (rule) => rule.id === "buchholz" && rule.enabled
  );

const ensureDefaultTeams = () => {
  if (state.teams.length > 0) return;
  for (let i = 1; i <= MAX_TEAMS; i += 1) {
    state.teams.push({ id: createId(), name: `Team ${i}`, seed: i });
  }
};

const ensureSeeds = () => {
  let nextSeed =
    state.teams.reduce((max, team) => Math.max(max, getSeed(team)), 0) + 1;
  state.teams.forEach((team, index) => {
    if (typeof team.seed !== "number" || !Number.isFinite(team.seed)) {
      team.seed = nextSeed;
      nextSeed += 1;
    }
    if (!team.name) {
      team.name = `Team ${index + 1}`;
    }
  });
};

const getBracketTeams = () => {
  const teams = state.teams.map((team) => ({ ...team }));
  const neededByes = Math.max(0, MAX_TEAMS - teams.length);
  for (let i = 0; i < neededByes; i += 1) {
    if (!byesCache[i]) {
      byesCache[i] = { id: `bye_${i}`, name: "BYE", isBye: true };
    }
    teams.push(byesCache[i]);
  }
  return teams;
};

const getBaseTeams = () => state.teams.map((team) => ({ ...team }));

const getSingleBye = () => {
  if (!byesCache[0]) {
    byesCache[0] = { id: "bye_0", name: "BYE", isBye: true };
  }
  return byesCache[0];
};

const getDesiredMatchCount = (round, maxMatches) => {
  if (round === 4) return Math.min(6, maxMatches);
  if (round === 5) return Math.min(3, maxMatches);
  return maxMatches;
};

const matchKey = (round, aId, bId) => {
  const [first, second] = [aId, bId].sort();
  return `${round}|${first}|${second}`;
};

const getMatchScores = (round, aId, bId) => {
  const key = matchKey(round, aId, bId);
  const entry = state.results.get(key);
  if (!entry) return { aScore: "", bScore: "" };
  return {
    aScore: entry.scores[aId] ?? "",
    bScore: entry.scores[bId] ?? "",
  };
};

const normalizeScore = (value) => {
  if (value === "" || value === null || value === undefined) return "";
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return "";
  return Math.max(0, Math.min(MAX_WINS, Math.round(parsed)));
};

const isValidBo5Score = (scoreA, scoreB) => {
  if (scoreA === "" || scoreB === "") return false;
  if (scoreA === scoreB) return false;
  if (scoreA > MAX_WINS || scoreB > MAX_WINS) return false;
  return scoreA === MAX_WINS || scoreB === MAX_WINS;
};

const setMatchScore = (round, aId, bId, teamId, value) => {
  const key = matchKey(round, aId, bId);
  const entry = state.results.get(key) || { scores: {} };
  const normalized = normalizeScore(value);
  if (normalized === "") {
    delete entry.scores[teamId];
  } else {
    entry.scores[teamId] = normalized;
  }
  state.results.set(key, entry);
};

const normalizePairKey = (aId, bId) => {
  const [first, second] = [aId, bId].sort();
  return `${first}|${second}`;
};

const buildPlayedPairsSet = (rounds) => {
  const playedPairs = new Set();
  rounds.forEach((round) => {
    if (!round.completed) return;
    round.matches.forEach((match) => {
      const { teamA, teamB, scoreA, scoreB } = match;
      if (isBye(teamA) || isBye(teamB)) return;
      if (isPlaceholder(teamA) || isPlaceholder(teamB)) return;
      if (!isValidBo5Score(scoreA, scoreB)) return;
      playedPairs.add(normalizePairKey(teamA.id, teamB.id));
    });
  });
  return playedPairs;
};

const computeStandings = (teams, rounds) => {
  const stats = new Map();
  teams.forEach((team) => {
    stats.set(team.id, {
      team,
      points: 0,
      gameDiff: 0,
      wins: 0,
      losses: 0,
      draws: 0,
      opponents: [],
      headToHead: new Map(),
    });
  });

  rounds.forEach((round) => {
    round.matches.forEach((match) => {
      const { teamA, teamB, scoreA, scoreB } = match;
      if (isBye(teamA) || isBye(teamB)) {
        const winner = isBye(teamA) ? teamB : teamA;
        if (isBye(winner)) return;
        const winnerStats = stats.get(winner.id);
        winnerStats.points += 1;
        winnerStats.wins += 1;
        winnerStats.headToHead.set(
          isBye(teamA) ? teamA.id : teamB.id,
          1
        );
        return;
      }

      if (isPlaceholder(teamA) || isPlaceholder(teamB)) return;
      if (!isValidBo5Score(scoreA, scoreB)) return;
      const aStats = stats.get(teamA.id);
      const bStats = stats.get(teamB.id);
      aStats.opponents.push(teamB.id);
      bStats.opponents.push(teamA.id);
      aStats.gameDiff += scoreA - scoreB;
      bStats.gameDiff += scoreB - scoreA;

      if (scoreA > scoreB) {
        aStats.points += 1;
        aStats.wins += 1;
        bStats.losses += 1;
        aStats.headToHead.set(teamB.id, 1);
        bStats.headToHead.set(teamA.id, 0);
      } else if (scoreB > scoreA) {
        bStats.points += 1;
        bStats.wins += 1;
        aStats.losses += 1;
        bStats.headToHead.set(teamA.id, 1);
        aStats.headToHead.set(teamB.id, 0);
      } else {
        aStats.points += 0.5;
        bStats.points += 0.5;
        aStats.draws += 1;
        bStats.draws += 1;
        aStats.headToHead.set(teamB.id, 0.5);
        bStats.headToHead.set(teamA.id, 0.5);
      }
    });
  });

  stats.forEach((value) => {
    value.buchholz = value.opponents.reduce((sum, oppId) => {
      const opp = stats.get(oppId);
      if (!opp) return sum;
      const oppBuchholz = opp.wins - opp.losses;
      return sum + oppBuchholz;
    }, 0);
  });

  return stats;
};

const addByeToStats = (stats, byeTeam) => {
  if (stats.has(byeTeam.id)) return;
  stats.set(byeTeam.id, {
    team: byeTeam,
    points: 0,
    gameDiff: 0,
    wins: 0,
    losses: 0,
    draws: 0,
    opponents: [],
    headToHead: new Map(),
    buchholz: 0,
  });
};

const compareTeams = (aId, bId, stats) => {
  const a = stats.get(aId);
  const b = stats.get(bId);
  if (isBye(a.team) && !isBye(b.team)) return 1;
  if (!isBye(a.team) && isBye(b.team)) return -1;
  if (isBye(a.team) && isBye(b.team)) return 0;

  if (a.wins !== b.wins) return b.wins - a.wins;
  if (a.losses !== b.losses) return a.losses - b.losses;

  for (const rule of state.tiebreakers) {
    if (!rule.enabled) continue;
    if (rule.id === "head2head") {
      const aVsB = a.headToHead.get(bId);
      if (aVsB !== undefined && aVsB !== b.headToHead.get(aId)) {
        return b.headToHead.get(aId) - aVsB;
      }
    }
    if (rule.id === "buchholz") {
      if (a.buchholz !== b.buchholz) return b.buchholz - a.buchholz;
    }
    if (rule.id === "gamediff") {
      if (a.gameDiff !== b.gameDiff) return b.gameDiff - a.gameDiff;
    }
  }

  if (getSeed(a.team) !== getSeed(b.team)) {
    return getSeed(a.team) - getSeed(b.team);
  }

  return a.team.name.localeCompare(b.team.name);
};

const getTeamRecord = (teamId, stats) =>
  stats.get(teamId) || { wins: 0, losses: 0, draws: 0 };

const createPairingScore = (overrides = {}) => ({
  rematches: 0,
  recordGap: 0,
  rankSpread: 0,
  ...overrides,
});

const addPairingScores = (left, right) =>
  createPairingScore({
    rematches: left.rematches + right.rematches,
    recordGap: left.recordGap + right.recordGap,
    rankSpread: left.rankSpread + right.rankSpread,
  });

const comparePairingScores = (left, right) => {
  if (left.rematches !== right.rematches) {
    return left.rematches - right.rematches;
  }
  if (left.recordGap !== right.recordGap) {
    return left.recordGap - right.recordGap;
  }
  if (left.rankSpread !== right.rankSpread) {
    return left.rankSpread - right.rankSpread;
  }
  return 0;
};

const getPairingCost = (teamA, teamB, stats, playedPairs, teamIndices) => {
  const rankSpread = Math.abs(teamIndices.get(teamA.id) - teamIndices.get(teamB.id));

  if (isBye(teamA) || isBye(teamB)) {
    return createPairingScore({ rankSpread });
  }

  const recordA = getTeamRecord(teamA.id, stats);
  const recordB = getTeamRecord(teamB.id, stats);
  return createPairingScore({
    rematches: playedPairs.has(normalizePairKey(teamA.id, teamB.id)) ? 1 : 0,
    recordGap:
      Math.abs(recordA.wins - recordB.wins) +
      Math.abs(recordA.losses - recordB.losses) +
      Math.abs(recordA.draws - recordB.draws),
    rankSpread,
  });
};

const getPairingWarningMessage = (rematchCount) =>
  `Pairing warning (FORCED_REMATCH): ${rematchCount} rematch${
    rematchCount === 1 ? " is" : "es are"
  } unavoidable with the current results.`;

const getPairingErrorMessage = (reason) => {
  if (reason === "uneven_team_count" || reason === "uneven_group_count") {
    return "Pairing error (UNEVEN_GROUP): an unmatched team is left over after Swiss pairing.";
  }
  if (reason === "pairing_search_failed") {
    return "Pairing error (PAIRING_SEARCH_FAILED): an optimal Swiss pairing could not be constructed.";
  }
  return "Pairing error (PAIRING_FAILED): Swiss pairing could not be constructed.";
};

const pairSwissTeams = (teams, stats, rounds) => {
  const ordered = [...teams].sort((a, b) => compareTeams(a.id, b.id, stats));
  if (ordered.length % 2 === 1) {
    return {
      ok: false,
      pairings: [],
      reason: "uneven_team_count",
      errorMessage: getPairingErrorMessage("uneven_team_count"),
    };
  }

  const playedPairs = buildPlayedPairsSet(rounds);
  const teamIndices = new Map(
    ordered.map((team, index) => [team.id, index])
  );
  const fullMask = (1 << ordered.length) - 1;
  const memo = new Map();

  const search = (usedMask) => {
    if (usedMask === fullMask) {
      return { score: createPairingScore(), pairings: [] };
    }
    if (memo.has(usedMask)) {
      return memo.get(usedMask);
    }

    let firstIndex = 0;
    while (usedMask & (1 << firstIndex)) {
      firstIndex += 1;
    }

    let bestResult = null;
    for (let secondIndex = firstIndex + 1; secondIndex < ordered.length; secondIndex += 1) {
      if (usedMask & (1 << secondIndex)) continue;

      const pairing = {
        teamA: ordered[firstIndex],
        teamB: ordered[secondIndex],
      };
      const pairScore = getPairingCost(
        pairing.teamA,
        pairing.teamB,
        stats,
        playedPairs,
        teamIndices
      );
      const nextMask = usedMask | (1 << firstIndex) | (1 << secondIndex);
      const nextResult = search(nextMask);
      if (!nextResult) continue;

      const totalScore = addPairingScores(pairScore, nextResult.score);
      const candidate = {
        score: totalScore,
        pairings: [pairing, ...nextResult.pairings],
      };
      if (
        !bestResult ||
        comparePairingScores(candidate.score, bestResult.score) < 0
      ) {
        bestResult = candidate;
      }
    }

    memo.set(usedMask, bestResult);
    return bestResult;
  };

  const result = search(0);
  if (!result) {
    return {
      ok: false,
      pairings: [],
      reason: "pairing_search_failed",
      errorMessage: getPairingErrorMessage("pairing_search_failed"),
    };
  }

  return {
    ok: true,
    pairings: result.pairings,
    warningMessage:
      result.score.rematches > 0
        ? getPairingWarningMessage(result.score.rematches)
        : "",
  };
};

const isMatchComplete = (match) => {
  const { teamA, teamB, scoreA, scoreB } = match;
  if (isBye(teamA) || isBye(teamB)) return true;
  if (isPlaceholder(teamA) || isPlaceholder(teamB)) return false;
  return isValidBo5Score(scoreA, scoreB);
};

const createPlaceholderMatches = (roundNumber, matchCount = MAX_TEAMS / 2) =>
  Array.from({ length: matchCount }, (_, index) => ({
    teamA: {
      id: `placeholder_${roundNumber}_${index}_a`,
      name: "TBD",
      isPlaceholder: true,
    },
    teamB: {
      id: `placeholder_${roundNumber}_${index}_b`,
      name: "TBD",
      isPlaceholder: true,
    },
    scoreA: "",
    scoreB: "",
  }));

const generateRounds = () => {
  const baseTeams = getBaseTeams();
  const rounds = [];
  let canPair = true;

  for (let round = 1; round <= ROUNDS; round += 1) {
    if (round === 1 && rounds.length === 0) {
      const ordered = [...baseTeams].sort(
        (a, b) => getSeed(a) - getSeed(b)
      );
      if (ordered.length % 2 === 1) {
        ordered.push(getSingleBye());
      }
      const matches = [];
      let pairingWarning = "";
      if (ordered.length === MAX_TEAMS && isBuchholzEnabled()) {
        for (let i = 0; i < MAX_TEAMS / 2; i += 1) {
          const teamA = ordered[i];
          const teamB = ordered[i + MAX_TEAMS / 2];
          const { aScore, bScore } = getMatchScores(
            round,
            teamA.id,
            teamB.id
          );
          matches.push({ teamA, teamB, scoreA: aScore, scoreB: bScore });
        }
      } else if (ordered.length === MAX_TEAMS) {
        for (let i = 0; i < MAX_TEAMS / 2; i += 1) {
          const teamA = ordered[i];
          const teamB = ordered[MAX_TEAMS - 1 - i];
          const { aScore, bScore } = getMatchScores(
            round,
            teamA.id,
            teamB.id
          );
          matches.push({ teamA, teamB, scoreA: aScore, scoreB: bScore });
        }
      } else {
        const stats = computeStandings(baseTeams, rounds);
        if (ordered.some(isBye)) {
          addByeToStats(stats, getSingleBye());
        }
        const pairingResult = pairSwissTeams(ordered, stats, rounds);
        if (!pairingResult.ok) {
          rounds.push({
            round,
            matches: createPlaceholderMatches(round, Math.floor(ordered.length / 2)),
            completed: false,
            locked: true,
            pairingError:
              pairingResult.errorMessage ||
              getPairingErrorMessage(pairingResult.reason),
          });
          canPair = false;
          continue;
        }
        pairingWarning = pairingResult.warningMessage || "";
        pairingResult.pairings.forEach((match) => {
          const { aScore, bScore } = getMatchScores(
            round,
            match.teamA.id,
            match.teamB.id
          );
          matches.push({ ...match, scoreA: aScore, scoreB: bScore });
        });
      }

      const completed = matches.every((match) => isMatchComplete(match));
      rounds.push({
        round,
        matches,
        completed,
        locked: false,
        pairingWarning,
      });
      if (!completed) {
        canPair = false;
      }
      continue;
    }

    if (!canPair) {
      const stats = computeStandings(baseTeams, rounds);
      const activeTeams = baseTeams.filter((team) => {
        const record = stats.get(team.id);
        if (!record) return false;
        return record.wins < 3 && record.losses < 3;
      });
      const matchCount = getDesiredMatchCount(
        round,
        Math.floor(activeTeams.length / 2)
      );
      rounds.push({
        round,
        matches: createPlaceholderMatches(round, matchCount),
        completed: false,
        locked: true,
      });
      continue;
    }

    const stats = computeStandings(baseTeams, rounds);
    let activeTeams = baseTeams.filter((team) => {
      const record = stats.get(team.id);
      if (!record) return false;
      return record.wins < 3 && record.losses < 3;
    });
    const maxMatches = Math.floor(activeTeams.length / 2);
    const desiredMatches = getDesiredMatchCount(round, maxMatches);
    if (activeTeams.length > desiredMatches * 2) {
      activeTeams = [...activeTeams].sort((a, b) =>
        compareTeams(a.id, b.id, stats)
      );
      activeTeams = activeTeams.slice(0, desiredMatches * 2);
    }
    if (activeTeams.length % 2 === 1) {
      activeTeams.push(getSingleBye());
      addByeToStats(stats, getSingleBye());
    }
    const pairingResult = pairSwissTeams(activeTeams, stats, rounds);
    if (!pairingResult.ok) {
      rounds.push({
        round,
        matches: createPlaceholderMatches(round, desiredMatches),
        completed: false,
        locked: true,
        pairingError:
          pairingResult.errorMessage ||
          getPairingErrorMessage(pairingResult.reason),
      });
      canPair = false;
      continue;
    }
    const matches = pairingResult.pairings.map((match) => {
      const { aScore, bScore } = getMatchScores(
        round,
        match.teamA.id,
        match.teamB.id
      );
      return { ...match, scoreA: aScore, scoreB: bScore };
    });
    const completed = matches.every((match) => isMatchComplete(match));
    rounds.push({
      round,
      matches,
      completed,
      locked: false,
      pairingWarning: pairingResult.warningMessage || "",
    });
    if (!completed) {
      canPair = false;
    }
  }

  return rounds;
};

const renderTeams = () => {
  $teamsList.innerHTML = "";
  state.teams.forEach((team, index) => {
    const row = document.createElement("div");
    row.className = "team-row";

    const input = document.createElement("input");
    input.type = "text";
    input.value = team.name;
    input.addEventListener("input", (event) => {
      team.name = event.target.value || `Team ${index + 1}`;
      renderBrackets();
      renderStandings();
    });

    const remove = document.createElement("button");
    remove.className = "btn-ghost";
    remove.textContent = "Remove";
    remove.addEventListener("click", () => {
      state.teams = state.teams.filter((item) => item.id !== team.id);
      renderAll();
    });

    row.append(input, remove);
    $teamsList.appendChild(row);
  });
};

const renderTiebreakers = () => {
  $tiebreakersList.innerHTML = "";
  state.tiebreakers.forEach((rule, index) => {
    const row = document.createElement("div");
    row.className = "tiebreaker-row";

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = rule.enabled;
    checkbox.addEventListener("change", () => {
      rule.enabled = checkbox.checked;
      renderBrackets();
      renderStandings();
    });

    const label = document.createElement("span");
    label.textContent = rule.label;

    const controls = document.createElement("div");
    controls.className = "tiebreaker-controls";

    const up = document.createElement("button");
    up.className = "btn-ghost";
    up.innerHTML = "&#8593;";
    up.disabled = index === 0;
    up.addEventListener("click", () => {
      const updated = [...state.tiebreakers];
      [updated[index - 1], updated[index]] = [
        updated[index],
        updated[index - 1],
      ];
      state.tiebreakers = updated;
      renderAll();
    });

    const down = document.createElement("button");
    down.className = "btn-ghost";
    down.innerHTML = "&#8595;";
    down.disabled = index === state.tiebreakers.length - 1;
    down.addEventListener("click", () => {
      const updated = [...state.tiebreakers];
      [updated[index + 1], updated[index]] = [
        updated[index],
        updated[index + 1],
      ];
      state.tiebreakers = updated;
      renderAll();
    });

    controls.append(up, down);
    row.append(checkbox, label, controls);
    $tiebreakersList.appendChild(row);
  });
};

const renderBoxBracket = (rounds) => {
  if (!$boxBracket) return;
  $boxBracket.innerHTML = "";

  rounds.forEach((round) => {
    const roundEl = document.createElement("div");
    roundEl.className = "round";

    const title = document.createElement("h3");
    title.textContent = `Round ${round.round}`;
    roundEl.appendChild(title);

    const status = document.createElement("p");
    status.className = "round-status";
    if (round.pairingError) {
      status.textContent = round.pairingError;
    } else if (round.pairingWarning) {
      status.textContent = round.pairingWarning;
    } else if (round.locked) {
      status.textContent = `Complete Round ${round.round - 1} to unlock.`;
    } else if (!round.completed) {
      status.textContent = "Enter Bo5 scores to complete the round.";
    } else {
      status.textContent = "Round complete.";
    }
    roundEl.appendChild(status);

    round.matches.forEach((match) => {
      const matchEl = document.createElement("div");
      matchEl.className = "match";

      const meta = document.createElement("div");
      meta.className = "match-meta";
      meta.textContent = "Bo5";
      matchEl.appendChild(meta);

      const rowA = document.createElement("div");
      rowA.className = "match-row";
      const labelA = document.createElement("span");
      labelA.textContent = match.teamA.name;
      const scoreA = document.createElement("input");
      scoreA.type = "number";
      scoreA.min = "0";
      scoreA.max = `${MAX_WINS}`;
      scoreA.step = "1";
      scoreA.value = match.scoreA;
      scoreA.disabled =
        round.locked ||
        isBye(match.teamA) ||
        isBye(match.teamB) ||
        isPlaceholder(match.teamA) ||
        isPlaceholder(match.teamB);
      scoreA.addEventListener("input", (event) => {
        setMatchScore(
          round.round,
          match.teamA.id,
          match.teamB.id,
          match.teamA.id,
          event.target.value
        );
        renderBrackets();
        renderStandings();
      });

      rowA.append(labelA, scoreA);

      const rowB = document.createElement("div");
      rowB.className = "match-row";
      const labelB = document.createElement("span");
      labelB.textContent = match.teamB.name;
      const scoreB = document.createElement("input");
      scoreB.type = "number";
      scoreB.min = "0";
      scoreB.max = `${MAX_WINS}`;
      scoreB.step = "1";
      scoreB.value = match.scoreB;
      scoreB.disabled =
        round.locked ||
        isBye(match.teamA) ||
        isBye(match.teamB) ||
        isPlaceholder(match.teamA) ||
        isPlaceholder(match.teamB);
      scoreB.addEventListener("input", (event) => {
        setMatchScore(
          round.round,
          match.teamA.id,
          match.teamB.id,
          match.teamB.id,
          event.target.value
        );
        renderBrackets();
        renderStandings();
      });

      rowB.append(labelB, scoreB);
      matchEl.append(rowA, rowB);
      roundEl.appendChild(matchEl);
    });

    $boxBracket.appendChild(roundEl);
  });
};

const renderBrackets = () => {
  const rounds = generateRounds();
  renderBoxBracket(rounds);
};

const renderStandings = () => {
  if (!$standingsBody) return;
  const rounds = generateRounds();
  const teams = getBracketTeams().filter((team) => !isBye(team));
  const stats = computeStandings(teams, rounds);
  const ordered = [...teams].sort((a, b) => compareTeams(a.id, b.id, stats));
  $standingsBody.innerHTML = "";

  ordered.forEach((team) => {
    const stat = stats.get(team.id);
    if (!stat) return;
    const record =
      stat.draws > 0
        ? `${stat.wins}-${stat.losses}-${stat.draws}`
        : `${stat.wins}-${stat.losses}`;
    const row = document.createElement("div");
    row.className = "standings-row";
    row.innerHTML = `
      <span>${team.name}</span>
      <span>${record}</span>
      <span>${stat.buchholz.toFixed(0)}</span>
      <span>${stat.gameDiff}</span>
    `;
    $standingsBody.appendChild(row);
  });
};

const renderAll = () => {
  renderTeams();
  renderTiebreakers();
  renderBrackets();
  renderStandings();
};

$addTeam.addEventListener("click", () => {
  if (state.teams.length >= MAX_TEAMS) return;
  const nextSeed =
    state.teams.reduce((max, team) => Math.max(max, getSeed(team)), 0) + 1;
  state.teams.push({
    id: createId(),
    name: `Team ${state.teams.length + 1}`,
    seed: nextSeed,
  });
  renderAll();
});

ensureDefaultTeams();
ensureSeeds();
renderAll();

const applyTheme = (theme) => {
  document.body.dataset.theme = theme;
  if ($themeToggle) {
    $themeToggle.checked = theme === "dark";
  }
  try {
    localStorage.setItem("theme", theme);
  } catch (error) {
    // Ignore storage errors (private mode, blocked storage, etc.).
  }
};

const initTheme = () => {
  let savedTheme = null;
  try {
    savedTheme = localStorage.getItem("theme");
  } catch (error) {
    savedTheme = null;
  }
  const prefersDark =
    window.matchMedia &&
    window.matchMedia("(prefers-color-scheme: dark)").matches;
  applyTheme(savedTheme || (prefersDark ? "dark" : "light"));
};

if ($themeToggle) {
  $themeToggle.addEventListener("change", (event) => {
    applyTheme(event.target.checked ? "dark" : "light");
  });
}

initTheme();

if ($tabButtons.length > 0) {
  $tabButtons.forEach((button) => {
    button.addEventListener("click", () => {
      $tabButtons.forEach((btn) => btn.classList.remove("active"));
      button.classList.add("active");
      document.querySelectorAll(".tab-content").forEach((tab) => {
        tab.classList.remove("active");
      });
      const target = document.getElementById(`tab-${button.dataset.tab}`);
      if (target) target.classList.add("active");
    });
  });
}
