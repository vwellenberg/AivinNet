export enum playSources {
  playlist,
  album,
  search,
  folder,
  artist,
  favorite,
  track,
  recentlyAdded,
  recentlyPlayed,
  smartPlaylist,
  genre,
}

export enum NotifType {
  Success = "success",
  Info = "info",
  Error = "error",
  Working = "working",
  Favorite = "favorite",
}

export enum FromOptions {
  playlist = "playlist",
  playlistFolder = "playlistFolder",
  folder = "folder",
  album = "album",
  search = "search",
  artist = "artist",
  albumCard = "albumCard",
  favorite = "favorite",
  smartPlaylist = "smartPlaylist",
  genre = "genre",
  similar = "similar",
}

export enum ContextSrc {
  PHeader = "PHeader",
  Track = "Track",
  AlbumHeader = "AlbumHeader",
  FolderCard = "FolderCard",
  FolderNav = "FolderNav",
  ArtistHeader = "ArtistHeader",
  Queue = "Queue",
  SleepTimer = "SleepTimer",
  ThemeToggle = "ThemeToggle",
}

export const FuseTrackOptions = {
  keys: [
    { name: "title", weight: 1 },
    { name: "album", weight: 0.7 },
    // The track's own fields are `artists` / `albumartists` (lists of
    // { name, … }). The keys used to say `artist.name` / `albumartist`, which
    // no track has — a search by artist matched nothing.
    { name: "artists.name", weight: 0.5 },
    { name: "albumartists.name", weight: 0.25 },
  ],
};

// rewrite the above as an object
export const discographyAlbumTypes = {
  all: "all",
  albums: "albums",
  EPs_and_singles: "EP & singles",
  appearances: "appearances",
  compilations: "compilations",
};

export enum favType {
  artist = "artist",
  album = "album",
  track = "track",
}

export enum dropSources {
  queue = "queue",
  playlist = "playlist",
  folder = "folder",
  album = "album",
  search = "search",
  artist = "artist",
  favorite = "favorite",
  smartPlaylist = "smartPlaylist",
}

interface Plugin {
  active: boolean;
  description: string;
  name: string;
  settings: any;
}

export interface DBSettings {
  rootDirs: string[];
  looseTrackDirs?: string[];
  excludeDirs: string[];
  artistSeparators: string[];
  extractFeaturedArtists: boolean;
  removeProdBy: boolean;
  cleanAlbumTitle: boolean;
  removeRemasterInfo: boolean;
  mergeAlbums: boolean;
  showAlbumsAsSingles: boolean;
  writeCoverToFiles: boolean;
  writeRatingsToFiles: boolean;
  enableOnlineMetadata: boolean;
  shareBaseUrl: string;
  plugins: Plugin[];
  version: string;
  lastfmApiKey: string;
  lastfmApiSecret: string;
  lastfmSessionKey: string;
}
