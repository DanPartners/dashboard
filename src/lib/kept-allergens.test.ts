import { describe, expect, it } from "vitest";
import { copyFor, type CopyKey } from "./i18n";
import { allergenNote, allergensOnPaper, askOnPaper } from "./kept-allergens";
import type { KeptAllergens, OrderLine } from "./types";

const EGGS = { id: "eggs", nameEn: "Eggs", nameZh: "蛋" };
const SOYA = { id: "soya", nameEn: "Soya", nameZh: "大豆" };
const line = (allergens?: KeptAllergens | null): Pick<OrderLine, "nameEn" | "nameZh" | "allergens"> => ({ nameEn: "Noodles", nameZh: "炒麵", ...(allergens === undefined ? {} : { allergens }) });

const listed = line({ listed: [EGGS, SOYA], notGivenFor: [] });
const none = line({ listed: [], notGivenFor: [] });
const blank = line({ listed: [], notGivenFor: [{ nameEn: "Noodles", nameZh: "炒麵" }] });
const partly = line({ listed: [EGGS], notGivenFor: [{ nameEn: "Chilli", nameZh: "辣椒" }, { nameEn: "Seeds", nameZh: "種子" }] });
const choiceBlank = line({ listed: [], notGivenFor: [{ nameEn: "Chilli", nameZh: "辣椒" }] });
/** An order from before the cloud kept them, a shop that sells no food, and a cloud that does not say. */
const nothingKept = [line(null), line()];

const en = (key: CopyKey) => copyFor("en", key);
const zh = (key: CopyKey) => copyFor("zh-Hant", key);

describe("the allergens a line kept, on the shop's own screens (DAN-308)", () => {
  it("are named, in the reader's language", () => {
    expect(allergenNote(listed, en, "en")).toEqual({ text: "Allergens: Eggs, Soya", blank: false });
    expect(allergenNote(listed, zh, "zh-Hant")).toEqual({ text: "致敏原：蛋、大豆", blank: false });
  });

  it("tell none of the 14 from nothing filled in", () => {
    expect(allergenNote(none, en, "en")).toEqual({ text: "Allergens: none of the 14", blank: false });
    expect(allergenNote(none, zh, "zh-Hant")).toEqual({ text: "致敏原：十四種都沒有", blank: false });
    expect(allergenNote(blank, en, "en")).toEqual({ text: "Allergens not filled in", blank: true });
    expect(allergenNote(blank, zh, "zh-Hant")).toEqual({ text: "未填寫致敏原", blank: true });
  });

  it("say what on the line has nothing filled in, beside what is listed", () => {
    expect(allergenNote(partly, en, "en")).toEqual({ text: "Allergens: Eggs. Not filled in for Chilli, Seeds", blank: true });
    expect(allergenNote(partly, zh, "zh-Hant")).toEqual({ text: "致敏原：蛋。未填寫：辣椒、種子", blank: true });
    expect(allergenNote(choiceBlank, en, "en")).toEqual({ text: "Allergens not filled in for Chilli", blank: true });
    expect(allergenNote(choiceBlank, zh, "zh-Hant")).toEqual({ text: "未填寫致敏原：辣椒", blank: true });
  });

  it("are not made up where nothing was kept", () => {
    for (const older of nothingKept) expect(allergenNote(older, en, "en")).toBeNull();
  });
});

describe("the allergens on the paper this device prints (DAN-308)", () => {
  it("are in English on every ticket, with the Chinese under it on a Chinese page, as the cloud's own tickets say them", () => {
    expect(allergensOnPaper(listed, "en")).toEqual(["Allergens: Eggs, Soya"]);
    expect(allergensOnPaper(listed, "zh-Hant")).toEqual(["Allergens: Eggs, Soya", "致敏原：蛋、大豆"]);
    expect(allergensOnPaper(none, "zh-Hant")).toEqual(["Allergens: checked by the shop, none of the 14 to declare", "致敏原：店舖已核對，並無 14 種法定致敏原中任何須申報的成分"]);
    expect(allergensOnPaper(blank, "zh-Hant")).toEqual(["Allergens: NOT GIVEN BY THE SHOP", "致敏原：店舖未有提供"]);
    expect(allergensOnPaper(partly, "zh-Hant")).toEqual(["Allergens: Eggs. NOT GIVEN BY THE SHOP for Chilli, Seeds", "致敏原：蛋。店舖未有提供「辣椒」、「種子」的致敏原資料"]);
    expect(allergensOnPaper(choiceBlank, "en")).toEqual(["Allergens: NOT GIVEN BY THE SHOP for Chilli"]);
  });

  it("are left out where nothing was kept", () => {
    for (const older of nothingKept) expect(allergensOnPaper(older, "zh-Hant")).toEqual([]);
  });

  it("end with whom to ask, once: before eating where something is not given, about traces where the shop says none", () => {
    const shop = { table: false, phone: "0113 496 0000" };
    expect(askOnPaper([listed, partly], shop, "zh-Hant")).toEqual(["Some allergens are not given. Ask the shop before eating: 0113 496 0000.", "部分致敏原資料未有提供，食用前請先向店舖查詢：0113 496 0000。"]);
    expect(askOnPaper([listed, none], shop, "zh-Hant")).toEqual(["If you have an allergy, ask the shop about traces: 0113 496 0000.", "如有過敏，請先向店舖查詢：0113 496 0000。"]);
    expect(askOnPaper([blank, none], shop, "en")).toEqual(["Some allergens are not given. Ask the shop before eating: 0113 496 0000. If you have an allergy, ask about traces too."]);
    // What is listed needs no advice, and neither does an order that kept nothing.
    expect(askOnPaper([listed, ...nothingKept], shop, "en")).toEqual([]);
  });

  it("send a guest at a table to the staff, and give no number where the shop has none", () => {
    expect(askOnPaper([partly], { table: true, phone: "0113 496 0000" }, "zh-Hant")).toEqual(["Some allergens are not given. Ask a member of staff before eating.", "部分致敏原資料未有提供，食用前請先向員工查詢。"]);
    expect(askOnPaper([none], { table: true, phone: "0113 496 0000" }, "en")).toEqual(["If you have an allergy, ask a member of staff about traces."]);
    expect(askOnPaper([partly], { table: false, phone: " " }, "zh-Hant")).toEqual(["Some allergens are not given. Ask the shop before eating.", "部分致敏原資料未有提供，食用前請先向店舖查詢。"]);
  });
});
