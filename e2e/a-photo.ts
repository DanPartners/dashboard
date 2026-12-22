import type { Page } from "@playwright/test";

/** A real JPEG, drawn by the browser: a plate of egg fried rice, roughly. */
export async function aPhoto(page: Page): Promise<Buffer> {
  const dataUrl = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 1200;
    canvas.height = 900;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#3b2a1a";
    context.fillRect(0, 0, 1200, 900);
    context.fillStyle = "#f4f1ea";
    context.beginPath();
    context.arc(600, 450, 380, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = "#e8c35a";
    context.beginPath();
    context.arc(600, 450, 260, 0, Math.PI * 2);
    context.fill();
    return canvas.toDataURL("image/jpeg", 0.9);
  });
  return Buffer.from(dataUrl.split(",")[1], "base64");
}
