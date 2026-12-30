import { get, all } from './db.js';

// Une contre-offre acceptée est signalée uniquement aux managers des deux
// clubs. La réponse HTTP fournit le même avis si le socket est déconnecté.
export function notifyAcceptedCounterOffer(gameId, offerId, io) {
  const offer = get(`SELECT o.*, a.first_name, a.last_name FROM offers o JOIN athletes a ON a.id=o.athlete_id WHERE o.id=? AND o.game_id=?`, offerId, gameId);
  if (offer?.status !== 'accepted' || !(offer.counter_count > 0)) return null;
  const athleteName = `${offer.first_name} ${offer.last_name}`;
  const notice = {
    gameId, offerId: offer.id,
    message: `La contre-offre pour ${athleteName} a été acceptée pour ${offer.amount.toLocaleString('fr-FR')} €. Le transfert est conclu.`,
  };
  for (const member of all(`SELECT user_id FROM members WHERE game_id=? AND team_id IN (?,?)`, gameId, offer.from_team_id, offer.to_team_id)) {
    io.to(`user:${member.user_id}`).emit('transfer:accepted', notice);
  }
  return notice;
}
