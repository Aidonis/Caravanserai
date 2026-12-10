/**
 * Twelve curated macro-region Stations (Spec #22 §3).
 *
 * Each Station carries a representative anchor city, its coordinates, the
 * region-default AlAdhan calculation method and the anchor IANA time zone.
 * Visitors are mapped from their browser IANA time zone with a deterministic
 * nearest-UTC-offset fallback, never from a geolocation prompt.
 */

export const STATION_IDS = [
  "americas-west",
  "americas-east",
  "uk-west-europe",
  "central-east-europe",
  "north-west-africa",
  "levant-egypt",
  "arabian-gulf",
  "east-south-africa",
  "south-asia",
  "southeast-asia",
  "east-asia",
  "oceania",
] as const;

export type StationId = (typeof STATION_IDS)[number];

export interface Station {
  id: StationId;
  /** Display name of the macro-region. */
  name: string;
  /** Anchor city whose prayer clock the Station adopts. */
  anchorCity: string;
  latitude: number;
  longitude: number;
  /** AlAdhan calculation method id (2 ISNA, 3 MWL, 4 Umm al-Qura, 1 Karachi, 17 JAKIM). */
  method: number;
  /** IANA time zone of the anchor city. */
  timeZone: string;
  /** Standard UTC offset in minutes, used only by the nearest-offset fallback. */
  standardOffsetMinutes: number;
}

export const STATIONS: Record<StationId, Station> = {
  "americas-west": {
    id: "americas-west",
    name: "Americas West",
    anchorCity: "Los Angeles",
    latitude: 34.0522,
    longitude: -118.2437,
    method: 2,
    timeZone: "America/Los_Angeles",
    standardOffsetMinutes: -480,
  },
  "americas-east": {
    id: "americas-east",
    name: "Americas East",
    anchorCity: "New York",
    latitude: 40.7128,
    longitude: -74.006,
    method: 2,
    timeZone: "America/New_York",
    standardOffsetMinutes: -300,
  },
  "uk-west-europe": {
    id: "uk-west-europe",
    name: "UK & West Europe",
    anchorCity: "London",
    latitude: 51.5074,
    longitude: -0.1278,
    method: 3,
    timeZone: "Europe/London",
    standardOffsetMinutes: 0,
  },
  "central-east-europe": {
    id: "central-east-europe",
    name: "Central & East Europe",
    anchorCity: "Istanbul",
    latitude: 41.0082,
    longitude: 28.9784,
    method: 3,
    timeZone: "Europe/Istanbul",
    standardOffsetMinutes: 180,
  },
  "north-west-africa": {
    id: "north-west-africa",
    name: "North & West Africa",
    anchorCity: "Casablanca",
    latitude: 33.5731,
    longitude: -7.5898,
    method: 3,
    timeZone: "Africa/Casablanca",
    standardOffsetMinutes: 60,
  },
  "levant-egypt": {
    id: "levant-egypt",
    name: "Levant & Egypt",
    anchorCity: "Cairo",
    latitude: 30.0444,
    longitude: 31.2357,
    method: 3,
    timeZone: "Africa/Cairo",
    standardOffsetMinutes: 120,
  },
  "arabian-gulf": {
    id: "arabian-gulf",
    name: "Arabian Gulf",
    anchorCity: "Riyadh",
    latitude: 24.7136,
    longitude: 46.6753,
    method: 4,
    timeZone: "Asia/Riyadh",
    standardOffsetMinutes: 180,
  },
  "east-south-africa": {
    id: "east-south-africa",
    name: "East & South Africa",
    anchorCity: "Nairobi",
    latitude: -1.2921,
    longitude: 36.8219,
    method: 3,
    timeZone: "Africa/Nairobi",
    standardOffsetMinutes: 180,
  },
  "south-asia": {
    id: "south-asia",
    name: "South Asia",
    anchorCity: "Karachi",
    latitude: 24.8607,
    longitude: 67.0011,
    method: 1,
    timeZone: "Asia/Karachi",
    standardOffsetMinutes: 300,
  },
  "southeast-asia": {
    id: "southeast-asia",
    name: "Southeast Asia",
    anchorCity: "Kuala Lumpur",
    latitude: 3.139,
    longitude: 101.6869,
    method: 17,
    timeZone: "Asia/Kuala_Lumpur",
    standardOffsetMinutes: 480,
  },
  "east-asia": {
    id: "east-asia",
    name: "East Asia",
    anchorCity: "Tokyo",
    latitude: 35.6762,
    longitude: 139.6503,
    method: 3,
    timeZone: "Asia/Tokyo",
    standardOffsetMinutes: 540,
  },
  oceania: {
    id: "oceania",
    name: "Oceania",
    anchorCity: "Sydney",
    latitude: -33.8688,
    longitude: 151.2093,
    method: 3,
    timeZone: "Australia/Sydney",
    standardOffsetMinutes: 600,
  },
};

