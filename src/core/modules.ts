import { assistant, type Assistant } from './assistant';

/**
 * A module is one capability of the assistant: greeting, presence, and
 * later email, tasks, medication reminders, diet, fitness. Each one gets
 * the assistant handle and drives the character through it. `start` may
 * return a cleanup function.
 */
export interface AssistantModule {
  id: string;
  start(context: ModuleContext): void | (() => void);
}

export interface ModuleContext {
  assistant: Assistant;
}

export function startModules(modules: AssistantModule[]) {
  const stops = modules.map((module) => module.start({ assistant }));
  return () => stops.forEach((stop) => stop?.());
}
