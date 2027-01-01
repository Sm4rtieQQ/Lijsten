import type { WhatsNewData } from "./whatsNew";

/**
 * De draaiende versie en de nieuwste release met regels, door `vite.config.ts`
 * tijdens de build ingevuld. Een eigen module, zodat een spec hem kan vervangen.
 */
export const whatsNewData: WhatsNewData = __WHATS_NEW__;
