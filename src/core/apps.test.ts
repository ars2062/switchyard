import { expect, it, vi } from "vitest";

vi.stubGlobal("navigator", { userAgent: "Linux" });
const { parseDesktopEntry } = await import("./apps");

it("parses the main group only", () => {
  const text = `[Desktop Entry]
Type=Application
Name=Firefox
Name[de]=Firefox DE
Exec=/usr/lib/firefox/firefox %u
Icon=firefox

[Desktop Action new-window]
Name=New Window
Exec=/usr/lib/firefox/firefox --new-window`;
  expect(parseDesktopEntry(text)).toEqual({ name: "Firefox", exe: "firefox", icon: "firefox" });
});

it("handles env prefixes, quotes and flatpak wrappers", () => {
  expect(parseDesktopEntry(`[Desktop Entry]\nType=Application\nName=X\nExec=env FOO=1 BAR=2 "/opt/my app/bin/xapp" --flag`)?.exe).toBe("xapp");
  expect(
    parseDesktopEntry(
      `[Desktop Entry]\nType=Application\nName=Discord\nExec=/usr/bin/flatpak run --branch=stable --command=com.discordapp.Discord-wrapper com.discordapp.Discord`,
    )?.exe,
  ).toBe("com.discordapp.Discord-wrapper");
});

it("skips hidden and non-application entries", () => {
  expect(parseDesktopEntry(`[Desktop Entry]\nType=Application\nName=X\nExec=x\nNoDisplay=true`)).toBeNull();
  expect(parseDesktopEntry(`[Desktop Entry]\nType=Link\nName=X\nURL=https://x`)).toBeNull();
});

it("maps executable paths to rule conditions per platform", async () => {
  const load = async (userAgent: string) => {
    vi.resetModules();
    vi.stubGlobal("navigator", { userAgent });
    return (await import("./apps")).conditionForPath;
  };
  expect((await load("Macintosh; Mac OS X"))("/Applications/Google Chrome.app/Contents/Frameworks/Helper.app/Contents/MacOS/Helper")).toEqual({
    kind: "process_path",
    value: "/Applications/Google Chrome.app",
  });
  expect((await load("Windows NT 10.0"))("C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe")).toEqual({
    kind: "process_name",
    value: "chrome.exe",
  });
  expect((await load("X11; Linux x86_64"))("/usr/lib/firefox/firefox")).toEqual({ kind: "process_name", value: "firefox" });
});