function assignZones(
  map: Record<string, StationId>,
  stationId: StationId,
  zones: readonly string[],
): void {
  for (const zone of zones) map[zone] = stationId;
}

function buildIanaMap(): Record<string, StationId> {
  const map: Record<string, StationId> = {};

  assignZones(map, "americas-west", [
    "America/Los_Angeles",
    "America/Vancouver",
    "America/Denver",
    "America/Edmonton",
    "America/Phoenix",
    "America/Anchorage",
    "America/Juneau",
    "America/Sitka",
    "America/Metlakatla",
    "America/Nome",
    "America/Tijuana",
    "America/Whitehorse",
    "America/Dawson",
    "America/Inuvik",
    "America/Yellowknife",
    "America/Cambridge_Bay",
    "America/Boise",
    "America/Mazatlan",
    "America/Chihuahua",
    "America/Hermosillo",
    "America/Bahia_Banderas",
    "America/Ojinaga",
    "America/Creston",
    "America/Dawson_Creek",
    "America/Fort_Nelson",
    "Pacific/Honolulu",
    "Pacific/Midway",
    "Pacific/Tahiti",
    "Pacific/Marquesas",
    "Pacific/Gambier",
  ]);

  assignZones(map, "americas-east", [
    "America/New_York",
    "America/Chicago",
    "America/Toronto",
    "America/Detroit",
    "America/Montreal",
    "America/Mexico_City",
    "America/Monterrey",
    "America/Cancun",
    "America/Bogota",
    "America/Lima",
    "America/Sao_Paulo",
    "America/Argentina/Buenos_Aires",
    "America/Argentina/Cordoba",
    "America/Argentina/Mendoza",
    "America/Argentina/Salta",
    "America/Santiago",
    "America/Punta_Arenas",
    "America/Caracas",
    "America/Halifax",
    "America/Moncton",
    "America/Glace_Bay",
    "America/Goose_Bay",
    "America/St_Johns",
    "America/Panama",
    "America/Guatemala",
    "America/Havana",
    "America/Puerto_Rico",
    "America/La_Paz",
    "America/Montevideo",
    "America/Asuncion",
    "America/Manaus",
    "America/Recife",
    "America/Fortaleza",
    "America/Belem",
    "America/Cuiaba",
    "America/Campo_Grande",
    "America/Port-au-Prince",
    "America/Santo_Domingo",
    "America/Costa_Rica",
    "America/El_Salvador",
    "America/Tegucigalpa",
    "America/Managua",
    "America/Jamaica",
    "America/Nassau",
    "America/Guayaquil",
    "America/Cayenne",
    "America/Paramaribo",
    "America/Port_of_Spain",
    "America/Barbados",
    "America/Curacao",
    "America/Aruba",
    "America/Guyana",
    "America/Belize",
    "America/Grand_Turk",
    "America/Indiana/Indianapolis",
    "America/Indiana/Knox",
    "America/Indiana/Tell_City",
    "America/Kentucky/Louisville",
    "America/Kentucky/Monticello",
    "America/North_Dakota/Center",
    "America/North_Dakota/New_Salem",
    "America/North_Dakota/Beulah",
    "America/Menominee",
    "America/Rankin_Inlet",
    "America/Resolute",
    "America/Winnipeg",
    "America/Regina",
    "America/Swift_Current",
    "America/Rainy_River",
    "America/Thunder_Bay",
    "America/Nipigon",
    "America/Atikokan",
    "America/Iqaluit",
    "America/Pangnirtung",
    "America/Coral_Harbour",
    "Atlantic/Bermuda",
    "Atlantic/Stanley",
  ]);

  assignZones(map, "uk-west-europe", [
    "Europe/London",
    "Europe/Dublin",
    "Europe/Lisbon",
    "Europe/Madrid",
    "Europe/Paris",
    "Europe/Brussels",
    "Europe/Amsterdam",
    "Europe/Luxembourg",
    "Europe/Monaco",
    "Europe/Andorra",
    "Europe/Gibraltar",
    "Europe/Guernsey",
    "Europe/Isle_of_Man",
    "Europe/Jersey",
    "Europe/Malta",
    "Europe/Rome",
    "Europe/Vatican",
    "Europe/San_Marino",
    "Europe/Reykjavik",
    "Atlantic/Canary",
    "Atlantic/Madeira",
    "Atlantic/Azores",
    "Atlantic/Faroe",
    "Africa/Ceuta",
  ]);

  assignZones(map, "central-east-europe", [
    "Europe/Berlin",
    "Europe/Vienna",
    "Europe/Zurich",
    "Europe/Vaduz",
    "Europe/Prague",
    "Europe/Bratislava",
    "Europe/Budapest",
    "Europe/Warsaw",
    "Europe/Bucharest",
    "Europe/Sofia",
    "Europe/Athens",
    "Europe/Helsinki",
    "Europe/Stockholm",
    "Europe/Oslo",
    "Europe/Copenhagen",
    "Europe/Riga",
    "Europe/Vilnius",
    "Europe/Tallinn",
    "Europe/Kyiv",
    "Europe/Kiev",
    "Europe/Minsk",
    "Europe/Moscow",
    "Europe/Belgrade",
    "Europe/Zagreb",
    "Europe/Ljubljana",
    "Europe/Sarajevo",
    "Europe/Skopje",
    "Europe/Tirane",
    "Europe/Podgorica",
    "Europe/Istanbul",
    "Asia/Istanbul",
    "Europe/Chisinau",
    "Europe/Uzhgorod",
    "Europe/Zaporozhye",
    "Europe/Simferopol",
    "Europe/Kaliningrad",
    "Europe/Samara",
    "Europe/Volgograd",
    "Europe/Astrakhan",
    "Europe/Saratov",
    "Europe/Ulyanovsk",
    "Europe/Kirov",
    "Europe/Busingen",
    "Arctic/Longyearbyen",
  ]);

  assignZones(map, "north-west-africa", [
    "Africa/Casablanca",
    "Africa/El_Aaiun",
    "Africa/Algiers",
    "Africa/Tunis",
    "Africa/Tripoli",
    "Africa/Nouakchott",
    "Africa/Dakar",
    "Africa/Bamako",
    "Africa/Ouagadougou",
    "Africa/Abidjan",
    "Africa/Accra",
    "Africa/Lagos",
    "Africa/Lome",
    "Africa/Cotonou",
    "Africa/Niamey",
    "Africa/Conakry",
    "Africa/Freetown",
    "Africa/Monrovia",
    "Africa/Bissau",
    "Africa/Banjul",
    "Africa/Praia",
    "Africa/Sao_Tome",
    "Africa/Malabo",
    "Africa/Libreville",
    "Africa/Yaounde",
    "Africa/Douala",
    "Africa/Ndjamena",
    "Africa/Bangui",
    "Africa/Porto-Novo",
    "Atlantic/Cape_Verde",
    "Atlantic/St_Helena",
  ]);

  assignZones(map, "levant-egypt", [
    "Africa/Cairo",
    "Asia/Gaza",
    "Asia/Hebron",
    "Asia/Amman",
    "Asia/Beirut",
    "Asia/Damascus",
    "Asia/Jerusalem",
    "Asia/Tel_Aviv",
    "Asia/Baghdad",
    "Asia/Tehran",
    "Asia/Nicosia",
    "Europe/Nicosia",
  ]);

  assignZones(map, "arabian-gulf", [
    "Asia/Riyadh",
    "Asia/Kuwait",
    "Asia/Qatar",
    "Asia/Bahrain",
    "Asia/Dubai",
    "Asia/Muscat",
    "Asia/Aden",
  ]);

  assignZones(map, "east-south-africa", [
    "Africa/Nairobi",
    "Africa/Addis_Ababa",
    "Africa/Kampala",
    "Africa/Dar_es_Salaam",
    "Africa/Kigali",
    "Africa/Bujumbura",
    "Africa/Mogadishu",
    "Africa/Djibouti",
    "Africa/Asmara",
    "Africa/Khartoum",
    "Africa/Juba",
    "Africa/Lusaka",
    "Africa/Harare",
    "Africa/Maputo",
    "Africa/Blantyre",
    "Africa/Lilongwe",
    "Africa/Gaborone",
    "Africa/Windhoek",
    "Africa/Johannesburg",
    "Africa/Pretoria",
    "Africa/Maseru",
    "Africa/Mbabane",
    "Africa/Antananarivo",
    "Africa/Port_Louis",
    "Africa/Victoria",
    "Africa/Moroni",
    "Indian/Antananarivo",
    "Indian/Comoro",
    "Indian/Mayotte",
    "Indian/Reunion",
  ]);

  assignZones(map, "south-asia", [
    "Asia/Karachi",
    "Asia/Kolkata",
    "Asia/Calcutta",
    "Asia/Dhaka",
    "Asia/Kathmandu",
    "Asia/Colombo",
    "Asia/Kabul",
    "Asia/Thimphu",
    "Asia/Male",
    "Indian/Maldives",
    "Indian/Chagos",
  ]);

  assignZones(map, "southeast-asia", [
    "Asia/Kuala_Lumpur",
    "Asia/Kuching",
    "Asia/Singapore",
    "Asia/Jakarta",
    "Asia/Makassar",
    "Asia/Jayapura",
    "Asia/Pontianak",
    "Asia/Bangkok",
    "Asia/Ho_Chi_Minh",
    "Asia/Phnom_Penh",
    "Asia/Vientiane",
    "Asia/Manila",
    "Asia/Yangon",
    "Asia/Rangoon",
    "Asia/Brunei",
    "Asia/Dili",
    "Indian/Christmas",
    "Indian/Cocos",
  ]);

  assignZones(map, "east-asia", [
    "Asia/Tokyo",
    "Asia/Seoul",
    "Asia/Shanghai",
    "Asia/Chongqing",
    "Asia/Harbin",
    "Asia/Urumqi",
    "Asia/Hong_Kong",
    "Asia/Macau",
    "Asia/Taipei",
    "Asia/Pyongyang",
    "Asia/Ulaanbaatar",
    "Asia/Choibalsan",
    "Asia/Vladivostok",
  ]);

  assignZones(map, "oceania", [
    "Australia/Sydney",
    "Australia/Melbourne",
    "Australia/Brisbane",
    "Australia/Adelaide",
    "Australia/Perth",
    "Australia/Darwin",
    "Australia/Hobart",
    "Australia/Canberra",
    "Australia/Lord_Howe",
    "Antarctica/Macquarie",
    "Pacific/Auckland",
    "Pacific/Fiji",
    "Pacific/Port_Moresby",
    "Pacific/Guam",
    "Pacific/Noumea",
    "Pacific/Tongatapu",
    "Pacific/Apia",
    "Pacific/Norfolk",
    "Pacific/Palau",
    "Pacific/Chuuk",
    "Pacific/Pohnpei",
    "Pacific/Majuro",
    "Pacific/Tarawa",
    "Pacific/Funafuti",
    "Pacific/Wallis",
    "Pacific/Kwajalein",
    "Pacific/Nauru",
    "Pacific/Enderbury",
    "Pacific/Kanton",
    "Pacific/Kiritimati",
    "Pacific/Fakaofo",
    "Pacific/Wake",
  ]);

  return map;
}

