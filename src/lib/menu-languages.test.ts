import { afterEach, describe, expect, it, vi } from "vitest";
import { copyFor, type CopyKey } from "./i18n";
import {
  settleNames,
  danDrafts,
  fillSimplifiedChinese,
  filterNames,
  languagesMissing,
  languageWords,
  MENU_LANGUAGES,
  newNames,
  OWN_NAME,
  placesWords,
  setMenuName,
  shownName,
  withName,
  type MenuLanguageSettings,
  type MenuName,
  type MenuNames,
} from "./menu-languages";

const en = (key: CopyKey) => copyFor("en", key);
const zh = (key: CopyKey) => copyFor("zh-Hant", key);

function name(patch: Partial<MenuName>): MenuName {
  return {
    key: "en|Large",
    text: "Large",
    fromChinese: false,
    places: [{ kind: "choice", itemNumber: 81 }],
    uses: 1,
    live: null,
    draft: null,
    by: null,
    status: "missing",
    ...patch,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Menu languages (DAN-137)", () => {
  it("offers Dan's ten languages, each named in its own words", () => {
    expect(MENU_LANGUAGES).toEqual(["zh_hans", "ja", "ko", "es", "fr", "de", "it", "pt", "pl", "ro"]);
    expect(OWN_NAME.zh_hans).toBe("简体中文");
    expect(OWN_NAME.ja).toBe("日本語");
    expect(OWN_NAME.pt).toBe("Português");
  });

  it("shows the draft in a name's field, else what guests see", () => {
    expect(shownName(name({}))).toBe("");
    expect(shownName(name({ live: "Grande", status: "published" }))).toBe("Grande");
    expect(shownName(name({ live: "Grande", draft: "Grand", status: "draft" }))).toBe("Grand");
    // A draft of "" removes the name when published.
    expect(shownName(name({ live: "Grande", draft: "", status: "draft" }))).toBe("");
  });

  it("filters by status and counts drafts again after an edit", () => {
    const list: MenuNames = {
      language: "fr",
      drafts: 1,
      names: [
        name({ key: "en|Large", status: "draft", draft: "Grand" }),
        name({ key: "en|Small", text: "Small", status: "missing" }),
        name({ key: "en|Tea", text: "Tea", status: "published", live: "Thé" }),
      ],
    };
    expect(filterNames(list.names, "all")).toHaveLength(3);
    expect(filterNames(list.names, "missing").map((entry) => entry.key)).toEqual(["en|Small"]);
    expect(filterNames(list.names, "published").map((entry) => entry.key)).toEqual(["en|Tea"]);
    const changed = withName(list, name({ key: "en|Small", text: "Small", status: "draft", draft: "Petit", by: "owner" }));
    expect(changed.drafts).toBe(2);
    expect(changed.names[1]).toMatchObject({ draft: "Petit", by: "owner" });
    expect(list.names[1].draft).toBeNull();
  });

  it("says where a name is, the rest counted", () => {
    expect(placesWords(name({}), en)).toBe("Choice on 81");
    expect(
      placesWords(
        name({
          places: [
            { kind: "item", itemNumber: 81 },
            { kind: "option_group", itemNumber: 82 },
            { kind: "category", itemNumber: null },
          ],
          uses: 5,
        }),
        en,
      ),
    ).toBe("Item 81, Option on 82, Category and 2 more");
    expect(placesWords(name({ places: [{ kind: "addon", itemNumber: null }] }), en)).toBe("Extra, charge or discount");
  });

  it("names a language from the activity log in the page's language", () => {
    expect(languageWords("ja", en)).toBe("Japanese");
    expect(languageWords("zh_hans", zh)).toBe(copyFor("zh-Hant", "langZhHans"));
    expect(languageWords("xx", en)).toBe("xx");
  });

  it("counts Dan's translations still waiting for the owner", () => {
    const list: MenuNames = {
      language: "ja",
      drafts: 3,
      names: [
        name({ key: "en|Large", status: "draft", draft: "大", by: "dan" }),
        name({ key: "en|Small", status: "draft", draft: "小", by: "owner" }),
        name({ key: "en|Tea", status: "draft", draft: "お茶", by: "dan" }),
        // Published: no longer waiting, though Dan wrote it.
        name({ key: "en|Rice", status: "published", live: "ご飯", by: "dan" }),
      ],
    };
    expect(danDrafts(list)).toBe(2);
    expect(danDrafts({ ...list, names: [] })).toBe(0);
  });

  it("knows a save gave the menu a new name: an item added, or an item, option or choice renamed", () => {
    const rice = {
      nameEn: "Egg fried rice",
      nameZh: "蛋炒飯",
      options: [{ nameEn: "Size", nameZh: "大小", choices: [{ nameEn: "Large", nameZh: "大" }, { nameEn: "Small", nameZh: "小" }] }],
    };
    expect(newNames(null, rice)).toBe(true);
    expect(newNames(rice, { ...rice })).toBe(false);
    // Spaces are not a new name; one name alone is used for both languages, as the cloud keeps it.
    expect(newNames(rice, { ...rice, nameEn: " Egg fried rice " })).toBe(false);
    expect(newNames({ nameEn: "Tea", nameZh: "Tea" }, { nameEn: "Tea", nameZh: "" })).toBe(false);
    expect(newNames(rice, { ...rice, nameEn: "Fried rice" })).toBe(true);
    expect(newNames(rice, { ...rice, nameZh: "炒飯" })).toBe(true);
    expect(newNames(rice, { ...rice, options: [{ ...rice.options[0], nameEn: "Portion" }] })).toBe(true);
    expect(newNames(rice, { ...rice, options: [{ ...rice.options[0], choices: [{ nameEn: "Medium", nameZh: "中" }] }] })).toBe(true);
    // An option taken away, or the choices put in another order, adds no name.
    expect(newNames(rice, { ...rice, options: [] })).toBe(false);
    expect(newNames(rice, { ...rice, options: [{ ...rice.options[0], choices: [...rice.options[0].choices].reverse() }] })).toBe(false);
  });

  it("lists the languages switched on that still have names to type, in Dan's order", () => {
    const progress = (language: "ja" | "ko" | "fr" | "zh_hans", missing: number) => ({ language, names: 10, published: 10 - missing, drafts: 0, missing });
    const settings: MenuLanguageSettings = {
      languages: ["zh_hans", "ja", "ko"],
      offered: ["zh_hans", "ja", "ko"],
      // French is missing names too, but it is switched off.
      progress: [progress("zh_hans", 0), progress("ja", 1), progress("ko", 2), progress("fr", 10)],
    };
    expect(languagesMissing(settings)).toEqual(["ja", "ko"]);
    expect(languagesMissing({ ...settings, languages: [] })).toEqual([]);
    // A language with no progress yet has nothing counted as missing.
    expect(languagesMissing({ ...settings, progress: [] })).toEqual([]);
  });

  it("fills Simplified Chinese in the cloud, and sends a typed name without its spaces", async () => {
    const bodies: { query: string; variables: Record<string, unknown> }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const body = JSON.parse(String(init.body));
        bodies.push(body);
        const data = body.query.includes("setMenuName")
          ? { setMenuName: name({ draft: "Grand", status: "draft", by: "owner" }) }
          : { fillSimplifiedChinese: { translated: 8, untranslated: 2, names: { language: "zh_hans", drafts: 8, names: [] } } };
        return new Response(JSON.stringify({ data }), { status: 200, headers: { "content-type": "application/json" } });
      }),
    );
    const cloud = { url: "https://cloud.test", token: "tok" };
    const done = await fillSimplifiedChinese(cloud);
    expect(done).toMatchObject({ translated: 8, untranslated: 2 });
    expect(bodies[0].query).toContain("fillSimplifiedChinese");
    expect(bodies[0].variables).toEqual({});
    await setMenuName(cloud, "fr", "en|Large", "  Grand  ");
    expect(bodies[1].variables).toEqual({ l: "fr", k: "en|Large", n: "Grand" });
  });
});

describe("Publish waits for the names being saved (DAN-211, text 89)", () => {
  it("waits for every save under way before anything else, and says all are saved", async () => {
    const order: string[] = [];
    let answer: (saved: boolean) => void = () => {};
    const underWay = new Promise<boolean>((resolve) => (answer = resolve)).then((saved) => {
      order.push("saved");
      return saved;
    });
    const settled = settleNames(() => [underWay], () => [], async () => true).then((left) => {
      order.push("publish");
      return left;
    });
    answer(true);
    expect(await settled).toBeNull();
    expect(order).toEqual(["saved", "publish"]);
  });

  it("tries a name that did not save once more, and names the first box that still is not saved", async () => {
    const tried: string[] = [];
    const retry = async (key: string, value: string) => {
      tried.push(`${key}=${value}`);
      return key !== "item:81";
    };
    const unsaved = (): [string, string][] => [["item:80", "炒饭"], ["item:81", "鸡蛋炒饭"]];
    expect(await settleNames(() => [Promise.resolve(false)], unsaved, retry)).toBe("item:81");
    expect(tried).toEqual(["item:80=炒饭", "item:81=鸡蛋炒饭"]);
    expect(await settleNames(() => [], unsaved, async () => true)).toBeNull();
  });
});
