// The webview's user agent is enough to tell the three desktop platforms apart (WKWebView, WebView2, WebKitGTK).
const ua = navigator.userAgent;
export const OS: "macos" | "windows" | "linux" = ua.includes("Mac") ? "macos" : ua.includes("Windows") ? "windows" : "linux";

/** Last path segment, for both / and \ separators. */
export const basename = (p: string) => p.split(/[\\/]/).pop() ?? p;
