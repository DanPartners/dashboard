import { afterEach, describe, expect, it, vi } from "vitest";
import { copyFor, type CopyKey } from "./i18n";
import {
  danDrafts,
  fillSimplifiedChinese,
  filterNames,
  languageWords,
  MENU_LANGUAGES,
  OWN_NAME,
  placesWords,
  setMenuName,
  shownName,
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
