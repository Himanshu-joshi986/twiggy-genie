/** Saved-address choices. The first in each city is the default for test users: the centre of that city's restaurants. */
export const LOCALITIES: Record<string, { name: string; lat: number; lng: number }[]> = {
  Bengaluru: [
    { name: "City Centre", lat: 12.97146, lng: 77.5877 }, { name: "Indiranagar", lat: 12.9784, lng: 77.6408 },
    { name: "Jayanagar", lat: 12.925, lng: 77.5938 }, { name: "Malleshwaram", lat: 13.0031, lng: 77.5643 },
  ],
  Mumbai: [
    { name: "City Centre", lat: 19.07072, lng: 72.8796 }, { name: "Bandra West", lat: 19.0596, lng: 72.8295 },
    { name: "Andheri East", lat: 19.1155, lng: 72.8727 }, { name: "Powai", lat: 19.1176, lng: 72.906 },
  ],
  Delhi: [
    { name: "City Centre", lat: 28.61817, lng: 77.207675 }, { name: "Karol Bagh", lat: 28.6514, lng: 77.1907 },
    { name: "Lajpat Nagar", lat: 28.5677, lng: 77.2433 }, { name: "Hauz Khas", lat: 28.5494, lng: 77.2001 },
  ],
  Hyderabad: [
    { name: "City Centre", lat: 17.39148, lng: 78.487025 }, { name: "Banjara Hills", lat: 17.4156, lng: 78.4347 },
    { name: "Secunderabad", lat: 17.4399, lng: 78.4983 }, { name: "Dilsukhnagar", lat: 17.3688, lng: 78.5247 },
  ],
  Chennai: [
    { name: "City Centre", lat: 13.08131, lng: 80.282165 }, { name: "T. Nagar", lat: 13.0418, lng: 80.2341 },
    { name: "Mylapore", lat: 13.0339, lng: 80.2619 }, { name: "Perambur", lat: 13.1143, lng: 80.2329 },
  ],
  Pune: [
    { name: "City Centre", lat: 18.52122, lng: 73.86615 }, { name: "Koregaon Park", lat: 18.5362, lng: 73.8939 },
    { name: "Kothrud", lat: 18.5074, lng: 73.8077 }, { name: "Hadapsar", lat: 18.5089, lng: 73.926 },
  ],
};
export const CITIES = Object.keys(LOCALITIES);

const CITY_ALIASES: Record<string, string> = { bangalore: "Bengaluru", blr: "Bengaluru", bombay: "Mumbai", "new delhi": "Delhi", madras: "Chennai", poona: "Pune" };
export function normalizeCity(raw: string): string | null {
  const c = raw.trim().toLowerCase();
  return CITIES.find((x) => x.toLowerCase() === c) ?? CITY_ALIASES[c] ?? null;
}

type Point = { lat: number; lng: number };
export function distanceKm(a: Point, b: Point) {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

/** Roads are about 1.3x the straight line; a scooter averages about 25 km/h in city traffic. */
const ROAD_FACTOR = 1.3;
const SPEED_KMH = 25;
export const travelMinutes = (a: Point, b: Point) => Math.ceil(((distanceKm(a, b) * ROAD_FACTOR) / SPEED_KMH) * 60);
