const ARTIST_CREDIT_SEPARATOR =
  /\s*(?:[,;&+/×]|\s+(?:feat(?:uring)?|ft|with|and|vs)\.?\s+|\s+x\s+)\s*/gi;
const PARENTHESIZED_ARTIST_CREDIT_SEPARATOR = /\(\s*((?:feat(?:uring)?|ft|with|and|vs|x))\.?\s+/gi;
const HAS_PARENTHESIZED_ARTIST_CREDIT_SEPARATOR = /\(\s*(?:feat(?:uring)?|ft|with|and|vs|x)\.?\s+/i;

export const splitArtistCredits = (credit: string): string[] => {
  const isParenthesizedCredit = HAS_PARENTHESIZED_ARTIST_CREDIT_SEPARATOR.test(credit);
  const normalizedCredit = credit.replace(PARENTHESIZED_ARTIST_CREDIT_SEPARATOR, ' $1 ');
  const artists = normalizedCredit
    .split(ARTIST_CREDIT_SEPARATOR)
    .map((artist) => (isParenthesizedCredit ? artist.replace(/\)\s*$/, '') : artist).trim())
    .filter(Boolean);
  return artists.filter(
    (artist, index) =>
      artists.findIndex(
        (candidate) => candidate.toLocaleLowerCase() === artist.toLocaleLowerCase()
      ) === index
  );
};

export const getArtistGroupNames = (artistCredit: string, albumArtist?: string): string[] => {
  const albumArtists = splitArtistCredits(albumArtist?.trim() ?? '');
  if (albumArtists.length) return albumArtists;
  return splitArtistCredits(artistCredit).slice(0, 1);
};

export const getAlbumArtistName = (artistCredit: string, albumArtist?: string): string => {
  const trimmedAlbumArtist = albumArtist?.trim();
  return trimmedAlbumArtist || getArtistGroupNames(artistCredit)[0] || artistCredit.trim();
};

export const artistGroupIncludes = (
  artistCredit: string,
  albumArtist: string | undefined,
  artist: string
): boolean => {
  const normalizedArtist = artist.trim().toLocaleLowerCase();
  if (!normalizedArtist) return false;
  return getArtistGroupNames(artistCredit, albumArtist).some(
    (creditedArtist) => creditedArtist.toLocaleLowerCase() === normalizedArtist
  );
};

export const artistCreditIncludes = (credit: string, artist: string): boolean => {
  const normalizedArtist = artist.trim().toLocaleLowerCase();
  if (!normalizedArtist) return false;
  return splitArtistCredits(credit).some(
    (creditedArtist) => creditedArtist.toLocaleLowerCase() === normalizedArtist
  );
};
