import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Weather } from '../src/core/items.ts';

/**
 * Weather from Open-Meteo, which is free and needs no key. The only thing
 * sent to it is a place name or its coordinates. The user's home place is
 * WEATHER_HOME (Cairo unless set) until they tell the assistant they are
 * somewhere else, which is remembered in data/weather.json.
 */

const FILE = fileURLToPath(new URL('../data/weather.json', import.meta.url));
const FRESH_MS = 15 * 60_000;

interface Place {
  name: string;
  latitude: number;
  longitude: number;
}

export class WeatherError extends Error {}

const SKY: Record<number, string> = {
  0: 'clear', 1: 'mostly clear', 2: 'partly cloudy', 3: 'overcast', 45: 'foggy', 48: 'foggy',
  51: 'light drizzle', 53: 'drizzle', 55: 'heavy drizzle', 56: 'freezing drizzle', 57: 'freezing drizzle',
  61: 'light rain', 63: 'rain', 65: 'heavy rain', 66: 'freezing rain', 67: 'freezing rain',
  71: 'light snow', 73: 'snow', 75: 'heavy snow', 77: 'snow grains',
  80: 'light showers', 81: 'showers', 82: 'heavy showers', 85: 'snow showers', 86: 'heavy snow showers',
  95: 'thunderstorms', 96: 'thunderstorms with hail', 99: 'thunderstorms with hail',
};

async function getJson(url: string): Promise<any> {
  let response: Response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  } catch {
    throw new WeatherError('The weather service could not be reached.');
  }
  if (!response.ok) throw new WeatherError(`The weather service answered with an error (${response.status}).`);
  return response.json();
}

/** Find a place by name. "Alexandria, Egypt" narrows by the part after the comma. */
export async function findPlace(query: string): Promise<Place> {
  const [name, ...rest] = query.split(',').map((part) => part.trim()).filter(Boolean);
  if (!name) throw new WeatherError('No place was named.');
  const found = await getJson(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=10&language=en&format=json`);
  const results: any[] = found.results ?? [];
  const hint = rest.join(' ').toLowerCase();
  const match = (hint && results.find((r) => [r.country, r.admin1, r.country_code].some((v) => String(v ?? '').toLowerCase() === hint))) || results[0];
  if (!match) throw new WeatherError(`No place called "${query}" was found.`);
  return { name: [match.name, match.country].filter(Boolean).join(', '), latitude: match.latitude, longitude: match.longitude };
}

let home: Place | undefined;

/** Where the user is: what they last told the assistant, otherwise WEATHER_HOME, otherwise Cairo. */
async function homePlace(): Promise<Place> {
  if (home) return home;
  try {
    const saved = JSON.parse(readFileSync(FILE, 'utf8')) as Place;
    if (saved.name && Number.isFinite(saved.latitude) && Number.isFinite(saved.longitude)) return (home = saved);
  } catch {
    /* Nothing saved: fall through to the setting. */
  }
  return (home = await findPlace(process.env.WEATHER_HOME?.trim() || 'Cairo, Egypt'));
}

/** Make another place the one the weather is about from now on. */
export async function moveHome(query: string): Promise<Place> {
  home = await findPlace(query);
  mkdirSync(dirname(FILE), { recursive: true });
  writeFileSync(FILE, JSON.stringify(home));
  cache.clear();
  return home;
}

const cache = new Map<string, { at: number; weather: Weather }>();

async function load(place: Place): Promise<Weather> {
  const key = `${place.latitude},${place.longitude}`;
  const kept = cache.get(key);
  if (kept && Date.now() - kept.at < FRESH_MS) return kept.weather;
  const data = await getJson(
    `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}` +
      '&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m' +
      '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset' +
      '&timezone=auto&forecast_days=7',
  );
  const sky = (code: number) => SKY[code] ?? 'unsettled';
  const weather: Weather = {
    place: place.name,
    now: {
      temperature: Math.round(data.current.temperature_2m),
      feelsLike: Math.round(data.current.apparent_temperature),
      humidity: Math.round(data.current.relative_humidity_2m),
      wind: Math.round(data.current.wind_speed_10m),
      sky: sky(data.current.weather_code),
      code: data.current.weather_code,
    },
    days: (data.daily.time as string[]).map((date, i) => ({
      date,
      high: Math.round(data.daily.temperature_2m_max[i]),
      low: Math.round(data.daily.temperature_2m_min[i]),
      rainChance: data.daily.precipitation_probability_max[i] ?? 0,
      sky: sky(data.daily.weather_code[i]),
      sunrise: String(data.daily.sunrise[i]).slice(11, 16),
      sunset: String(data.daily.sunset[i]).slice(11, 16),
    })),
  };
  cache.set(key, { at: Date.now(), weather });
  return weather;
}

/** The weather where the user is, or in a named place. */
export const weatherFor = async (place?: string): Promise<Weather> => load(place ? await findPlace(place) : await homePlace());

/** Today's and tomorrow's weather where the user is, as plain text for the language model. Never throws. */
export async function describeWeather(): Promise<string> {
  try {
    const { place, now, days } = await weatherFor();
    const day = (label: string, d: Weather['days'][number]) =>
      `${label}: ${d.sky}, ${d.low} to ${d.high}°C, ${d.rainChance}% chance of rain`;
    return (
      `Weather in ${place} (where the user is): now ${now.temperature}°C, feels like ${now.feelsLike}°C, ${now.sky}, wind ${now.wind} km/h, humidity ${now.humidity}%. ` +
      `${day('Today', days[0])}, sunset ${days[0].sunset}. ${day('Tomorrow', days[1])}.`
    );
  } catch (error) {
    return `Weather: unavailable just now (${error instanceof Error ? error.message : 'unknown problem'}).`;
  }
}
