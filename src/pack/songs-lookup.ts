import { SONGS, type Song } from './songs';

export const songBySlug = (slug: string): Song | undefined => SONGS.find((s) => s.slug === slug);