const IANA_STATION_MAP = buildIanaMap();

export function isStationId(value: unknown): value is StationId {
  return typeof value === "string" && (STATION_IDS as readonly string[]).includes(value);
}

export function stationForId(value: unknown): Station | null {
  return isStationId(value) ? STATIONS[value] : null;
}

/** Resolve a known IANA zone (or its wider region prefix) to a Station. */
export function stationIdForTimeZone(timeZone: string): StationId | null {
  const direct = IANA_STATION_MAP[timeZone];
  if (direct) return direct;
  if (timeZone.startsWith("Australia/") || timeZone.startsWith("Pacific/")) return "oceania";
  return null;
}

function circularMinuteDistance(a: number, b: number): number {
  const raw = Math.abs(a - b) % 1440;
  return Math.min(raw, 1440 - raw);
}

/** Nearest curated Station for a raw UTC offset in minutes. */
export function nearestStationForUtcOffset(offsetMinutes: number): StationId {
  let selected: StationId = STATION_IDS[0];
  let selectedDistance = Number.POSITIVE_INFINITY;

  for (const id of STATION_IDS) {
    const distance = circularMinuteDistance(offsetMinutes, STATIONS[id].standardOffsetMinutes);
    if (distance < selectedDistance) {
      selected = id;
      selectedDistance = distance;
    }
  }

  return selected;
}

