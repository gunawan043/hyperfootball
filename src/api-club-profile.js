/**
 * API-Football /teams?id=ID gives more than a country. A single optional,
 * monthly provider call can supply verified foundation and venue details.
 *
 * Do not trust arbitrary media URLs, raw HTML or team IDs in browser input.
 * Invalid OPTIONAL upstream fields are omitted; a valid country still works.
 */
const safeText=(value,max=100)=>{
  if(typeof value!=='string')return null;
  const out=value.trim();
  return out&&out.length<=max&&!/[\u0000-\u001f\u007f<>]/u.test(out)
    ? out:null;
};
const year=value=>Number.isSafeInteger(value)&&value>=1700&&value<=2100?value:null;
const seats=value=>Number.isSafeInteger(value)&&value>0&&value<=250000?value:null;

export function parseTeamProfileResponse(raw,teamId) {
  if(raw?.get!=='teams'||!Array.isArray(raw.response)
    ||raw.response.length!==1||raw.response[0]?.team?.id!==teamId)
    throw new TypeError('Team metadata does not match a verified team ID.');
  const team=raw.response[0].team;
  const country=safeText(team.country,70);
  if(!country)throw new TypeError('Country metadata is missing or invalid.');
  const result={country};
  const founded=year(team.founded);
  if(founded!==null)result.founded=founded;
  const venue=raw.response[0].venue;
  const name=safeText(venue?.name,120);
  if(name){
    const info={name};
    const city=safeText(venue.city,100);
    if(city)info.city=city;
    const capacity=seats(venue.capacity);
    if(capacity!==null)info.capacity=capacity;
    const surface=safeText(venue.surface,40);
    if(surface)info.surface=surface;
    result.venue=info;
  }
  // Ignore provider-supplied logo/photo URLs. They are not approved assets
  // and must not be loaded automatically by the 3D model or the browser.
  return result;
}

export function describeTeamProfile(club) {
  if(!club)return 'Belum memilih klub.';
  const info=club.teamDetails;
  const parts=[];
  if(club.country)parts.push(club.country);
  if(Number.isInteger(info?.founded))parts.push('Berdiri '+info.founded);
  if(info?.venue?.name){
    parts.push('Stadion '+info.venue.name
      +(info.venue.city?' · '+info.venue.city:''));
    if(Number.isInteger(info.venue.capacity))
      parts.push('Kapasitas '+new Intl.NumberFormat('id-ID').format(info.venue.capacity));
  }
  if(!parts.length)return 'Profil klub belum tersedia dari sumber.';
  if(info?.stale===true)parts.push('Metadata cache lama');
  return parts.join(' · ');
}
