import { AsyncLocalStorage } from 'node:async_hooks';
import { bindRequestLocaleContext } from './runtime.ts';
import type { LocaleContext } from './runtime.ts';

const localization = new AsyncLocalStorage<LocaleContext>();
bindRequestLocaleContext(() => localization.getStore());

export function withLocaleContext<T>(context: LocaleContext, run: () => T): T {
  return localization.run(context, run);
}