/** Actual UTC offset of an IANA zone at a moment, or null when it cannot resolve. */
export function utcOffsetMinutesAt(timeZone: string, at: Date): number | null {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hour12: false,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).formatToParts(at);

    const value = (type: Intl.DateTimeFormatPartTypes): number => {
      const part = parts.find((entry) => entry.type === type);
      return part ? Number(part.value) : Number.NaN;
    };

    const year = value("year");
    const month = value("month");
    const day = value("day");
    const hour = value("hour") === 24 ? 0 : value("hour");
    const minute = value("minute");
    const second = value("second");
    if ([year, month, day, hour, minute, second].some((part) => !Number.isFinite(part))) {
      return null;
    }

    const asUtc = Date.UTC(year, month - 1, day, hour, minute, second);
    const epoch = Math.floor(at.getTime() / 1000) * 1000;
    return Math.round((asUtc - epoch) / 60_000);
  } catch {
    return null;
  }
}

export interface StationResolutionOptions {
  now?: Date;
  /** Raw browser offset used when the time zone string is absent or invalid. */
  fallbackOffsetMinutes?: number;
}

export interface StationResolution {
  stationId: StationId;
  station: Station;
  source: "iana" | "offset";
  utcOffsetMinutes: number;
}

/**
 * Map a browser IANA time zone to one of the twelve Stations. A valid but
 * unmapped zone (or a missing/invalid zone) resolves through the nearest UTC
 * offset so the experience never depends on a geolocation prompt.
 */
export function resolveStationFromTimeZone(
  timeZone?: string | null,
  options: StationResolutionOptions = {},
): StationResolution {
  const now = options.now ?? new Date();

  if (typeof timeZone === "string" && timeZone.length > 0) {
    const mapped = stationIdForTimeZone(timeZone);
    if (mapped) {
      return {
        stationId: mapped,
        station: STATIONS[mapped],
        source: "iana",
        utcOffsetMinutes: utcOffsetMinutesAt(timeZone, now) ?? STATIONS[mapped].standardOffsetMinutes,
      };
    }

    const offset = utcOffsetMinutesAt(timeZone, now);
    if (offset !== null) {
      const stationId = nearestStationForUtcOffset(offset);
      return {
        stationId,
        station: STATIONS[stationId],
        source: "offset",
        utcOffsetMinutes: offset,
      };
    }
  }

  const fallback =
    options.fallbackOffsetMinutes === undefined
      ? -now.getTimezoneOffset()
      : options.fallbackOffsetMinutes;
  const stationId = nearestStationForUtcOffset(fallback);
  return {
    stationId,
    station: STATIONS[stationId],
    source: "offset",
    utcOffsetMinutes: fallback,
  };
}
