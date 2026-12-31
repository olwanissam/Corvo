import type { Course } from '../core/language.ts';
import { SPANISH } from './spanish.ts';

/**
 * The languages the coach teaches. Each is one file beside this one: its
 * words by level, and its passages to listen to. Adding a language is
 * adding its file and listing it here.
 */
export const COURSES: Course[] = [SPANISH];
export const courseOf = (id: string): Course => COURSES.find((course) => course.id === id) ?? COURSES[0];
