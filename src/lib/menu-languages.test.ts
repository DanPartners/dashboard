import { afterEach, describe, expect, it, vi } from "vitest";
import { copyFor, messageForError, type CopyKey } from "./i18n";
import {
  characters,
  filterNames,
  languageWords,
  MENU_LANGUAGES,
  OWN_NAME,
  placesWords,
  setMenuName,
  shownName,
  translateMenuNames,
  withName,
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
    ).toBe("Item 81, Option on 82, Section and 2 more");
    expect(placesWords(name({ places: [{ kind: "addon", itemNumber: null }] }), en)).toBe("Add-on");
  });

  it("names a language from the activity log in the page's language", () => {
    expect(languageWords("ja", en)).toBe("Japanese");
    expect(languageWords("zh_hans", zh)).toBe(copyFor("zh-Hant", "langZhHans"));
    expect(languageWords("xx", en)).toBe("xx");
  });

  it("marks thousands in the monthly count", () => {
    expect(characters(100000)).toBe("100,000");
    expect(characters(0)).toBe("0");
  });

  it("asks the cloud for missing names or the selected ones, and keeps edits unless told", async () => {
    const bodies: { query: string; variables: Record<string, unknown> }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const body = JSON.parse(String(init.body));
        bodies.push(body);
        const data = body.query.includes("setMenuName")
          ? { setMenuName: name({ draft: "Grand", status: "draft", by: "owner" }) }
          : { translateMenuNames: { translated: 1, keptEdits: 0, untranslated: 0, characters: 5, names: { language: "fr", drafts: 1, names: [] } } };
        return new Response(JSON.stringify({ data }), { status: 200, headers: { "content-type": "application/json" } });
      }),
    );
    const cloud = { url: "https://cloud.test", token: "tok" };
    await translateMenuNames(cloud, "fr", null, false);
    await translateMenuNames(cloud, "fr", ["en|Large"], true);
    await setMenuName(cloud, "fr", "en|Large", "  Grand  ");
    expect(bodies[0].variables).toEqual({ l: "fr", k: null, r: false });
    expect(bodies[1].variables).toEqual({ l: "fr", k: ["en|Large"], r: true });
    // Spaces round a typed name are dropped.
    expect(bodies[2].variables).toEqual({ l: "fr", k: "en|Large", n: "Grand" });
  });

  it("explains a translation the cloud could not do, in the page's language", () => {
    expect(messageForError("translation_unavailable", en, "Translation is not set up yet. You can type the names yourself.")).toBe(en("errTranslationNotSetUp"));
    expect(messageForError("translation_unavailable", zh, "Translation is not available just now. Try again later, or type the names yourself.")).toBe(zh("errTranslationUnavailable"));
    expect(messageForError("translation_limit", en, "Over the limit.")).toBe(en("errTranslationLimit"));
  });
});
