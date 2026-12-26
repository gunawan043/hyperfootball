/**
 * B0.4 — Data-grounded club discovery. Country and league are optional
 * provider/catalog metadata; no country, competition or club is invented.
 */
const fold = value => String(value ?? '').normalize('NFKD')
  .replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('id-ID').trim();

const clubsOf = catalog => Array.isArray(catalog?.clubs) ? catalog.clubs
  : Array.isArray(catalog) ? catalog : [];

const distinct = items => [...new Set(items)].sort((a, b) => a.localeCompare(b, 'id-ID'));

export function clubFacets(catalog, { country = '' } = {}) {
  const clubs = clubsOf(catalog);
  const countries = distinct(clubs.map(club => club?.country).filter(Boolean));
  const leagues = distinct(clubs
    .filter(club => !country || club.country === country)
    .map(club => club?.league).filter(Boolean));
  const unspecifiedCountry = clubs.filter(club => !club?.country).length;
  const relevant = clubs.filter(club => !country || club.country === country);
  const unspecifiedLeague = relevant.filter(club => !club?.league).length;
  return { countries, leagues, unspecifiedCountry, unspecifiedLeague };
}

export function discoverClubs(catalog, { query = '', country = '', league = '' } = {}) {
  const search = fold(query);
  return clubsOf(catalog).filter(club => {
    if (!club || typeof club.name !== 'string') return false;
    if (country && club.country !== country) return false;
    if (league && club.league !== league) return false;
    return !search || fold([club.name, club.shortName, club.country, club.league].filter(Boolean).join(' ')).includes(search);
  }).sort((a, b) => a.name.localeCompare(b.name, 'id-ID') || String(a.id).localeCompare(String(b.id)));
}

export function describeClubCategory(club) {
  const categories = [club?.country, club?.league].filter(Boolean);
  return categories.length ? categories.join(' · ') : 'Negara dan liga belum tersedia dari sumber';
}
