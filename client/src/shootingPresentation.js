// Les horaires suivent strictement le temps de course, même pour un passage
// très court à ×16. Une durée minimale retiendrait le tireur après son départ.
export function shootingAnimationDuration(seconds, speed = 1, rate = 2.5) {
  return Math.max(0, seconds) * 1000 / (rate * Math.max(1, speed || 1));
}

export function shootingTimeline(plan, simulationTime, now, speed = 1, rate = 2.5) {
  const scale = 1000 / (rate * Math.max(1, speed || 1));
  const elapsed = Math.max(0, simulationTime - plan.startT);
  const at = (offset) => now + (offset - elapsed) * scale;
  return {
    startedAt: at(0),
    fireAt: plan.shotsAt.map(at),
    completedAt: at(plan.shootDur),
    reloadWindows: (plan.reloadsAt || []).map((r) => ({ start: at(r.start), end: at(r.end) })),
  };
}

export function retimeShootingSession(session, now, previousSpeed, speed) {
  if (session.completedAt <= now || previousSpeed === speed) return session;
  const at = (time) => time <= now ? time : now + (time - now) * previousSpeed / speed;
  const completedAt = at(session.completedAt);
  return { ...session, fireAt: session.fireAt.map(at), completedAt,
    expiresAt: completedAt + (session.expiresAt - session.completedAt),
    reloadWindows: (session.reloadWindows || []).map((r) => ({ start: at(r.start), end: at(r.end) })) };
}

export function normalizeShotPlan(rawHits, rawShotsAt, shootDur, rawTargets) {
  const hits = Array.isArray(rawHits) && rawHits.length >= 5 ? rawHits.slice(0, 8).map((h) => h ? 1 : 0) : [1, 1, 1, 1, 1];
  const dur = Math.max(1, Number(shootDur) || 24);
  const fallback = hits.map((_, i) => (0.22 + 0.68 * i / Math.max(4, hits.length - 1)) * dur);
  const shotsAt = Array.isArray(rawShotsAt) && rawShotsAt.length >= hits.length
    ? rawShotsAt.slice(0, hits.length).map((x) => Math.max(0.1, Number(x) || 0)) : fallback;
  const targetHits = [0, 0, 0, 0, 0];
  const targets = hits.map((hit, i) => {
    const target = Number.isInteger(rawTargets?.[i]) ? Math.max(0, Math.min(4, rawTargets[i])) : i < 5 ? i : Math.max(0, targetHits.indexOf(0));
    if (hit) targetHits[target] = 1;
    return target;
  });
  return { hits, shotsAt, shootDur: dur, targets, misses: targetHits.filter((h) => !h).length };
}

export function shootProgress(session, now) {
  const hits = session?.hits || [], fireAt = session?.fireAt || [];
  const targets = normalizeShotPlan(hits, [], session?.shootDur, session?.targets).targets;
  const targetStates = ['pending', 'pending', 'pending', 'pending', 'pending'];
  let firedCount = 0;
  hits.forEach((hit, i) => {
    if (now < (fireAt[i] ?? Infinity)) return;
    firedCount++;
    if (targetStates[targets[i]] !== 'hit') targetStates[targets[i]] = hit ? 'hit' : 'miss';
  });
  const done = hits.length >= 5 && firedCount === hits.length && now >= (session?.completedAt ?? Math.max(...fireAt));
  const hitsCount = targetStates.filter((s) => s === 'hit').length;
  const reloading = (session?.reloadWindows || []).some((w) => now >= w.start && now < w.end);
  // Déduire l'état des cartouches des seuls tirs déjà visibles, jamais du
  // nombre de pioches que le plan prévoit d'utiliser plus tard.
  const spareStates = session?.sparesAllowed === 3 || hits.length > 5
    ? Array.from({ length: 3 }, (_, i) => {
      if (now >= (fireAt[5 + i] ?? Infinity)) return 'fired';
      const reload = session?.reloadWindows?.[i];
      if (reload && now >= reload.start) return now < reload.end ? 'loading' : 'loaded';
      return 'available';
    }) : [];
  return { spareStates, firedCount, done, hitsCount, missesCount: done ? 5 - hitsCount : 0, targetStates, reloading, sparesUsed: Math.max(0, firedCount - 5) };
}

// Les ticks rapides peuvent déjà contenir le bilan alors que le joueur voit
// encore les dernières balles. Garder les totaux d'avant ce passage jusque-là.
export function visibleShootingTotal(total, session, beforeField, now) {
  const before = session?.[beforeField];
  return session && now < session.completedAt && Number.isFinite(before) ? Math.min(total, before) : total;
}
