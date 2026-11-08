function escapeXml(value: string): string {
  return value.replace(/[<>&'"]/g, (character) => ({
    "<": "&lt;",
    ">": "&gt;",
    "&": "&amp;",
    "'": "&apos;",
    '"': "&quot;",
  })[character] || character);
}

export function generateThumbnail(prompt: string): string {
  const label = escapeXml(prompt.slice(0, 54));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="450" viewBox="0 0 800 450"><rect width="800" height="450" fill="#f1f5f2"/><circle cx="690" cy="90" r="130" fill="#d7edaa"/><rect x="44" y="48" width="712" height="354" rx="28" fill="#fffefa" stroke="#dce4dc" stroke-width="3"/><text x="82" y="184" fill="#286b58" font-family="Arial,sans-serif" font-size="22" font-weight="700">AUTO CONTENT STUDIO · PREVIEW</text><text x="82" y="246" fill="#24342f" font-family="Arial,sans-serif" font-size="30" font-weight="700">${label}</text><text x="82" y="310" fill="#77837c" font-family="Arial,sans-serif" font-size="18">Placeholder thumbnail — no external image service used</text></svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}
