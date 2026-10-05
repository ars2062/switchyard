export function fmtBytes(n: number) {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  while (n >= 1024 && i < units.length - 1) (n /= 1024), i++;
  return `${n < 10 && i ? n.toFixed(1) : Math.round(n)} ${units[i]}`;
}

export const fmtSpeed = (n: number) => `${fmtBytes(n)}/s`;

/** "10 GB of 900 GB · 30 days left" from subscription usage. */
export function fmtUsage(u: { used: number; total: number; expire?: number }) {
  const parts = [`${fmtBytes(u.used)} of ${u.total ? fmtBytes(u.total) : "unlimited"}`];
  if (u.expire) {
    const days = Math.ceil((u.expire * 1000 - Date.now()) / 86_400_000);
    parts.push(days > 0 ? `${days} day${days === 1 ? "" : "s"} left` : "expired");
  }
  return parts.join(" · ");
}
