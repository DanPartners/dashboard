/*
 * Stripe.js, stood in for on the ordering site's Pay page (DAN-245). The test
 * shops' Stripe key is made up, so Stripe's own form would never load. This one
 * says it is ready and has one tab, Card; folds and unfolds as Stripe's does;
 * and a payment succeeds, or is refused with the words in
 * `window.stripeRefuses`. No wallet button is ever offered.
 *
 * Runs in the page: `standInStripe` (e2e/cloud-shop.ts) serves it in place of
 * https://js.stripe.com. What the cloud asks of Stripe is stood in for by
 * fake-stripe.mjs, beside this. The ordering site's own specs have a fuller one.
 */
window.Stripe = () => ({
  _registerWrapper() {},
  elements: () => ({
    update() {},
    submit: async () => ({}),
    create(type) {
      const heard = {};
      let form = null;
      const tell = (event, detail = {}) => (heard[event] ?? []).forEach((callback) => callback(detail));
      const fold = (collapsed) => form && tell("change", { collapsed, value: { type: "card" } });
      const remove = () => {
        form?.remove();
        form = null;
      };
      return {
        on: (event, callback) => (heard[event] ??= []).push(callback),
        off: (event, callback) => (heard[event] = (heard[event] ?? []).filter((other) => other !== callback)),
        collapse: () => setTimeout(() => fold(true)),
        unmount: remove,
        destroy: remove,
        mount(element) {
          form = document.createElement("div");
          if (type === "payment") {
            const tab = document.createElement("button");
            tab.type = "button";
            tab.textContent = "Card";
            tab.onclick = () => {
              tell("focus");
              fold(false);
            };
            form.append(tab);
          }
          element.append(form);
          setTimeout(() => form && tell("ready"));
        },
      };
    },
  }),
  confirmPayment: async () => (window.stripeRefuses ? { error: { type: "card_error", message: window.stripeRefuses } } : { paymentIntent: { status: "succeeded" } }),
});
window.Stripe.version = 3;
