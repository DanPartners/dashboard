import { cloudShopOn, ensureTerms } from "./cloud-shop";

/**
 * Before any spec runs: the stand-in terms, published once, when the cloud
 * specs are on (DAN-95). The terms in force then never change during a run,
 * so a spec that joins a shop through the screens (accounts, opening) meets
 * them while joining, as the join page asks, and not halfway through, at the
 * page that stops an owner who has not accepted them.
 */
export default function globalSetup() {
  if (cloudShopOn) ensureTerms();
}
